// Jacynth: the page. The usual game page layout around the rules in game.js:
// the city and the player's hand on the left, the gutter with the turn card,
// Log, Setup and Rules on the right.
//
// Tap a card in the hand, then a space, to try it there; then, if you like, a
// card in the city to put a token on it. The scores show what the turn would
// do, and Play plays it. With no card being tried, tapping a card in the city
// shows its districts.
//
// Hands are hidden: only the human player's is shown, and with two humans
// each hand stays face down until its player asks to see it. There is no
// Undo, since a turn ends by drawing a card; the Log steps back to look.

import game, { TOKENS, parsePlay } from "./game.js";
import { CELLS, NEAR, SIZE, SUITS_OF, districts, mayClaim, openCells } from "./city.js";
import { DECK, SUIT_NAMES, cardName, theCard } from "../../common/decktet/deck.js";
import { SQUARE, preloadArt, squareSuitAt, squareSvg } from "../../common/decktet/faces.js";
import { cardRects, slideCards } from "../../common/cards/table.js";
import { AIPlayer } from "../../common/ai/player.js";
import { CHANCE, findLegalMove, replay, resolveOptions, sampleChance } from "../../common/engine.js";
import { groupTurns, logEntries, playAndDescribe, stepCursor } from "../../common/log.js";
import { isLive, jump, timeline } from "../../common/timeline.js";
import { isDark, onThemeChange } from "../../common/theme.js";
import { h, section, svgEl } from "../../common/ui/dom.js";
import { createLogView } from "../../common/ui/move-list.js";
import { gamePage, plural } from "../../common/ui/page.js";
import { loadSettings, readHash, saveSettings, writeHash } from "../../common/ui/settings.js";
import { buildSetup } from "../../common/ui/setup.js";

const MOVE_MS = 260;
const DRAW_MS = 450;          // a pause before a card is drawn
const NARROW_RESERVE_PX = 16;
const MAX_CELL = 130;
const MIN_CELL = 34;
const HAND_SCALE = 1.25;      // a card in the hand, against one in the city
const BUTTONS_PX = 100;       // the buttons and label in the hand's column

const PLAYERS = [1, 2];
const name = (p) => game.players[p].name;
const capitalize = (str) => str[0].toUpperCase() + str.slice(1);
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
// Where a token stands on a card, in each card style.
const TOKEN_AT = { art: { x: 66, y: 50 }, minimal: { x: 72, y: 73 } };
const EMPTY = { card: null, cell: null, token: null };

export function mountJacynth(root = document.body) {
  const settings = loadSettings(game);
  const savedPlayers = { ...settings.players };
  const persist = () => saveSettings(game, { ...settings, players: savedPlayers });
  const ai = new AIPlayer(game);
  const art = preloadArt();   // held, so the pictures stay loaded

  let s = null;               // the state after line.moves[0 .. line.cursor)
  let line = timeline();
  let entries = [];
  let turns = [];
  let result = null;          // the outcome at the end of the line
  let trying = EMPTY;         // the turn being put together
  let looked = null;          // the city cell whose districts are shown
  let revealed = null;        // with two humans: the player whose hand is shown
  let thinking = false;
  let generation = 0;         // outdated searches and timers check this
  let timer = null;
  let errorText = "";

  // ---- DOM ----
  const ui = {};
  ui.city = h("section", { class: "ja-city", "aria-label": "The city" });
  ui.handLabel = h("div", { class: "ja-label" });
  ui.hand = h("section", { class: "ja-hand", "aria-label": "Hand" });
  ui.actions = h("div", { class: "ja-actions" });
  ui.wrap = h("div", { class: "board-wrap ja-wrap" }, ui.city, h("div", { class: "ja-side" }, ui.handLabel, ui.hand, ui.actions));

  ui.review = h("div", { class: "review", hidden: true });
  ui.players = h("div", { class: "players" });
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Turn" }, ui.review, ui.players, ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start(settings.options, []) }, "New game")));

  const setup = buildSetup(game, settings, {
    onPlayer(p, v) {
      settings.players[p] = savedPlayers[p] = v;
      persist();
      stop();
      trying = EMPTY;
      revealed = null;
      writeHash(game, settings.options, settings.players, line);
      render();
      advance();
    },
    onAiTime(v) { settings.aiTime = v; persist(); },
    onPieceStyle(v) { settings.pieceStyle = v; persist(); render(); },
    onOption(key, v) { start({ ...settings.options, [key]: v }, []); },
  });
  ui.log = createLogView({
    onJump: seek,
    onStep: (dir) => seek(stepCursor(entries, line.cursor, dir)),
    onCopy: () => navigator.clipboard.writeText(location.href),
  });
  const frame = gamePage({
    id: game.id, title: game.title, root, board: ui.wrap, turnCard: ui.turnCard,
    sections: [section("log", "Log", ui.log.node, { open: true })], setup: setup.node,
  });

  // ---- who is who ----

  const isAI = (p) => settings.players[p] === "ai";
  const twoHumans = () => PLAYERS.every((p) => !isAI(p));
  // The player whose hand is on the table, and whether it is face up.
  const viewer = () => (PLAYERS.some(isAI) ? PLAYERS.find((p) => !isAI(p)) ?? s.turn : s.turn);
  const handShown = () => (twoHumans() ? revealed === s.turn && isLive(line) : !isAI(viewer()));
  const over = () => s.phase === "over";
  const myTurn = () => isLive(line) && !thinking && (s.phase === "play" || s.phase === "token") && !isAI(s.turn) && handShown();

  // ---- play ----

  function stop() {
    generation++;
    ai.cancel();
    thinking = false;
    clearTimeout(timer);
    timer = null;
  }

  // Show `moves` under `options`, dealing the city and the hands if they
  // are not among them yet.
  function start(options, moves, at = moves.length, players = null) {
    stop();
    if (players) {
      settings.players = { ...players };
      for (const [p, control] of Object.entries(setup.playerControls)) control.set(settings.players[p]);
    }
    settings.options = resolveOptions(game, options);
    persist();
    for (const [k, control] of Object.entries(setup.optionControls)) control.set(settings.options[k]);
    const full = replay(game, settings.options, moves, { strict: false });
    s = full.state;
    const dealt = [...full.moves];
    while (s.phase === "deal") {
      const move = sampleChance(game, s);
      game.applyMove(s, move);
      dealt.push(move);
    }
    result = game.outcome(s);
    entries = logEntries(game, settings.options, dealt);
    turns = groupTurns(entries);
    line = timeline(dealt, dealt.length > moves.length ? dealt.length : at);
    trying = EMPTY;
    looked = null;
    revealed = null;
    errorText = "";
    if (!isLive(line)) load();
    writeHash(game, settings.options, settings.players, line);
    render();
    advance();
  }

  const load = () => { s = replay(game, settings.options, line.moves.slice(0, line.cursor)).state; };

  // The number of plies in the opening deal, before which there is nothing to see.
  const opening = () => entries.findIndex((e) => e.player !== null);

  function seek(n) {
    const first = opening() < 0 ? line.moves.length : opening();
    const target = jump(line, Math.max(first, n));
    if (target.cursor === line.cursor) return;
    stop();
    line = target;
    load();
    trying = EMPTY;
    looked = null;
    writeHash(game, settings.options, settings.players, line);
    render(true);
    advance();
  }

  function play(move) {
    const legal = findLegalMove(game, s, move);
    if (legal === null) return;
    const { entry } = playAndDescribe(game, s, legal);
    entries = [...entries, entry];
    turns = groupTurns(entries);
    const moves = [...line.moves, legal];
    line = timeline(moves);
    result = game.outcome(s);
    looked = null;
    writeHash(game, settings.options, settings.players, line);
  }

  // Play the turn being tried.
  function commit() {
    if (!ready()) return;
    const { card, cell, token } = trying;
    const player = s.turn;
    trying = EMPTY;
    if (s.phase === "play") play(`play:${card}:${cell}`);
    if (s.phase === "token" && s.turn === player) play(token === null ? "pass" : [token]);
    render(true);
    advance();
  }

  const ready = () => myTurn() && (s.phase === "token" || trying.cell !== null);

  // Draw, or ask the AI for its move.
  function advance() {
    if (!isLive(line) || over() || thinking || timer) return;
    const gen = generation;
    if (game.toMove(s) === CHANCE) {
      timer = setTimeout(() => {
        timer = null;
        if (gen !== generation) return;
        play(sampleChance(game, s));
        render(true);
        advance();
      }, DRAW_MS);
      return;
    }
    if (!isAI(s.turn)) return;
    thinking = true;
    render();
    // A turn is two choices, the card and the token, which share the time.
    ai.choose({ options: settings.options, moves: line.moves, timeMs: parseFloat(settings.aiTime) * 500 })
      .then((move) => {
        if (gen !== generation) return;
        thinking = false;
        if (move !== null) play(move);
        render(true);
        advance();
      })
      .catch((err) => {
        if (gen !== generation) return;
        console.error(err);
        thinking = false;
        errorText = "The AI failed to choose a move (see the console).";
        render();
      });
  }

  // ---- input ----

  function onHand(card) {
    if (!myTurn() || s.phase !== "play") return;
    trying = trying.card === card ? EMPTY : { ...EMPTY, card };
    looked = null;
    render(true);
  }

  function onSpace(cell) {
    trying = { ...trying, cell };
    // The token stays if it still may.
    const t = shown(false);
    if (trying.token !== null && !mayClaim(t.cards, t.tokens, districts(t.cards, t.tokens), trying.token, s.turn)) trying.token = null;
    looked = null;
    render(true);
  }

  function onCity(cell, claimable) {
    if (claimable) {
      trying = { ...trying, token: trying.token === cell ? null : cell };
      looked = null;
    } else {
      looked = looked === cell ? null : cell;
    }
    render();
  }

  // The cards and tokens as shown: with the turn being tried, if there is one.
  function shown(withToken = true) {
    const cards = s.cards.slice();
    const tokens = s.tokens.slice();
    if (trying.cell !== null) cards[trying.cell] = trying.card;
    if (withToken && trying.token !== null) tokens[trying.token] = s.turn;
    return { cards, tokens };
  }

  // ---- rendering ----

  // The last turn's card and token, for the marks and the status line.
  function lastTurn() {
    let token = null;
    for (let i = line.cursor - 1; i >= 0; i--) {
      const m = line.moves[i];
      if (Array.isArray(m)) token = m[0];
      else if (m.startsWith("play:")) return { player: entries[i].player, ...parsePlay(m), token };
    }
    return null;
  }

  const minimal = () => settings.pieceStyle === "minimal";
  const face = (card) => squareSvg(card === null ? null : DECK[card], { cls: "ja-face", dark: isDark(), minimal: minimal() });

  function renderCity(now, d) {
    const claiming = ready() && s.left[s.turn] > 0;
    const before = claiming ? shown(false) : null;
    const open = claiming ? districts(before.cards, before.tokens) : null;
    const last = trying.card === null && !over() ? lastTurn() : null;
    const marks = looked === null ? null : new Set([0, 1].map((i) => d.at[looked * 2 + i]).filter((x) => x >= 0));
    const place = (c) => `--col: ${c % SIZE}; --row: ${SIZE - 1 - Math.floor(c / SIZE)}`;
    const where = (c) => `row ${SIZE - Math.floor(c / SIZE)}, column ${(c % SIZE) + 1}`;
    const spaces = myTurn() && trying.card !== null ? new Set(openCells(s.cards)) : new Set();
    const spot = TOKEN_AT[settings.pieceStyle];
    const nodes = [];
    for (let i = 0; i < CELLS; i++) {
      const c = (SIZE - 1 - Math.floor(i / SIZE)) * SIZE + (i % SIZE);   // reading order
      const card = now.cards[c];
      if (card < 0) {
        nodes.push(spaces.has(c)
          ? h("button", { type: "button", class: "ja-cell ja-space", style: place(c), "aria-label": `Empty space, ${where(c)}`, onclick: () => onSpace(c) })
          : h("div", { class: "ja-cell ja-empty", style: place(c) }));
        continue;
      }
      const claimable = claiming && mayClaim(before.cards, before.tokens, open, c, s.turn);
      const svg = face(card);
      const owners = SUITS_OF[card].map((_, k) => d.owner[d.at[c * 2 + k]]);
      owners.forEach((owner, k) => {
        if (!owner) return;
        const { x, y, size } = squareSuitAt(k, { minimal: minimal() });
        svg.append(svgEl("circle", { cx: x, cy: y, r: size / 2 + 0.5, fill: "none", stroke: game.players[owner].fill, "stroke-width": 4 }));
      });
      if (now.tokens[c]) svg.append(token(now.tokens[c]));
      else if (claimable) svg.append(svgEl("circle", { class: "ja-claim", cx: spot.x, cy: spot.y, r: 17, fill: game.players[s.turn].fill, stroke: "#ffffff" }));
      const off = marks && ![0, 1].some((k) => marks.has(d.at[c * 2 + k]));
      const held = SUITS_OF[card].map((_, k) => `${SUIT_NAMES[DECK[card].suits[k]]} ${owners[k] ? name(owners[k]) : "open"}`).join(", ");
      nodes.push(h("button", {
        type: "button", style: place(c), "data-id": DECK[card].id, "data-cell": c,
        class: `ja-cell ja-card${c === trying.cell ? " trying" : ""}${last && (last.cell === c || last.token === c) ? " last" : ""}${off ? " off" : ""}${claimable ? " claimable" : ""}`,
        "aria-label": `${cardName(DECK[card])}, ${where(c)}. ${held}${now.tokens[c] ? `. ${name(now.tokens[c])}'s token` : ""}${claimable ? ". Put a token here" : ""}`,
        onclick: () => onCity(c, claimable),
      }, svg));
    }
    ui.city.replaceChildren(...nodes, links(now, d, marks));
  }

  const token = (p) => {
    const { x: cx, y: cy } = TOKEN_AT[settings.pieceStyle];
    const g = svgEl("g", { class: "ja-token" });
    g.append(
      svgEl("circle", { cx, cy, r: 21, fill: game.players[p].fill, stroke: "#ffffff", "stroke-width": 4 }),
      svgEl("circle", { cx, cy, r: 13, fill: "none", stroke: "#ffffff", "stroke-width": 2, opacity: 0.65 }));
    return g;
  };

  // A bar over the gap between two cards for each suit they share, in the
  // color of the player who controls that district.
  function links(now, d, marks) {
    const step = SQUARE + 8;
    const svg = svgEl("svg", { class: "ja-links", viewBox: `0 0 ${SIZE * step - 8} ${SIZE * step - 8}`, "aria-hidden": "true" });
    for (let c = 0; c < CELLS; c++) {
      if (now.cards[c] < 0) continue;
      for (const m of NEAR[c]) {
        if (m < c || now.cards[m] < 0) continue;
        const both = [0, 1].map((k) => d.at[c * 2 + k]).filter((x) => x >= 0 && (d.at[m * 2] === x || d.at[m * 2 + 1] === x));
        both.forEach((x, i) => {
          const across = m === c + 1;
          const along = 50 + (both.length > 1 ? (i ? 15 : -15) : 0);
          const left = (c % SIZE) * step;
          const top = (SIZE - 1 - Math.floor(c / SIZE)) * step;
          const box = across ? { x: left + SQUARE - 5, y: top + along - 10, width: 18, height: 20 }
            : { x: left + along - 10, y: top - 13, width: 20, height: 18 };
          svg.append(svgEl("rect", {
            ...box, rx: 5, class: `ja-link${marks && !marks.has(x) ? " off" : ""}`,
            ...(d.owner[x] ? { style: `fill: ${game.players[d.owner[x]].fill}` } : {}),
          }));
        });
      }
    }
    return svg;
  }

  function renderHand() {
    const p = viewer();
    const up = handShown();
    const active = myTurn() && s.phase === "play";
    ui.handLabel.textContent = over() ? "" : `Deck ${s.deck.length}`;
    ui.hand.replaceChildren(...s.hands[p].map((card) => {
      if (!up) return h("div", { class: "ja-held" }, face(null));
      if (card === trying.card && trying.cell !== null) {
        return h("button", {
          type: "button", class: "ja-held ja-back", "aria-label": `Take back ${theCard(DECK[card])}`,
          onclick: () => { trying = { ...EMPTY, card }; render(true); },
        });
      }
      return h("button", {
        type: "button", class: `ja-held ja-card${card === trying.card ? " selected" : ""}`, "data-id": DECK[card].id,
        title: cardName(DECK[card]), "aria-label": cardName(DECK[card]), "aria-pressed": String(card === trying.card), disabled: !active,
        onclick: () => onHand(card),
      }, face(card));
    }));
  }

  function renderActions() {
    const buttons = [];
    if (over() && isLive(line)) {
      buttons.push(h("button", { class: "btn primary", onclick: () => start(settings.options, []) }, "New game"));
    } else if (isLive(line) && twoHumans() && !handShown() && game.toMove(s) !== CHANCE) {
      buttons.push(h("button", { class: "btn primary", onclick: () => { revealed = s.turn; render(); } }, "Show hand"));
    } else if (!isLive(line)) {
      buttons.push(h("button", { class: "btn", onclick: () => seek(line.moves.length) }, "Latest"));
    } else if (PLAYERS.some((p) => !isAI(p))) {
      buttons.push(
        h("button", { class: "btn primary", disabled: !ready(), onclick: commit }, "Play"),
        h("button", {
          class: "btn", disabled: trying.card === null && trying.token === null, onclick: () => { trying = EMPTY; render(true); },
        }, "Clear"));
    }
    ui.actions.replaceChildren(...buttons);
  }

  function renderPlayers(d) {
    ui.players.replaceChildren(...PLAYERS.map((p) => {
      const active = !over() && p === s.turn;
      const left = s.left[p] - (p === s.turn && trying.token !== null ? 1 : 0);
      return h("div", { class: `player-row${active ? " active" : ""}` },
        h("span", { class: "turn-stone", style: `background:${game.players[p].fill}` }),
        h("span", { class: "player-name" }, name(p)),
        isAI(p) ? h("span", { class: "player-tag" }, "AI") : null,
        active && thinking ? h("span", { class: "thinking", "aria-label": "thinking" }, h("span"), h("span"), h("span")) : null,
        h("span", { class: "player-score" },
          h("span", { class: "ja-pips", role: "img", title: `${plural(left, "token")} left`, "aria-label": `${plural(left, "token")} left` },
            Array.from({ length: TOKENS }, (_, i) => h("i", { style: `--token: ${game.players[p].fill}`, class: i < left ? "" : "spent" }))),
          h("span", { class: "score-main" }, String(d.scores[p]))));
    }));
  }

  function statusText(now, d) {
    if (errorText) return errorText;
    if (looked !== null) {
      const card = DECK[now.cards[looked]];
      const parts = card.suits.map((suit, k) => {
        const x = d.at[looked * 2 + k];
        return `${SUIT_NAMES[suit]}: ${plural(d.size[x], "card")}, ${d.owner[x] ? `${name(d.owner[x])}'s` : "open"}`;
      });
      return `${cardName(card)}. ${parts.join(". ")}.`;
    }
    if (over()) return "";
    if (trying.cell !== null || trying.token !== null) {
      const { scores } = districts(s.cards, s.tokens);
      const change = PLAYERS.map((p) => `${name(p)} ${signed(d.scores[p] - scores[p])}`).join(", ");
      const hint = trying.token !== null ? "" : s.left[s.turn] ? " Tap a marked card to add a token, or press Play." : " Press Play.";
      return `${change}.${hint}`;
    }
    if (trying.card !== null) return `${capitalize(cardName(DECK[trying.card]))}: choose a space.`;
    const last = lastTurn();
    const did = last ? `${name(last.player)} played ${theCard(DECK[last.card])}${last.token === null ? "" : last.token === last.cell ? " with a token" : ` and put a token on ${theCard(DECK[s.cards[last.token]])}`}.` : "";
    const todo = !isLive(line) || thinking || game.toMove(s) === CHANCE || isAI(s.turn) ? ""
      : !handShown() ? `${name(s.turn)} to play: press Show hand when only you can see it.`
      : s.phase === "token" ? "Put a token on a marked card, or press Play."
      : "Choose a card from your hand.";
    return `${did} ${todo}`.trim();
  }

  function renderStatus(now, d) {
    ui.review.hidden = isLive(line);
    if (!isLive(line)) {
      ui.review.replaceChildren(h("div", { class: "review-text" }, h("b", {}, "Viewing an earlier position")),
        h("button", { class: "btn", onclick: () => seek(line.moves.length) }, "Back to latest"));
    }
    const text = statusText(now, d);
    ui.status.replaceChildren(...[
      over() ? h("div", { class: "verdict" }, h("b", {}, "Game over"), " · ", h("b", {}, verdict(game.outcome(s)))) : null,
      over() ? h("div", { class: "scoreline" }, `${d.scores[1]} to ${d.scores[2]} points.`) : null,
      text ? h("span", {}, text) : null,
    ].filter(Boolean));
  }

  const verdict = (r) => (r.winner ? `${name(r.winner)} wins` : "Draw");

  // Draw everything; with `animate`, slide the cards that moved and fade in
  // the new ones.
  function render(animate = false) {
    const rects = animate ? cardRects(ui.wrap) : null;
    const focus = document.activeElement?.closest?.(".ja-wrap [data-id]")?.dataset.id;
    const now = shown();
    const d = districts(now.cards, now.tokens);
    renderCity(now, d);
    renderHand();
    renderActions();
    renderPlayers(d);
    renderStatus(now, d);
    ui.log.update({ turns, cursor: line.cursor, length: line.moves.length, players: game.players, result: result ? verdict(result) : "" });
    fit();
    // The cards are new elements: give a keyboard its place back.
    if (focus) ui.wrap.querySelector(`[data-id="${focus}"]`)?.focus({ preventScroll: true });
    if (!rects) return;
    for (const el of ui.wrap.querySelectorAll("[data-id]")) el.classList.toggle("dealt", !rects.has(el.dataset.id));
    slideCards(ui.wrap, rects, { duration: MOVE_MS });
  }

  // ---- layout: the largest city that fits ----
  //
  // The hand is a column beside the city on a wide page, and a row under it
  // on a narrow one.

  function fit() {
    const { wide, w, h: high } = frame.room(ui.wrap, { reserve: NARROW_RESERVE_PX, frameless: true });
    if (w <= 0 || high <= 0) return;
    ui.wrap.classList.toggle("beside", wide);
    const gap = Math.max(3, Math.min(8, Math.round(w / 110)));
    const gaps = (SIZE - 1) * gap;
    let cell;
    if (wide) {
      cell = Math.min((w - gaps - 4 * gap) / (SIZE + HAND_SCALE), (high - gaps) / SIZE);
    } else {
      cell = (w - gaps) / SIZE;
    }
    cell = Math.floor(Math.max(MIN_CELL, Math.min(MAX_CELL, cell)));
    let held = Math.floor(cell * HAND_SCALE);
    if (wide) held = Math.max(MIN_CELL, Math.min(held, Math.floor((SIZE * cell + gaps - BUTTONS_PX - 24) / 3 - gap)));
    for (const [key, v] of [["cell", cell], ["gap", gap], ["held", held]]) ui.wrap.style.setProperty(`--ja-${key}`, `${v}px`);
  }

  frame.onResize(fit);
  onThemeChange(() => render());

  window.addEventListener("hashchange", fromHash);
  function fromHash() {
    const linked = readHash(game);
    if (linked) start({ ...settings.options, ...linked.options }, linked.moves, linked.at, linked.players);
    return linked;
  }

  document.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target instanceof Element && e.target.closest("select, input, textarea")) return;
    const to = {
      ArrowLeft: stepCursor(entries, line.cursor, -1), ArrowRight: stepCursor(entries, line.cursor, 1), Home: 0, End: line.moves.length,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    seek(to);
  });

  if (!fromHash()) start(settings.options, []);

  return {
    get state() { return s; },
    get moves() { return line.moves.slice(); },
    get cursor() { return line.cursor; },
    jump: seek,
    reset: () => start(settings.options, []),
    art,
  };
}
