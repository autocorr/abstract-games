// Spider's kind of solitaire: the page. Builds the usual game page layout (the
// columns with the runs taken off, Undo and the stock under them on the left;
// the gutter with the turn card, Setup and Rules on the right) around a game's
// own rules and cards.
//
// Play is by tap or drag. Tapping a card moves it and the cards below it to
// the best place (the first of the rules' targets()); tapping it again at
// once moves it on to the next place instead. Dragging chooses the place.
// Tapping a card that cannot be lifted moves the run at the end of its
// column. Moves animate from where the cards were, so a tap shows where they
// went.

import { h, readStored, writeStored } from "../ui/dom.js";
import { gamePage, reducedMotion } from "../ui/page.js";
import { cardDrag, slide, shake } from "./table.js";

const MAX_CARD_W = 96;
const MIN_CARD_W = 24;
const MOVE_MS = 190;
const DEAL_STAGGER_MS = 35;
const FAN = 0.28;              // the step between the stock's cards, in card widths

// The wins and the fewest moves in a win, for each of `variants`, from what a
// page of this kind stored.
export function loadRecords(stored, variants) {
  const wins = {};
  const best = {};
  for (const v of variants) {
    wins[v] = Number.isFinite(stored.wins?.[v]) ? stored.wins[v] : 0;
    best[v] = Number.isFinite(stored.best?.[v]) ? stored.best[v] : null;
  }
  return { wins, best };
}

// Mount the page of the game `id`. It supplies:
//   rules        its rules module: COLUMNS, RUNS, DEALS, canDeal, canLift, canMove,
//                deal, deals, move, runStart and targets, as in
//                games/spider/rules.js; a state has columns, stock, done,
//                moves and won
//   load(stored) its settings from what was stored, with those of
//                loadRecords()
//   newGame(settings)       a new game's state
//   variant(s)              the key of the wins and best that `s` counts for
//   bestTitle               what "Best" means
//   cardName(card)          a card in words
//   face(card, settings)    a card as an <svg class="tb-face">; null: its back
//   runCard(done)           the card that shows a run taken off
//   runFan       how much of it shows beside the next one, in card widths
//                (default: as in the stock)
//   aspect, backStrip, indexStrip   a card's height in widths, and how much
//                of its height a card shows, face down and face up, under
//                the next card of its column
//   deepest      [down, up]: the column of face-down and face-up cards that
//                the cards are sized to fit at full step
//   setupRows(settings, { save, start, redraw })   the Setup rows
//   statusNodes(s)          what the turn card says before a win (optional)
export function mountSpiderPage({
  id: ID, title: TITLE, rules, load, newGame, variant, bestTitle, cardName, face: drawFace, runCard, runFan = FAN,
  aspect: ASPECT, backStrip: BACK_STRIP, indexStrip: INDEX_STRIP, deepest, setupRows, statusNodes = () => [],
}, root = document.body) {
  const { COLUMNS, RUNS, DEALS, canDeal, canLift, canMove, deal, deals, move, runStart, targets } = rules;
  const STORAGE_KEY = `abstract-games:${ID}`;
  const settings = load(readStored(STORAGE_KEY));
  const persist = () => writeStored(STORAGE_KEY, settings);

  let s = null;              // the rules state
  let history = [];          // states before each move or deal
  let cycle = null;          // the last tap's move: { id, from, index, order, k, depth }
  let metrics = null;        // { w, gap, maxColH, wide } from the last fit

  // ---- DOM ----
  const ui = {};
  ui.table = h("div", { class: "tb-table", onclick: onTableClick, onpointerdown: (e) => drag.pointerDown(e) });
  ui.done = h("div", { class: "tb-done", "aria-label": "Runs taken off" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.stock = h("button", { type: "button", class: "tb-stock", onclick: onDeal });
  ui.bar = h("div", { class: "tb-bar" }, ui.done, ui.undo, ui.stock);
  ui.tableWrap = h("div", { class: "board-wrap tb-wrap" }, ui.table, ui.bar);
  ui.tableWrap.style.setProperty("--tb-columns", COLUMNS);
  ui.tableWrap.style.setProperty("--tb-done-w", 1 + (RUNS - 1) * runFan);
  ui.tableWrap.style.setProperty("--tb-stock-w", 1 + (DEALS - 1) * FAN);
  ui.layer = h("div", { class: "tb-layer", "aria-hidden": "true" });

  const stat = (label) => {
    const value = h("span", { class: "tb-stat-value" });
    return { node: h("div", { class: "tb-stat" }, h("span", { class: "tb-stat-label" }, label), value), value };
  };
  ui.runs = stat("Runs");
  ui.moves = stat("Moves");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "tb-stats" }, ui.runs.node, ui.moves.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const frame = gamePage({
    id: ID, title: TITLE, root, board: ui.tableWrap, turnCard: ui.turnCard, after: [ui.layer],
    setupRows: setupRows(settings, { save: persist, start, redraw: renderBoard }),
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start() {
    s = newGame(settings);
    history = [];
    cycle = null;
    drag.cancel();
    render();
  }

  // Apply `change` to the game as one undoable step, animating the cards
  // from where they were.
  function step(change) {
    const snap = snapshot();
    history.push(structuredClone(s));
    const wasWon = s.won;
    change();
    if (s.won && !wasWon) recordWin();
    render();
    animate(snap);
  }

  function lift(col, index) {
    const column = s.columns[col];
    if (!column?.length) return null;
    return canLift(s, col, index) ? index : runStart(column);
  }

  // A tap on a card: move it (or the run at the end of its column) to the
  // best place, or on to the next place if it was just moved there by a tap.
  function tap(col, index) {
    if (s.won) return;
    const idx = lift(col, index);
    if (idx === null) return;
    const card = s.columns[col][idx];
    if (cycle && cycle.id === card.id && cycle.depth === history.length && cycle.order.length > 1) {
      const snap = snapshot();
      s = history.pop();
      cycle.k = (cycle.k + 1) % cycle.order.length;
      history.push(structuredClone(s));
      move(s, cycle.from, cycle.index, cycle.order[cycle.k]);
      if (s.won) recordWin();
      cycle.depth = history.length;
      render();
      animate(snap);
      return;
    }
    const order = targets(s, col, idx);
    if (!order.length) {
      shake(ui.table.querySelectorAll(`[data-col="${col}"][data-index]`), (el) => Number(el.dataset.index) >= idx);
      cycle = null;
      return;
    }
    step(() => move(s, col, idx, order[0]));
    cycle = { id: card.id, from: col, index: idx, order, k: 0, depth: history.length };
  }

  function onTableClick(e) {
    if (drag.clickSuppressed()) return;
    const el = e.target.closest("[data-col]");
    if (!el || !el.dataset.index) return;
    tap(Number(el.dataset.col), Number(el.dataset.index));
  }

  function onDeal() {
    if (s.won || !s.stock.length) return;
    if (!canDeal(s)) {
      shake([ui.stock]);
      for (const el of ui.table.querySelectorAll(".tb-slot")) flash(el);
      return;
    }
    cycle = null;
    step(() => deal(s));
  }

  function onUndo() {
    if (!history.length) return;
    const snap = snapshot();
    s = history.pop();
    cycle = null;
    render();
    animate(snap);
  }

  function recordWin() {
    const v = variant(s);
    settings.wins[v]++;
    if (settings.best[v] === null || s.moves < settings.best[v]) settings.best[v] = s.moves;
    persist();
  }

  // ---- dragging ----

  // The column the dragged cards' middle is over, if they may go there.
  const drag = cardDrag({
    layer: ui.layer, prefix: "tb", axis: "x", reach: 1,
    start(e) {
      if (s.won) return null;
      const el = e.target.closest("[data-col][data-index]");
      if (!el) return null;
      const col = Number(el.dataset.col);
      const index = Number(el.dataset.index);
      return canLift(s, col, index) ? { col, index } : null;
    },
    cards: ({ col, index }) => [...ui.table.querySelectorAll(`[data-col="${col}"][data-index]`)]
      .filter((el) => Number(el.dataset.index) >= index),
    piles: () => [...ui.table.children],
    size: () => [metrics?.w ?? 0, (metrics?.w ?? 0) * ASPECT],
    target(from, el) {
      const to = [...ui.table.children].indexOf(el);
      return canMove(s, from.col, from.index, to) ? to : null;
    },
    onBegin: () => { cycle = null; },
    onDrop(from, to) {
      if (to !== null) {
        step(() => move(s, from.col, from.index, to));
      } else {
        const snap = snapshot();
        render();
        animate(snap);
      }
    },
    onCancel: render,
  });

  // ---- animation ----

  // Where every card is drawn now (a card being dragged where it is held),
  // with the elements themselves, and which cards are in the stock.
  function snapshot() {
    const rects = new Map();
    const els = new Map();
    for (const root of [ui.table, drag.group]) {
      if (!root) continue;
      for (const el of root.querySelectorAll("[data-id]")) {
        rects.set(el.dataset.id, el.getBoundingClientRect());
        els.set(el.dataset.id, el);
      }
    }
    return {
      rects, els, stock: new Set(s.stock.map((c) => String(c.id))),
      stockRect: ui.stock.getBoundingClientRect(), doneRect: doneSlot(),
    };
  }

  // Where the next run taken off goes (or the last one came from).
  function doneSlot() {
    const r = ui.done.getBoundingClientRect();
    const w = metrics?.w ?? r.width;
    const k = Math.max(0, Math.min(RUNS - 1, s.done.length - 1));
    return new DOMRect(r.left + k * w * runFan, r.top, w, w * ASPECT);
  }

  // Slide each card from where `snap` saw it to where it is now: cards new to
  // the table from the stock or the runs taken off, and cards that left the
  // table into them.
  function animate(snap) {
    if (reducedMotion()) return;
    const now = new Set();
    const stockNow = new Set(s.stock.map((c) => String(c.id)));
    for (const el of ui.table.querySelectorAll("[data-id]")) {
      const id = el.dataset.id;
      now.add(id);
      const fromStock = snap.stock.has(id);
      const from = snap.rects.get(id) ?? (fromStock ? snap.stockRect : snap.doneRect);
      const delay = fromStock && !snap.rects.has(id) ? Number(el.dataset.col) * DEAL_STAGGER_MS : 0;
      slide(el, from, { duration: MOVE_MS, delay, z: "5" });
    }
    // Cards that left the table: back to the stock (an undone deal) or off as a run.
    let k = 0;
    for (const [id, from] of snap.rects) {
      if (now.has(id)) continue;
      const to = stockNow.has(id) ? ui.stock.getBoundingClientRect() : doneSlot();
      const ghost = snap.els.get(id).cloneNode(true);
      ghost.classList.remove("tb-lifted");
      ghost.style.cssText = `position: fixed; left: ${from.left}px; top: ${from.top}px; width: ${from.width}px; height: ${from.height}px;`;
      ui.layer.append(ghost);
      const delay = stockNow.has(id) ? 0 : MOVE_MS * 0.6 + k++ * 12;
      const a = ghost.animate([
        { transform: "none" },
        { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)` },
      ], { duration: MOVE_MS * 1.3, delay, easing: "cubic-bezier(.4,0,.6,1)", fill: "both" });
      a.onfinish = () => ghost.remove();
    }
  }

  function flash(el) {
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  // ---- rendering ----

  // The steps between cards in a column of `down` face-down and `up` face-up
  // cards: full strips when they fit in the column height, squeezed (the
  // face-down cards first) when they do not.
  function steps(down, up, cardH, colH) {
    let d = cardH * BACK_STRIP;
    let u = cardH * INDEX_STRIP;
    const room = colH - cardH;
    const gaps = up - 1;
    if (down * d + gaps * u > room) {
      if (down) d = Math.max(cardH * 0.06, (room - gaps * u) / down);
      if (down * d + gaps * u > room && gaps > 0) u = Math.max(cardH * 0.12, (room - down * d) / gaps);
    }
    return { d, u };
  }

  const face = (card) => drawFace(card, settings);

  // The column height: room for the longest column at full step (and at
  // least a few cards more than the deal), up to the height there is.
  function columnHeight() {
    const cardH = metrics.w * ASPECT;
    const full = (col) => {
      const down = col.filter((c) => !c.up).length;
      return cardH * (1 + down * BACK_STRIP + Math.max(0, col.length - down - 1) * INDEX_STRIP);
    };
    const least = cardH * (1 + 5 * BACK_STRIP + 4 * INDEX_STRIP);
    return Math.floor(Math.min(metrics.maxColH, Math.max(least, ...s.columns.map(full))));
  }

  function columnNode(i, colH) {
    const m = metrics;
    const col = s.columns[i];
    const cardH = m.w * ASPECT;
    const node = h("div", { class: "tb-col", "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "tb-slot" }));
      return node;
    }
    const down = col.filter((c) => !c.up).length;
    const { d, u } = steps(down, col.length - down, cardH, colH);
    const start = runStart(col);
    let y = 0;
    col.forEach((card, j) => {
      const attrs = { class: "tb-card", style: `top: ${y}px`, "data-id": card.id, "data-col": i, "data-index": j };
      if (card.up && j >= start) {
        node.append(h("button", { type: "button", ...attrs, class: "tb-card lift", "aria-label": `Move the ${cardName(card)}` },
          face(card)));
      } else {
        node.append(h("div", attrs, face(card.up ? card : null)));
      }
      y += card.up ? u : d;
    });
    return node;
  }

  function columnLabel(i) {
    const col = s.columns[i];
    if (!col.length) return `Column ${i + 1}: empty`;
    const down = col.filter((c) => !c.up).length;
    const up = col.filter((c) => c.up).map(cardName).join(", ");
    return `Column ${i + 1}: ${down ? `${down} face down, ` : ""}${up}`;
  }

  function renderBar() {
    const w = metrics.w;
    const n = deals(s);
    ui.stock.replaceChildren(...Array.from({ length: n }, (_, k) =>
      h("div", { class: "tb-pile-card", style: `left: ${k * w * FAN}px` }, face(null))));
    if (!n) ui.stock.append(h("div", { class: "tb-slot" }));
    ui.stock.disabled = !n || s.won;
    ui.stock.setAttribute("aria-label", n ? `Deal (${n} left)` : "Stock empty");
    ui.done.replaceChildren(...s.done.map((run, k) =>
      h("div", { class: "tb-pile-card", style: `left: ${k * w * runFan}px` }, face(runCard(run)))));
    if (!s.done.length) ui.done.append(h("div", { class: "tb-slot" }));
    ui.undo.disabled = !history.length;
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const m = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--tb-w", `${m.w}px`);
    t.setProperty("--tb-gap", `${m.gap}px`);
    const colH = columnHeight();
    t.setProperty("--tb-col-h", `${colH}px`);
    ui.layer.style.setProperty("--tb-w", `${m.w}px`);
    const nodes = Array.from({ length: COLUMNS }, (_, i) => columnNode(i, colH));
    if (s.won) {
      nodes.push(h("div", { class: "tb-win" },
        h("b", {}, "You win!"),
        h("button", { class: "btn primary", onclick: () => start() }, "New game")));
    }
    ui.table.replaceChildren(...nodes);
    renderBar();
  }

  function render() {
    renderBoard();
    ui.runs.value.replaceChildren(String(s.done.length), h("small", {}, ` / ${RUNS}`));
    ui.moves.value.textContent = String(s.moves);
    ui.wins.value.textContent = String(settings.wins[variant(s)]);
    const best = settings.best[variant(s)];
    ui.best.value.textContent = best === null ? "—" : String(best);
    ui.best.node.title = bestTitle;
    ui.status.replaceChildren(...(s.won
      ? [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))]
      : statusNodes(s)));
  }

  // ---- layout: the largest cards that fit the columns across ----

  function measure() {
    const { wide, w: availW, h: roomH } = frame.room(ui.tableWrap, { frameless: true });
    const availH = Math.floor(roomH);
    if (availW <= 0 || availH <= 0) return null;
    const gap = Math.round(Math.max(3, Math.min(10, availW / 90)));
    const byW = (availW - (COLUMNS - 1) * gap) / COLUMNS;
    // Room for the deepest column at full step, with the bar of the runs, Undo
    // and the stock under it.
    const [down, up] = deepest;
    const depth = ASPECT * (1 + down * BACK_STRIP + (up - 1) * INDEX_STRIP);
    const byH = (availH - 2 * gap) / (depth + ASPECT);
    const w = Math.floor(Math.max(MIN_CARD_W, Math.min(MAX_CARD_W, byW, byH)));
    const cardH = w * ASPECT;
    // Columns may grow into the rest of the height.
    const maxColH = Math.floor(Math.max(cardH * 3, availH - cardH - 3.5 * gap));
    return { w, gap, maxColH, wide };
  }

  function fitTable() {
    const m = measure();
    if (!m) return;
    if (metrics && m.w === metrics.w && m.maxColH === metrics.maxColH && m.gap === metrics.gap && m.wide === metrics.wide) return;
    metrics = m;
    if (s && !drag.active) renderBoard();
  }

  frame.onResize(fitTable);

  fitTable();
  start();

  return {
    get state() { return s; },
    tap,
    deal: onDeal,
    undo: onUndo,
    reset: start,
    // Start from the state `next` (for trying out positions).
    load(next) { start(); s = next; render(); },
    redraw: renderBoard,
  };
}
