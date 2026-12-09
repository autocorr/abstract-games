// Game page shell: mount(game) builds the whole page UI around a Game (see
// ARCHITECTURE.md). Games provide rules; this module provides the layout
// (board plus a gutter of sections), rendering, move input, AI players,
// history, undo and the URL hash.

import { createRenderer, viewBoxAspect, rotatedViewBox } from "./render.js";
import { fillsRectangle } from "./board/graph.js";
import { AIPlayer } from "./ai/player.js";
import { renderChance } from "./chance-view.js";
import { h, svgEl, escapeHtml, section } from "./ui/dom.js";
import { buildSetup, choiceRow } from "./ui/setup.js";
import { loadSettings, saveSettings, readHash, writeHash } from "./ui/settings.js";
import { THEMES, loadTheme, setTheme, onThemeChange, themedScheme } from "./theme.js";
import { createLogView } from "./ui/move-list.js";
import { playAndDescribe, logEntries, groupTurns, moveLabel, stepCursor } from "./log.js";
import { timeline, isLive, jump, play, undoTarget } from "./timeline.js";
import { games } from "../games.js";
import {
  replay, resolveOptions, optionAllowed, optionActive, parseChoice, findLegalMove, piecesOf, sampleChance, currentPlayer, CHANCE,
} from "./engine.js";

// Pause before a chance ply (a marble draw) is played, so it can be seen.
const CHANCE_DELAY_MS = 450;

// Two columns (board left, gutter right) on landscape screens and wide
// windows; one column (head, board, then the sections) otherwise. Keep in
// step with the media queries in base.css.
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";

// On one-column layouts the board leaves this much of the viewport below it,
// so the top of the turn card stays in view.
const NARROW_RESERVE_PX = 110;

const startsWith = (move, prefix) => prefix.every((id, i) => move[i] === id);

// The magnifier shown above a finger dragging a stone (Confirm moves): the
// radius it shows, in cells (centre-to-centre distances), how much it
// enlarges the board, the range of its diameter in px (the enlargement
// gives way to stay in it), and how far above the touch point its bottom
// edge sits.
const LOUPE_CELLS = 2;
const LOUPE_ZOOM = 1.7;
const LOUPE_MIN_PX = 120;
const LOUPE_MAX_PX = 240;
const LOUPE_LIFT = 56;

// ---- mount -------------------------------------------------------------

export function mount(game, { root = document.body } = {}) {
  const playerIds = Object.keys(game.players).map(Number);
  const settings = loadSettings(game);
  const persist = () => saveSettings(game, settings);

  // Position: everything is derived from options + the line of moves. The
  // board shows the position after line.moves[0 .. line.cursor) (see
  // timeline.js); `entries` describe every ply of the line for the log.
  let board = null;
  let boardKey = null;
  let state = null;
  let line = timeline();
  let entries = [];
  let turns = [];
  let lineResult = null;   // outcome at the end of the line
  let lastInfo = null;
  let selection = [];
  let pending = null;      // Confirm moves: the cell chosen for a stone, not yet played
  let drag = null;         // Confirm moves: { pointerId, cells, touch } while a stone is dragged
  let thinking = false;
  let aiGeneration = 0;
  let chanceTimer = null;
  let errorText = "";
  const ai = new AIPlayer(game);

  // ---- DOM ----
  // root (body.game)
  //   .page
  //     .board-col > .board-wrap > svg.board   (with game.hands: a .hand
  //                                             above and below the wrap)
  //     aside.gutter
  //       header.page-head        title, blurb, link back to the games
  //       .card.turn-card         players, status, bags, move buttons, Undo
  //       details Setup / Rules   collapsible sections
  // On one-column layouts the gutter's children flow under the board, and
  // the head moves above it (CSS).
  root.classList.add("game");
  const ui = {};
  const entry = games.find((g) => g.id === game.id);
  const blurb = entry?.blurb ?? "";
  const gamesHref = new URL("../../", location.href).pathname;
  const wideQuery = window.matchMedia(WIDE_QUERY);

  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: gamesHref }, "← Games"),
    h("h1", { class: "title" }, game.title),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.board = svgEl("svg", { class: "board", role: "img", "aria-label": `${game.title} board` });
  ui.boardWrap = h("div", { class: "board-wrap" }, ui.board);
  // Hand panels (pieces held to drop), when the game has them.
  ui.hands = game.hands ? { top: h("div", { class: "hand", hidden: true }), bottom: h("div", { class: "hand", hidden: true }) } : null;
  ui.boardCol = h("main", { class: "board-col" }, ui.hands && ui.hands.top, ui.boardWrap, ui.hands && ui.hands.bottom);

  ui.review = h("div", { class: "review", hidden: true });
  ui.players = h("div", { class: "players" });
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.chance = h("div", { class: "chance" });
  ui.actions = h("div", { class: "move-actions" });
  ui.undo = h("button", { class: "btn", onclick: undo }, "Undo");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Turn" },
    ui.review, ui.players, ui.status, ui.chance, ui.actions,
    h("div", { class: "turn-buttons" }, ui.undo, h("button", { class: "btn", onclick: reset }, "New game")));

  const setup = buildSetup(game, settings, {
    onPlayer(p, v) { settings.players[p] = v; persist(); onPlayersChanged(); },
    onAiTime(v) { settings.aiTime = v; persist(); },
    onOption(key, v) {
      start({ ...settings.options, [key]: v }, []);
    },
    onScheme(v) {
      settings.scheme = v;
      persist();
      showBoard(renderer.rotation);   // cell fills, and decor that may follow the scheme
      describeLine();   // marble names in the log may follow the scheme
      setup.setPlayerNames(playersNow());
      render();         // and so may the bags, hints and players
    },
    onPieceStyle(v) { settings.pieceStyle = v; persist(); render(); },
    onLabels(v) { settings.labels = v; persist(); render(); },
    onDecor(v) { settings.decor = v; persist(); showBoard(renderer.rotation); render(); },
    onConfirm(v) { settings.confirm = v; persist(); pending = null; render(); },
    onAid(v) { settings.aid = v; persist(); render(); },
    extraRows: [choiceRow("Theme", THEMES, loadTheme(), setTheme).node],
  });
  ui.optionControls = setup.optionControls;
  ui.log = createLogView({
    onJump: (n) => seek(n),
    onStep: (dir) => seek(stepCursor(entries, line.cursor, dir)),
    onCopy: () => navigator.clipboard.writeText(location.href),
  });
  ui.logSection = section("log", "Log", ui.log.node, { open: true });
  ui.setup = section("setup", "Setup", setup.node, { open: wideQuery.matches });

  const rulesTemplate = document.getElementById("rules");
  ui.rules = rulesTemplate || blurb
    ? section("rules", "Rules", [
        blurb ? h("p", { class: "rules-blurb" }, blurb) : null,
        rulesTemplate ? h("div", { class: "rules" }, rulesTemplate.content.cloneNode(true)) : null,
      ])
    : null;

  ui.gutter = h("aside", { class: "gutter" }, ui.head, ui.turnCard, ui.logSection, ui.setup, ui.rules);
  ui.page = h("div", { class: "page" }, ui.boardCol, ui.gutter);
  root.append(ui.page);

  const renderer = createRenderer(ui.board);
  renderer.onCellClick(onCellClick);
  // A scheme with dark-theme colours redraws when the theme changes.
  if (game.colorSchemes && Object.values(game.colorSchemes).some((s) => s.dark)) {
    onThemeChange(() => { showBoard(renderer.rotation); render(); });
  }

  // The scheme chosen in Setup, with its dark-theme colours while the page is dark.
  const currentScheme = () => themedScheme((game.colorSchemes && game.colorSchemes[settings.scheme]) || null);
  // The players' names and colours: the scheme's own, if it has them.
  const playersNow = () => (currentScheme() || {}).players || game.players;

  function cellFill() {
    const scheme = currentScheme();
    return scheme ? scheme.cellFill : undefined;
  }

  // ---- game flow ----

  const isOver = () => !!game.outcome(state);
  // A decision ply belongs to a player; chance plies are played by the shell.
  const controller = (p) => settings.players[p];
  const isHumanAt = (s) => !game.outcome(s) && game.toMove(s) !== CHANCE && controller(game.toMove(s)) !== "ai";
  const isHumanTurn = () => !thinking && isHumanAt(state);

  const played = () => line.moves.slice(0, line.cursor);

  // (Re)build the line for `options` and `moveList`, showing the position
  // after `at` plies. Illegal moves (e.g. from a hand-edited URL) truncate
  // the line rather than failing. The options become the saved ones, so
  // opening a link to a game on another board keeps that board in Setup.
  function start(options, moveList, at = moveList.length) {
    cancelAI();
    const opts = resolveOptions(game, options);
    settings.options = opts;
    persist();
    for (const [k, control] of Object.entries(ui.optionControls)) {
      control.set(opts[k]);
      const active = optionActive(game, k, opts);
      control.disable((v) => !active || !optionAllowed(game, k, parseChoice(game.options[k], v), opts));
    }
    // Boards depend only on the options, so rebuild only when they change.
    const key = JSON.stringify(opts);
    if (key !== boardKey) {
      board = game.createBoard(opts);
      boardKey = key;
    }
    const full = replay(game, opts, moveList, { strict: false, board });
    lineResult = game.outcome(full.state);
    line = timeline(full.moves, Math.min(at, full.moves.length));
    describeLine();
    if (line.cursor === full.moves.length) {
      state = full.state;
      lastInfo = full.lastInfo;
    } else {
      loadCursor();
    }
    selection = [];
    pending = null;
    errorText = "";
    if (renderer.board !== displayed()) showBoard(renderer.rotation);
    writeHash(settings.options, line);
    render();
    advance();
  }

  // Log entries for the whole line (again after a colour scheme change).
  function describeLine() {
    entries = logEntries(game, settings.options, line.moves, { board, scheme: currentScheme() });
    turns = groupTurns(entries);
  }

  // Rebuild `state` for the cursor by replaying the line up to it.
  function loadCursor() {
    const r = replay(game, settings.options, played(), { board });
    state = r.state;
    lastInfo = r.lastInfo;
  }

  // Show the position after n plies of the line. While not at the end the
  // AI and chance wait; a human to move may branch from here.
  function seek(n) {
    const target = jump(line, n);
    if (target.cursor === line.cursor) return;
    cancelAI();
    if (target.cursor === line.cursor + 1) {
      lastInfo = game.applyMove(state, line.moves[line.cursor]);   // one step forward
      line = target;
    } else {
      line = target;
      loadCursor();
    }
    selection = [];
    pending = null;
    errorText = "";
    writeHash(settings.options, line);
    render();
    advance();
  }

  // Play a move at the cursor: follow the line if it is the next move there,
  // otherwise drop the plies after the cursor and continue from this move.
  function playMove(move) {
    const legal = findLegalMove(game, state, move);
    if (!legal) return;
    const { entry, info } = playAndDescribe(game, state, legal, currentScheme());
    const next = play(line, legal);
    if (next.moves !== line.moves) {
      entries = [...entries.slice(0, line.cursor), entry];
      turns = groupTurns(entries);
      lineResult = game.outcome(state);
    }
    line = { moves: next.moves, cursor: next.cursor };
    lastInfo = info;
    selection = [];
    pending = null;
    writeHash(settings.options, line);
    render();
    advance();
  }

  function reset() {
    start(settings.options, []);
  }

  // Step back to the most recent position where a human is to decide,
  // keeping the plies after it so they can be stepped through again. The
  // draws before that decision stay, so Undo cannot re-roll chance.
  function undo() {
    if (!line.cursor) return;
    const humanAfter = (n) => isHumanAt(replay(game, settings.options, line.moves.slice(0, n), { board }).state);
    const target = undoTarget(line, humanAfter);
    if (target !== null) seek(target);
  }

  function onPlayersChanged() {
    // A player switched to human mid-search: stop thinking for them.
    if (thinking && controller(game.toMove(state)) !== "ai") cancelAI();
    render();
    advance();
  }

  // ---- AI and chance ----

  function setThinking(on) {
    thinking = on;
    renderPlayers();
  }

  function cancelAI() {
    aiGeneration++;
    ai.cancel();
    setThinking(false);
    clearTimeout(chanceTimer);
    chanceTimer = null;
  }

  // Move the game along when no human input is needed: play chance plies
  // after a short pause, and ask the AI for its moves.
  function advance() {
    if (!isLive(line) || isOver() || thinking || chanceTimer) return;
    if (game.toMove(state) === CHANCE) {
      chanceTimer = setTimeout(() => {
        chanceTimer = null;
        if (isLive(line) && !isOver() && game.toMove(state) === CHANCE) playMove(sampleChance(game, state));
      }, CHANCE_DELAY_MS);
      return;
    }
    maybeAI();
  }

  function maybeAI() {
    if (isOver() || thinking) return;
    const player = game.toMove(state);
    if (controller(player) !== "ai") return;
    const gen = ++aiGeneration;
    setThinking(true);
    render();
    ai.choose({ options: settings.options, moves: played(), timeMs: parseFloat(settings.aiTime) * 1000 })
      .then((move) => {
        if (gen !== aiGeneration) return;
        setThinking(false);
        if (move !== null) playMove(move);
        else render();
      })
      .catch((err) => {
        if (gen !== aiGeneration) return;
        console.error(err);
        setThinking(false);
        errorText = "The AI failed to choose a move (see the console).";
        render();
      });
  }

  // ---- input ----

  function onCellClick(id) {
    if (!isHumanTurn()) return;
    // Confirm moves: a tap only chooses the cell; Place plays it.
    if (confirming() && placeable().has(id)) {
      pending = id;
      render();
      return;
    }
    const cellMoves = game.legalMoves(state).filter(Array.isArray);

    // Clicking the last selected cell again commits a complete move that is
    // also a prefix of longer ones, or otherwise steps the selection back.
    if (selection.length && selection[selection.length - 1] === id) {
      const exact = cellMoves.find((m) => m.length === selection.length && startsWith(m, selection));
      if (exact) playMove(exact);
      else { selection.pop(); render(); }
      return;
    }

    let candidate = [...selection, id];
    let matching = cellMoves.filter((m) => startsWith(m, candidate));
    if (!matching.length && selection.length) {
      candidate = [id];   // start a new selection from this cell
      matching = cellMoves.filter((m) => startsWith(m, candidate));
    }
    if (!matching.length) {
      selection = [];
      render();
      return;
    }
    if (matching.length === 1 && matching[0].length === candidate.length) {
      playMove(matching[0]);
      return;
    }
    selection = candidate;
    render();
  }

  // ---- Confirm moves (game.placementAid) ----
  // A tap or a drag chooses the cell for a stone, shown there until Place
  // plays it or Cancel drops it. A drag moves the stone with the pointer; on
  // touch, a magnifier above the finger shows the board under it.

  const confirming = () => !!game.placementAid && settings.confirm === "on";
  // Cells a single-cell move may go to.
  const placeable = () => new Set(isHumanTurn() ? game.legalMoves(state).filter((m) => Array.isArray(m) && m.length === 1).map((m) => m[0]) : []);

  ui.loupe = h("div", { class: "loupe", hidden: true, "aria-hidden": "true" });
  document.body.append(ui.loupe);
  let loupeStale = true;   // the board has been redrawn since the loupe copied it

  ui.board.addEventListener("pointerdown", (e) => {
    if (!confirming() || e.button > 0) return;
    const cells = placeable();
    if (!cells.size) return;
    drag = { pointerId: e.pointerId, cells, touch: e.pointerType !== "mouse" };
    ui.board.setPointerCapture(e.pointerId);
    e.preventDefault();
    dragTo(e);
  });
  ui.board.addEventListener("pointermove", (e) => {
    if (drag && e.pointerId === drag.pointerId) dragTo(e);
  });
  for (const type of ["pointerup", "pointercancel"]) {
    ui.board.addEventListener(type, (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag = null;
      ui.loupe.hidden = true;
    });
  }

  // Move the dragged stone to the cell under the pointer, if it may go there.
  function dragTo(e) {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const cell = hit && hit.closest(".cell");
    if (cell && ui.board.contains(cell)) {
      const id = Number(cell.dataset.id);
      if (drag.cells.has(id) && id !== pending) {
        pending = id;
        render();
      }
    }
    if (drag.touch) showLoupe(e.clientX, e.clientY);
  }

  // A copy of the board, enlarged around the touch point, above the finger
  // (or below it near the top of the screen).
  function showLoupe(x, y) {
    const ctm = ui.board.getScreenCTM();
    if (!ctm) return;
    if (loupeStale || !ui.loupe.firstChild) {
      const copy = ui.board.cloneNode(true);
      copy.removeAttribute("aria-label");
      copy.removeAttribute("role");
      ui.loupe.replaceChildren(copy);
      loupeStale = false;
    }
    const p = new DOMPoint(x, y).matrixTransform(ctm.inverse());
    const w = 2 * LOUPE_CELLS * board.unit;
    const maxPx = Math.min(LOUPE_MAX_PX, window.innerWidth * 0.8);
    const size = Math.round(Math.max(LOUPE_MIN_PX, Math.min(maxPx, w * Math.hypot(ctm.a, ctm.b) * LOUPE_ZOOM)));
    ui.loupe.firstChild.setAttribute("viewBox", `${p.x - w / 2} ${p.y - w / 2} ${w} ${w}`);
    let top = y - LOUPE_LIFT - size;
    if (top < 4) top = y + LOUPE_LIFT;
    const left = Math.max(4, Math.min(window.innerWidth - size - 4, x - size / 2));
    ui.loupe.style.cssText = `left:${left}px;top:${top}px;width:${size}px;height:${size}px`;
    ui.loupe.hidden = false;
  }

  // A hand slot: select it to drop that piece (its moves are [slot, to]),
  // or clicked again, put it back.
  function onHandClick(id) {
    if (!isHumanTurn()) return;
    if (selection.length === 1 && selection[0] === id) selection = [];
    else if (game.legalMoves(state).some((m) => Array.isArray(m) && m[0] === id)) selection = [id];
    else return;
    render();
  }

  // ---- rendering ----

  // Ring the destination of the most recent cell move (skipping draws and
  // other string moves).
  function defaultMarkers() {
    for (let i = line.cursor - 1; i >= 0; i--) {
      const m = line.moves[i];
      if (Array.isArray(m)) return [{ id: m[m.length - 1], kind: "ring" }];
    }
    return [];
  }

  // The board as drawn: the board, or with game.layouts the arrangement of
  // its cells that fitBoard chose.
  let layout = 0;
  const displayed = () => (game.layouts ? game.layouts(board)[layout] || board : board);

  // (Re)draw the static board at a display rotation (see fitBoard). Boards
  // that do not fill a rectangle (hexagons, diamonds, Cairo patches) are
  // drawn straight on the page; rectangular ones keep a framing panel,
  // except Lichess-style chessboards, which stand on the page as on Lichess.
  function showBoard(rotate) {
    const shown = displayed();
    const decor = (game.boardDecor ? game.boardDecor(shown, currentScheme()) : []).filter((d) => !d.optional || settings.decor === "on");
    renderer.setBoard(shown, cellFill(), decor, rotate);
    const lichess = shown.look === "lichess";
    ui.boardWrap.classList.toggle("frameless", !fillsRectangle(shown) || lichess);
    ui.boardWrap.classList.toggle("lichess", lichess);
    lastBoardMax = -1;
  }

  function render() {
    const over = isOver();
    const legal = over ? [] : game.legalMoves(state);
    const extending = selection.length
      ? legal.filter((m) => Array.isArray(m) && m.length > selection.length && startsWith(m, selection))
      : [];
    const targets = [...new Set(extending.map((m) => m[selection.length]))];
    const strong = game.strongTarget
      ? [...new Set(extending.filter((m) => game.strongTarget(state, m)).map((m) => m[selection.length]))]
      : [];
    const lastMove = line.moves[line.cursor - 1];
    const pieces = piecesOf(game, state, settings.pieceStyle, currentScheme());
    const showPending = pending !== null && isHumanTurn();
    if (showPending) pieces.push({ id: pending, player: game.toMove(state) });
    renderer.draw({
      pieces: settings.labels === "off" ? pieces.map(({ label, ...p }) => p) : pieces,
      players: playersNow(),
      markers: [
        ...(lastMove === undefined ? (game.positionMarkers ? game.positionMarkers(state) : [])
          : game.markers ? game.markers(state, lastMove, lastInfo, settings.pieceStyle, currentScheme()) : defaultMarkers()),
        ...(game.markerAid && settings.aid === "on" ? game.aidMarkers(state) : []),
      ],
      selected: showPending ? [pending] : selection.filter((id) => id < board.size),   // not hand slots
      targets,
      strong,
    });
    loupeStale = true;
    renderHands(legal);
    ui.board.classList.toggle("locked", !isHumanTurn());
    ui.board.classList.toggle("placing", confirming());

    // Special (string) moves as buttons on a human turn.
    ui.actions.replaceChildren();
    if (showPending) {
      ui.actions.append(
        h("button", { class: "btn primary", onclick: () => playMove([pending]) }, "Place"),
        h("button", { class: "btn", onclick: () => { pending = null; render(); } }, "Cancel"));
    }
    if (isHumanTurn()) {
      for (const m of legal.filter((x) => typeof x === "string")) {
        ui.actions.append(h("button", { class: "btn primary", onclick: () => playMove(m) }, moveLabel(game, state, m)));
      }
    }

    const humans = playerIds.some((p) => settings.players[p] !== "ai");
    ui.undo.disabled = !line.cursor || !humans;

    renderReview();
    renderPlayers();
    renderChance(ui.chance, game, state, (currentScheme() || {}).marbles);
    renderStatus();
    ui.log.update({
      turns, cursor: line.cursor, length: line.moves.length, players: playersNow(),
      result: lineResult ? verdictText(lineResult) : "",
    });
    fitBoard();
  }

  // Each hand as a row of its slots: the piece, greyed out when none is held,
  // with a count badge when some are; droppable slots are buttons.
  function renderHands(legal) {
    if (!ui.hands) return;
    const panels = game.hands(state) || [];
    const human = isHumanTurn();
    const droppable = new Set(human ? legal.filter(Array.isArray).map((m) => m[0]) : []);
    for (const side of ["top", "bottom"]) {
      const node = ui.hands[side];
      const panel = panels.find((p) => p.side === side);
      node.hidden = !panel;
      if (!panel) continue;
      const owner = playersNow()[panel.player];
      node.setAttribute("aria-label", `${owner ? owner.name : "Player"}'s hand`);
      node.replaceChildren(...panel.slots.map((slot) => {
        const can = droppable.has(slot.id);
        const cls = "hand-slot" + (slot.count ? "" : " empty") + (can ? " droppable" : "") +
          (selection[0] === slot.id ? " selected" : "");
        return h("button", {
          class: cls, type: "button", disabled: !can,
          title: `${slot.name}: ${slot.count}`, onclick: () => onHandClick(slot.id),
        },
          h("img", { src: slot.image, alt: slot.name, draggable: "false" }),
          slot.count ? h("span", { class: "hand-count" }, String(slot.count)) : null);
      }));
    }
  }

  // One row per player: stone, name, AI tag and score; the player to move
  // is highlighted, with the thinking dots while the AI searches.
  function renderPlayers() {
    if (!state) return;
    ui.players.replaceChildren();
    const toMove = currentPlayer(game, state);
    for (const p of playerIds) {
      const spec = playersNow()[p];
      const summary = game.scoreSummary ? game.scoreSummary(state, p, currentScheme()) : {};
      const isAI = controller(p) === "ai";
      const active = p === toMove;
      const sub = summary.sub !== undefined && String(summary.sub) !== spec.name ? String(summary.sub) : null;
      ui.players.append(h("div", {
        class: "player-row" + (active ? " active" : ""),
        title: summary.title || `${spec.name}${isAI ? " (AI)" : ""}`,
      },
        h("span", { class: "turn-stone", style: `background:${spec.fill}` }),
        h("span", { class: "player-name" }, spec.name),
        isAI ? h("span", { class: "player-tag" }, "AI") : null,
        active && thinking ? h("span", { class: "thinking", "aria-label": "thinking" }, h("span"), h("span"), h("span")) : null,
        h("span", { class: "player-score" },
          sub ? h("span", { class: "score-sub" }, sub) : null,
          summary.main !== undefined ? h("span", { class: "score-main" }, String(summary.main)) : null),
      ));
    }
  }

  const playerName = (p) => (playersNow()[p] ? playersNow()[p].name : `Player ${p}`);
  const verdictText = (result) => (result.winner ? `${playerName(result.winner)} wins` : "Draw");

  // While reviewing: where we are, and a way back to the latest position.
  function renderReview() {
    const live = isLive(line);
    ui.review.hidden = live;
    if (live) return;
    const later = line.moves.length - line.cursor;
    ui.review.replaceChildren(
      h("div", { class: "review-text" },
        h("b", {}, `Viewing move ${line.cursor} of ${line.moves.length}`),
        isHumanTurn() ? h("span", {}, ` · a different move here replaces the ${later} after it`) : null),
      h("button", { class: "btn", onclick: () => seek(line.moves.length) }, "Back to latest"));
  }

  function renderStatus() {
    const result = game.outcome(state);
    if (errorText) {
      ui.status.innerHTML = `<b>${escapeHtml(errorText)}</b>`;
    } else if (result) {
      const verdict = `<b>${escapeHtml(verdictText(result))}</b>`;
      const lines = game.outcomeLines ? game.outcomeLines(state, result, currentScheme()) : [];
      ui.status.innerHTML =
        `<div class="verdict"><b>Game over</b> &nbsp;·&nbsp; ${verdict}</div>` +
        (lines.length ? `<div class="scoreline">${lines.join("<br>")}</div>` : "");
    } else {
      const hint = game.turnHint ? game.turnHint(state, currentScheme()) : "";
      ui.status.innerHTML = hint ? escapeHtml(hint) : "";
    }
  }

  // ---- responsive sizing ----
  // The board takes the width of its column and is capped by the viewport
  // height: on two-column layouts it fits the viewport; on one column it
  // leaves NARROW_RESERVE_PX below it for the top of the turn card.

  // A `rotatable` game's board may be turned (by 90 degrees for `true`, or
  // by the angle given) when that draws it noticeably larger (a wide board
  // on a portrait phone, say).
  const ROTATE_GAIN = 1.15;
  let lastBoardMax = -1;

  const px = (style, ...props) => props.reduce((sum, p) => sum + (parseFloat(style[p]) || 0), 0);

  // The viewport height with a mobile browser's toolbars shown (100svh). It
  // stays the same as the toolbars hide while scrolling, so the board does
  // not grow then; the live height would make it zoom in under the reader.
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  function fitBoard() {
    if (!board) return;
    const wide = wideQuery.matches;
    const vh = svhProbe.getBoundingClientRect().height || window.innerHeight;
    const wrapStyle = getComputedStyle(ui.boardWrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");

    // Width: the page minus the gutter on two columns.
    let availW = ui.page.clientWidth;
    if (wide) availW -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    availW -= chromeX;
    // Height: from the board column's top (in document coordinates) to the
    // bottom of the viewport, less the page's bottom padding or the reserve.
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : NARROW_RESERVE_PX;
    let availH = Math.floor(vh - top - chromeY - below);
    // Each hand panel shown takes a slot as tall as a cell (a share of the
    // board's width) plus its padding, and a gap.
    const shown = ui.hands ? [ui.hands.top, ui.hands.bottom].filter((n) => !n.hidden) : [];
    let handCells = 0;   // the shown hands' cell heights, as a share of the board's width
    if (shown.length) {
      const gap = px(getComputedStyle(ui.boardCol), "rowGap");
      for (const n of shown) availH -= gap + px(getComputedStyle(n), "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
      handCells = shown.length * board.unit / Number(renderer.viewBoxAt(renderer.rotation).split(" ")[2]);
    }
    if (availW <= 0 || availH <= 0) return;

    // Turn a rotatable board if that makes it clearly bigger in the space available.
    if (game.rotatable) {
      const scale = (r) => {
        const [, , w, h] = renderer.viewBoxAt(r).split(" ").map(Number);
        return Math.min(availW / w, availH / h);
      };
      const turn = typeof game.rotatable === "number" ? game.rotatable : 90;
      const other = renderer.rotation ? 0 : turn;
      if (scale(other) > ROTATE_GAIN * scale(renderer.rotation)) {
        showBoard(other);
        render();   // redraws pieces and refits; the hysteresis stops it flipping back
        return;
      }
    }

    // Choose among a game's layouts the one that draws its cells clearly
    // bigger in the space available (hands take a cell's height each).
    if (game.layouts) {
      const views = game.layouts(board);
      const scale = (b) => {
        const [, , w, h] = rotatedViewBox(b, 0).split(" ").map(Number);
        return Math.min(availW / w, availH / (h + shown.length * b.unit)) / b.unit;
      };
      let best = layout;
      views.forEach((b, i) => { if (scale(b) > scale(views[best])) best = i; });
      if (best !== layout && (!views[layout] || scale(views[best]) > ROTATE_GAIN * scale(views[layout]))) {
        layout = best;
        showBoard(0);
        render();   // redraws pieces and refits; the hysteresis stops it flipping back
        return;
      }
    }

    const aspect = viewBoxAspect(renderer.viewBoxAt(renderer.rotation));
    const inner = Math.floor(Math.min(availW, availH / (1 / aspect + handCells)));
    const width = inner + chromeX;
    if (width === lastBoardMax) return;
    lastBoardMax = width;
    ui.boardCol.style.setProperty("--board-w", width + "px");
    if (shown.length) ui.boardCol.style.setProperty("--hand-cell", Math.floor((inner * handCells) / shown.length) + "px");
  }

  window.addEventListener("resize", fitBoard);
  window.addEventListener("orientationchange", fitBoard);
  wideQuery.addEventListener("change", fitBoard);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitBoard).observe(root);

  // A pasted link to a different position in the same tab.
  window.addEventListener("hashchange", () => {
    const fromHash = readHash(game);
    if (fromHash) start({ ...settings.options, ...fromHash.options }, fromHash.moves, fromHash.at);
  });

  // Keys step through the line: arrows by a ply, Home and End to the ends.
  document.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = e.target;
    if (t instanceof Element && (t.closest("select, input, textarea") || t.isContentEditable)) return;
    const to = {
      ArrowLeft: stepCursor(entries, line.cursor, -1), ArrowRight: stepCursor(entries, line.cursor, 1),
      Home: 0, End: line.moves.length,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    seek(to);
  });

  // ---- start ----
  const fromHash = readHash(game);
  if (fromHash) start({ ...settings.options, ...fromHash.options }, fromHash.moves, fromHash.at);
  else start(settings.options, []);

  // Handle for the console and future tooling.
  return {
    get state() { return state; },
    get moves() { return line.moves.slice(); },   // the whole line
    get cursor() { return line.cursor; },
    play: playMove,
    jump: seek,
    live: () => seek(line.moves.length),
    undo,
    reset,
  };
}
