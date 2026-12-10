// Spider: the page. Builds the usual game page layout (the ten columns with
// the runs taken off, Undo and the stock under them on the left; the gutter
// with the turn card, Setup and Rules on the right) around the rules in
// rules.js.
//
// Play is by tap or drag. Tapping a card moves it and the cards below it to
// the best place (see targets() in rules.js); tapping it again at once moves
// it on to the next place instead. Dragging chooses the place. Tapping a card
// that cannot be lifted moves the run at the end of its column. Moves
// animate from where the cards were, so a tap shows where they went.

import {
  COLUMNS, DEFAULT_SUITS, RUNS, SUIT_COUNTS, canDeal, canLift, canMove, cardName, deal, deals, move, newGame,
  runStart, targets,
} from "./rules.js";
import {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES, cardSvg,
} from "./cards.js";
import { h, readStored, writeStored } from "../../common/ui/dom.js";
import { choiceRow, namedChoices } from "../../common/ui/setup.js";
import { gamePage, reducedMotion } from "../../common/ui/page.js";
import { cardDrag, slide, shake } from "../../common/cards/table.js";

const ID = "spider";
const TITLE = "Spider";
const STORAGE_KEY = `abstract-games:${ID}`;
const MAX_CARD_W = 96;
const MIN_CARD_W = 24;
const MOVE_MS = 190;
const DEAL_STAGGER_MS = 35;
const FAN = 0.28;              // the overlap of the stock's and the runs' cards, in card widths

function loadSettings() {
  const stored = readStored(STORAGE_KEY);
  const wins = {};
  const best = {};
  for (const n of SUIT_COUNTS) {
    wins[n] = Number.isFinite(stored.wins?.[n]) ? stored.wins[n] : 0;
    best[n] = Number.isFinite(stored.best?.[n]) ? stored.best[n] : null;
  }
  return {
    // Earlier versions had four-color styles of their own.
    cards: stored.cards in CARD_STYLES ? stored.cards : stored.cards === "nightFour" ? "night" : DEFAULT_CARD_STYLE,
    suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors
      : stored.cards === "four" || stored.cards === "nightFour" ? 4 : DEFAULT_SUIT_COLORS,
    suits: SUIT_COUNTS.includes(stored.suits) ? stored.suits : DEFAULT_SUITS,
    wins,
    best,
  };
}


// ---- mount ----

export function mountSpider(root = document.body) {
  const settings = loadSettings();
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

  // Four suit colors only differ from two in a four-suit deal, so the row is
  // off for the others.
  const suitColorsRow = choiceRow("Suit colors", SUIT_COLOR_CHOICES,
    settings.suitColors, (v) => { settings.suitColors = Number(v); persist(); renderBoard(); });
  const syncSuitColors = () => suitColorsRow.control.disable(() => settings.suits !== 4);
  syncSuitColors();
  const frame = gamePage({
    id: ID, title: TITLE, root, board: ui.tableWrap, turnCard: ui.turnCard, after: [ui.layer],
    setupRows: [
      choiceRow("Suits dealt", SUIT_COUNTS.map((n) => ({ value: n, label: String(n) })), settings.suits,
        (v) => { settings.suits = Number(v); persist(); syncSuitColors(); start(); }).node,
      choiceRow("Cards", namedChoices(CARD_STYLES), settings.cards,
        (v) => { settings.cards = v; persist(); renderBoard(); }).node,
      suitColorsRow.node,
    ],
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start() {
    s = newGame(Math.random, { suits: settings.suits });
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
    settings.wins[s.suits]++;
    const best = settings.best[s.suits];
    if (best === null || s.moves < best) settings.best[s.suits] = s.moves;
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
    return new DOMRect(r.left + k * w * FAN, r.top, w, w * ASPECT);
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

  const face = (card) => cardSvg(card, settings.cards, settings.suitColors);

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
    ui.done.replaceChildren(...s.done.map((suit, k) =>
      h("div", { class: "tb-pile-card", style: `left: ${k * w * FAN}px` }, face({ suit, rank: 13 }))));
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
    ui.wins.value.textContent = String(settings.wins[s.suits]);
    const best = settings.best[s.suits];
    ui.best.value.textContent = best === null ? "—" : String(best);
    ui.best.node.title = "Fewest moves in a win with this many suits";
    ui.status.replaceChildren(...(s.won
      ? [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))]
      : []));
  }

  // ---- layout: the largest cards that fit ten across ----

  function measure() {
    const { wide, w: availW, h: roomH } = frame.room(ui.tableWrap, { frameless: true });
    const availH = Math.floor(roomH);
    if (availW <= 0 || availH <= 0) return null;
    const gap = Math.round(Math.max(3, Math.min(10, availW / 90)));
    const byW = (availW - (COLUMNS - 1) * gap) / COLUMNS;
    // Room for a column of five face-down cards and nine face-up ones at full
    // step, with the bar of the runs, Undo and the stock under it.
    const depth = ASPECT * (1 + 5 * BACK_STRIP + 8 * INDEX_STRIP);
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
  };
}
