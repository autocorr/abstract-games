// Match Three: the page. Builds the usual game page layout (the board on the
// left, the gutter with the turn card, Setup and Rules on the right) around
// the rules in rules.js.
//
// Swap two pieces by dragging one toward the other, or by tapping one and
// then the other (or with the arrow keys and Space). Each piece is an
// element keyed by its id, so a swap, a clear and the pieces falling in
// after it animate one step after another. Timed games keep a countdown
// that stops while paused or while the page is hidden.

import { MODES, KIND_COUNTS, DEFAULT_KINDS, DEFAULT_MODE, SIZE, adjacent, canSwap, colOf, endGame, findMoves, newGame, rowOf, swap } from "./rules.js";
import { pieceName, pieceSvg } from "./pieces.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { games } from "../../games.js";

const ID = "match-three";
const TITLE = "Match Three";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;   // below the board on a phone, so the turn card peeks up
const MAX_BOARD_PX = 640;
const DRAG_FRACTION = 0.3;      // how far, in cells, a press moves before it is a swap
const SWAP_MS = 170;
const CLEAR_MS = 230;
const FALL_MS = 150;            // plus FALL_ROW_MS for each row fallen
const FALL_ROW_MS = 35;
const SHUFFLE_MS = 450;
const POP_MS = 800;

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  return {
    mode: stored.mode in MODES ? stored.mode : DEFAULT_MODE,
    kinds: KIND_COUNTS.includes(stored.kinds) ? stored.kinds : DEFAULT_KINDS,
    best: stored.best && typeof stored.best === "object" ? stored.best : {},
  };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or storage disabled: settings just won't persist.
  }
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (r, c) => r * SIZE + c;
const formatTime = (ms) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const CASCADE_WORDS = ["", "", "Double", "Triple", "Quadruple"];

// ---- mount ----

export function mountMatch3(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = games.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let history = [];          // states before each swap, for Undo
  let gen = 0;               // bumped by a new game or Undo, which stops any animation
  let busy = false;          // a swap is animating
  let selected = null;       // a tapped cell
  let hint = null;           // [a, b] shown by Hint
  let drag = null;           // a press on the board: { cell, x, y, pointerId }
  let cursor = 0;            // the keyboard's cell
  let message = "";
  let newBest = false;
  let elapsed = 0;           // Timed: ms on the clock before the current run
  let runningSince = null;
  let paused = false;
  const els = new Map();     // piece id -> element

  const clock = () => elapsed + (runningSince === null ? 0 : performance.now() - runningSince);
  const remaining = () => MODES.timed.seconds * 1000 - clock();
  const timed = () => s.mode === "timed";
  const startClock = () => { if (timed() && runningSince === null && !paused && !s.over && !document.hidden) runningSince = performance.now(); };
  const stopClock = () => { if (runningSince !== null) { elapsed += performance.now() - runningSince; runningSince = null; } };
  const ms = (n) => (reducedMotion() ? 0 : n);

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname }, "← Games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.cursor = h("div", { class: "m3-cursor", "aria-hidden": "true" });
  ui.board = h("div", {
    class: "m3-board", tabindex: "0", role: "application",
    "aria-label": "Board. Arrow keys move, Space picks a piece, then a neighbor to swap.",
    onpointerdown: onPointerDown, onkeydown: onKey,
    onfocus: () => ui.board.classList.toggle("keyed", ui.board.matches(":focus-visible")),
    onblur: () => ui.board.classList.remove("keyed"),
  }, ui.cursor);
  ui.resume = h("button", { class: "btn primary", onclick: () => setPaused(false) }, "Resume");
  ui.pauseCover = h("div", { class: "m3-cover", hidden: true }, h("p", {}, "Paused"), ui.resume);
  ui.endTitle = h("b", {});
  ui.endScore = h("p", {});
  ui.endCover = h("div", { class: "m3-cover m3-end", hidden: true }, ui.endTitle, ui.endScore,
    h("button", { class: "btn primary", onclick: () => start() }, "New game"));
  ui.boardWrap = h("div", { class: "board-wrap m3-wrap" }, ui.board, ui.pauseCover, ui.endCover);
  ui.boardCol = h("main", { class: "board-col" }, ui.boardWrap);

  const stat = (label) => {
    const value = h("span", { class: "m3-stat-value" });
    const name = h("span", { class: "m3-stat-label" }, label);
    return { node: h("div", { class: "m3-stat" }, name, value), value, name };
  };
  ui.score = stat("Score");
  ui.second = stat("Moves");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.hint = h("button", { class: "btn", onclick: showHint }, "Hint");
  ui.undo = h("button", { class: "btn", onclick: onUndo }, "Undo");
  ui.pause = h("button", { class: "btn", onclick: () => setPaused(!paused) }, "Pause");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "m3-stats" }, ui.score.node, ui.second.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" }, ui.hint, ui.undo, ui.pause, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Mode", Object.entries(MODES).map(([value, m]) => ({ value, label: m.name })), settings.mode,
      (v) => { settings.mode = v; persist(); start(); }).node,
    choiceRow("Kinds", KIND_COUNTS.map((n) => ({ value: n, label: String(n) })), settings.kinds,
      (v) => { settings.kinds = Number(v); persist(); start(); }).node,
    choiceRow("Theme", THEMES, loadTheme(), setTheme).node);
  ui.setup = section("setup", "Setup", setupNode, { open: wideQuery.matches });
  const rulesTemplate = document.getElementById("rules");
  ui.rules = section("rules", "Rules", [
    blurb ? h("p", { class: "rules-blurb" }, blurb) : null,
    rulesTemplate ? h("div", { class: "rules" }, rulesTemplate.content.cloneNode(true)) : null,
  ]);

  ui.gutter = h("aside", { class: "gutter" }, ui.head, ui.turnCard, ui.setup, ui.rules);
  ui.page = h("div", { class: "page" }, ui.boardCol, ui.gutter);
  root.append(ui.page);

  // ---- play ----

  function start() {
    gen++;
    s = newGame({ kinds: settings.kinds, mode: settings.mode });
    history = [];
    busy = false;
    selected = null;
    hint = null;
    message = "";
    newBest = false;
    elapsed = 0;
    runningSince = null;
    paused = false;
    startClock();
    rebuild();
    render();
  }

  const bestKey = () => `${s.mode}-${s.kinds}`;

  function onUndo() {
    if (busy || timed() || !history.length) return;
    gen++;
    s = history.pop();
    selected = null;
    hint = null;
    message = "";
    newBest = false;
    rebuild();
    render();
  }

  function showHint() {
    if (busy || s.over || paused) return;
    const moves = findMoves(s);
    hint = moves[Math.floor(Math.random() * moves.length)] ?? null;
    selected = null;
    message = hint ? "Swap the two highlighted pieces." : "";
    marks();
    render();
  }

  function onCell(cell) {
    if (busy || s.over || paused) return;
    if (selected === null || selected === cell) {
      selected = selected === cell ? null : cell;
    } else if (adjacent(selected, cell)) {
      const from = selected;
      selected = null;
      trySwap(from, cell);
      return;
    } else {
      selected = cell;
    }
    marks();
  }

  async function trySwap(a, b) {
    if (busy || s.over || paused) return;
    const my = gen;
    busy = true;
    hint = null;
    selected = null;
    marks();
    const elA = els.get(s.board[a].id);
    const elB = els.get(s.board[b].id);
    if (!canSwap(s, a, b)) {
      message = "That swap lines up nothing.";
      render();
      bounce(elA, a, b);
      bounce(elB, b, a);
      await wait(ms(2 * SWAP_MS));
      if (my === gen) busy = false;
      return;
    }
    history.push(structuredClone(s));
    const result = swap(s, a, b);
    message = "";
    render();
    moveTo(elA, b, SWAP_MS);
    moveTo(elB, a, SWAP_MS);
    await wait(ms(SWAP_MS));
    for (const step of result.steps) {
      if (my !== gen) return;
      await playStep(step);
    }
    if (my !== gen) return;
    if (result.shuffled) {
      message = "No move was left, so the pieces were mixed up.";
      layout(result.shuffled, SHUFFLE_MS);
      render();
      await wait(ms(SHUFFLE_MS));
      if (my !== gen) return;
    }
    busy = false;
    if (timed() && remaining() <= 0) endGame(s);
    if (s.over) finish();
    render();
  }

  // One step: the cleared pieces vanish (special pieces that go off flare
  // first), the special pieces made appear, then the pieces fall.
  async function playStep(step) {
    const my = gen;
    const fired = new Set(step.fired);
    for (const cell of step.clear) {
      const el = els.get(step.before[cell].id);
      if (!el) continue;
      els.delete(step.before[cell].id);
      vanish(el, fired.has(cell));
    }
    for (const { cell, piece } of step.made) {
      const el = pieceEl(piece, cell);
      if (!reducedMotion()) el.animate([{ transform: `${placeOf(cell)} scale(0.2)`, opacity: 0 }, { transform: placeOf(cell), opacity: 1 }], { duration: CLEAR_MS, easing: "ease-out" });
    }
    popScore(step);
    if (step.chain > 1) message = `${CASCADE_WORDS[step.chain] ?? `${step.chain}×`} cascade!`;
    render();
    await wait(ms(CLEAR_MS + (fired.size ? 80 : 0)));
    if (my !== gen) return;
    const longest = layout(step.after);
    await wait(ms(FALL_MS + longest * FALL_ROW_MS));
  }

  function finish() {
    stopClock();
    const key = bestKey();
    const best = settings.best[key];
    newBest = s.score > 0 && (best === undefined || s.score > best);
    if (newBest) {
      settings.best[key] = s.score;
      persist();
    }
  }

  function setPaused(on) {
    if (!timed() || s.over || paused === on) return;
    paused = on;
    if (on) stopClock();
    else startClock();
    render();
  }

  // ---- input ----

  function cellAt(clientX, clientY) {
    const r = ui.board.getBoundingClientRect();
    const c = Math.floor(((clientX - r.left) / r.width) * SIZE);
    const row = Math.floor(((clientY - r.top) / r.height) * SIZE);
    return c >= 0 && c < SIZE && row >= 0 && row < SIZE ? at(row, c) : null;
  }

  function onPointerDown(e) {
    if (drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const cell = cellAt(e.clientX, e.clientY);
    if (cell === null) return;
    drag = { cell, x: e.clientX, y: e.clientY, pointerId: e.pointerId, swapped: false };
    ui.board.classList.remove("keyed");
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", endDrag);
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId || drag.swapped) return;
    const cellPx = ui.board.getBoundingClientRect().width / SIZE;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < cellPx * DRAG_FRACTION) return;
    drag.swapped = true;
    const r = rowOf(drag.cell) + (Math.abs(dy) > Math.abs(dx) ? Math.sign(dy) : 0);
    const c = colOf(drag.cell) + (Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0);
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
      selected = null;
      trySwap(drag.cell, at(r, c));
    }
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { cell, swapped } = drag;
    endDrag();
    if (!swapped) onCell(cell);
  }

  function endDrag() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", endDrag);
    drag = null;
  }

  const KEYS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

  function onKey(e) {
    const d = KEYS[e.key];
    if (d) {
      e.preventDefault();
      const r = Math.min(SIZE - 1, Math.max(0, rowOf(cursor) + d[0]));
      const c = Math.min(SIZE - 1, Math.max(0, colOf(cursor) + d[1]));
      cursor = at(r, c);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onCell(cursor);
    } else if (e.key === "Escape") {
      selected = null;
    } else {
      return;
    }
    ui.board.classList.add("keyed");
    marks();
  }

  // ---- pieces ----

  const placeOf = (cell) => `translate(${colOf(cell) * 100}%, ${rowOf(cell) * 100}%)`;

  function pieceEl(p, cell) {
    const el = h("div", { class: "m3-piece", "data-cell": cell }, pieceSvg(p));
    el.style.transform = placeOf(cell);
    els.set(p.id, el);
    ui.board.append(el);
    return el;
  }

  function moveTo(el, cell, duration) {
    const from = el.style.transform;
    el.style.transform = placeOf(cell);
    el.dataset.cell = cell;
    if (duration && !reducedMotion()) el.animate([{ transform: from }, { transform: el.style.transform }], { duration, easing: "ease-in-out" });
  }

  function bounce(el, cell, toward) {
    if (reducedMotion()) return;
    const mid = `translate(${(colOf(cell) + (colOf(toward) - colOf(cell)) * 0.5) * 100}%, ${(rowOf(cell) + (rowOf(toward) - rowOf(cell)) * 0.5) * 100}%)`;
    el.animate([{ transform: placeOf(cell) }, { transform: mid }, { transform: placeOf(cell) }], { duration: 2 * SWAP_MS, easing: "ease-in-out" });
  }

  function vanish(el, flare) {
    if (reducedMotion()) { el.remove(); return; }
    const at = (k) => `${el.style.transform} scale(${k})`;
    const frames = flare
      ? [{ transform: at(1), opacity: 1, filter: "brightness(1)" }, { transform: at(1.35), opacity: 1, filter: "brightness(1.8)", offset: 0.45 }, { transform: at(0.2), opacity: 0, filter: "brightness(1.8)" }]
      : [{ transform: at(1), opacity: 1 }, { transform: at(0.2), opacity: 0 }];
    el.style.zIndex = "2";
    el.animate(frames, { duration: CLEAR_MS + (flare ? 80 : 0), easing: "ease-in", fill: "forwards" }).onfinish = () => el.remove();
  }

  // Put each piece of `board` in its cell: pieces already shown slide
  // there (over `duration` ms, or by how far they fall), new ones fall in
  // from above the board. Returns the most rows any piece fell.
  function layout(board, duration = null) {
    const newIn = Array(SIZE).fill(0);
    for (let i = 0; i < board.length; i++) if (!els.has(board[i].id)) newIn[colOf(i)]++;
    let longest = 0;
    const animate = !reducedMotion();
    board.forEach((p, cell) => {
      let el = els.get(p.id);
      let fromRow;
      let fromCol = colOf(cell);
      if (!el) {
        el = pieceEl(p, cell);
        fromRow = rowOf(cell) - newIn[colOf(cell)];
      } else {
        const was = Number(el.dataset.cell);
        fromRow = rowOf(was);
        fromCol = colOf(was);
        el.style.transform = placeOf(cell);
        el.dataset.cell = cell;
        el.setAttribute("aria-label", pieceName(p));
      }
      const rows = rowOf(cell) - fromRow;
      if (!animate || (rows === 0 && fromCol === colOf(cell))) return;
      longest = Math.max(longest, rows);
      el.animate([{ transform: `translate(${fromCol * 100}%, ${fromRow * 100}%)` }, { transform: placeOf(cell) }],
        { duration: duration ?? FALL_MS + rows * FALL_ROW_MS, easing: duration ? "ease-in-out" : "cubic-bezier(.5,0,.9,.6)", fill: "backwards" });
    });
    return longest;
  }

  function rebuild() {
    for (const el of els.values()) el.remove();
    for (const el of ui.board.querySelectorAll(".m3-piece, .m3-pop")) el.remove();
    els.clear();
    s.board.forEach((p, cell) => pieceEl(p, cell).setAttribute("aria-label", pieceName(p)));
    marks();
  }

  // The points of a step, floating up from the middle of what it cleared.
  function popScore(step) {
    if (reducedMotion()) return;
    const n = step.clear.length;
    const r = step.clear.reduce((t, c) => t + rowOf(c), 0) / n;
    const c = step.clear.reduce((t, c2) => t + colOf(c2), 0) / n;
    const el = h("div", { class: "m3-pop", "aria-hidden": "true" }, `+${step.points}`);
    el.style.left = `${((c + 0.5) / SIZE) * 100}%`;
    el.style.top = `${((r + 0.5) / SIZE) * 100}%`;
    ui.board.append(el);
    el.animate([{ translate: "-50% -50%", opacity: 1 }, { translate: "-50% -160%", opacity: 0 }], { duration: POP_MS, easing: "ease-out", fill: "forwards" })
      .onfinish = () => el.remove();
  }

  // Selection, hint and keyboard cursor.
  function marks() {
    const sel = selected !== null ? s.board[selected]?.id : null;
    const hinted = new Set(hint ? hint.map((c) => s.board[c].id) : []);
    for (const [id, el] of els) {
      el.classList.toggle("selected", id === sel);
      el.classList.toggle("hint", hinted.has(id));
    }
    ui.cursor.style.transform = placeOf(cursor);
  }

  // ---- rendering ----

  function render() {
    ui.score.value.textContent = String(s.score);
    if (timed()) {
      ui.second.name.textContent = "Time";
      ui.second.value.textContent = formatTime(s.over ? Math.max(0, remaining()) : remaining());
    } else if (s.mode === "moves") {
      ui.second.name.textContent = "Moves left";
      ui.second.value.textContent = String(s.movesLeft);
    } else {
      ui.second.name.textContent = "Moves";
      ui.second.value.textContent = String(s.moves);
    }
    const best = settings.best[bestKey()];
    ui.best.value.textContent = best === undefined ? "—" : String(best);
    ui.best.node.title = `Best score in ${MODES[s.mode].name} with ${s.kinds} kinds`;

    ui.undo.disabled = timed() || busy || !history.length;
    ui.undo.title = timed() ? "Undo is off in Timed games" : "";
    ui.hint.disabled = s.over || paused;
    ui.pause.hidden = !timed();
    ui.pause.disabled = s.over;
    ui.pause.textContent = paused ? "Resume" : "Pause";
    ui.boardWrap.classList.toggle("paused", paused);
    ui.pauseCover.hidden = !paused;

    const showEnd = s.over && !busy;
    ui.endCover.hidden = !showEnd;
    ui.boardWrap.classList.toggle("finished", showEnd);
    if (showEnd) {
      ui.endTitle.textContent = timed() ? "Time's up!" : s.mode === "moves" ? "Out of moves!" : "No moves left!";
      ui.endScore.textContent = `Score ${s.score}`;
    }
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
  }

  function statusNodes() {
    const best = settings.best[bestKey()];
    if (s.over && !busy) {
      return [
        h("div", { class: "verdict" }, h("b", {}, `Final score: ${s.score}`)),
        h("div", { class: "scoreline" }, newBest ? "A new best score with these settings!" : best !== undefined ? `Best with these settings: ${best}.` : null),
        !timed() ? h("div", { class: "scoreline" }, "Undo to play on, or start a new game.") : null,
      ];
    }
    if (paused) return [h("span", {}, "Paused. The board is hidden until you resume.")];
    return [h("span", {}, message || "Swap two neighboring pieces to line up three or more of a kind.")];
  }

  // The countdown.
  setInterval(() => {
    if (!s || !timed() || runningSince === null) return;
    if (remaining() <= 0 && !s.over && !busy) {
      endGame(s);
      finish();
      render();
      return;
    }
    if (!s.over) ui.second.value.textContent = formatTime(remaining());
  }, 100);

  // A timed game pauses while the page is hidden.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (timed() && !s.over && !paused) setPaused(true);
      stopClock();
    } else {
      startClock();
    }
  });

  // ---- layout: the largest square board that fits ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  function fitBoard() {
    const wide = wideQuery.matches;
    const vh = svhProbe.getBoundingClientRect().height || window.innerHeight;
    const wrapStyle = getComputedStyle(ui.boardWrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
    let availW = ui.page.clientWidth;
    if (wide) availW -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    availW -= chromeX;
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : NARROW_RESERVE_PX;
    const availH = Math.floor(vh - top - chromeY - below);
    const side = Math.floor(Math.min(MAX_BOARD_PX, availW, Math.max(availH, 200)) / SIZE) * SIZE;
    if (side > 0) ui.board.style.setProperty("--m3-side", `${side}px`);
  }

  window.addEventListener("resize", fitBoard);
  window.addEventListener("orientationchange", fitBoard);
  wideQuery.addEventListener("change", fitBoard);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitBoard).observe(root);

  start();
  fitBoard();

  return {
    get state() { return s; },
    get busy() { return busy; },
    swap: trySwap,
    tap: onCell,
    hint: showHint,
    undo: onUndo,
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    reset: start,
  };
}
