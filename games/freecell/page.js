// FreeCell: the page. Builds the usual game page layout (the free cells and
// foundations over the eight columns, with the deal number and Undo under
// them, on the left; the gutter with the turn card, Setup and Rules on the
// right) around the rules in rules.js.
//
// Play is by tap or drag. Tapping a card moves it and the cards below it to
// the best place (see targets() in rules.js); tapping it again at once moves
// it on to the next place instead. Dragging chooses the place. Tapping a card
// above the sequence at the end of its column moves the longest part of that
// sequence that can go somewhere. Moves animate from where the cards were,
// so a tap shows where they went, and cards played home by themselves
// follow one after another.

import {
  COLUMNS, DECK_SIZE, FOUNDATION_SUITS, SUIT_NAMES, canLift, canMove, cardName, cardsAt, hasMoves, homeOf,
  move, newGame, randomDeal, runStart, targets,
} from "./rules.js";
import {
  ASPECT, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES, cardSvg, suitSvg,
} from "./cards.js";
import { h, readStored, writeStored } from "../../common/ui/dom.js";
import { choiceRow, namedChoices } from "../../common/ui/setup.js";
import { gamePage } from "../../common/ui/page.js";
import { cardDrag, cardRects, slideCards, shake } from "../../common/cards/table.js";

const ID = "freecell";
const TITLE = "FreeCell";
const STORAGE_KEY = `abstract-games:${ID}`;
const MAX_CARD_W = 110;
const MIN_CARD_W = 28;
const MOVE_MS = 190;
const AUTO_STAGGER_MS = 70;

function loadSettings() {
  const stored = readStored(STORAGE_KEY);
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors : DEFAULT_SUIT_COLORS,
    wins: Number.isFinite(stored.wins) ? stored.wins : 0,
    best: Number.isFinite(stored.best) ? stored.best : null,
  };
}

const samePlace = (a, b) => a.pile === b.pile && a.i === b.i;

// ---- mount ----

export function mountFreeCell(root = document.body) {
  const settings = loadSettings();
  const persist = () => writeStored(STORAGE_KEY, settings);

  let s = null;              // the rules state
  let history = [];          // states before each move
  let cycle = null;          // the last tap's move: { id, from, order, k, depth }
  let metrics = null;        // { w, gap, maxColH, wide } from the last fit

  // ---- DOM ----
  const ui = {};
  ui.top = h("div", { class: "tb-top" });
  ui.table = h("div", { class: "tb-table" });
  ui.dealNo = h("span", { class: "tb-deal" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.bar = h("div", { class: "tb-bar" }, ui.dealNo, ui.undo);
  ui.tableWrap = h("div", { class: "board-wrap tb-wrap", onclick: onClick, onpointerdown: (e) => drag.pointerDown(e) },
    ui.top, ui.table, ui.bar);
  ui.layer = h("div", { class: "tb-layer", "aria-hidden": "true" });

  const stat = (label) => {
    const value = h("span", { class: "tb-stat-value" });
    return { node: h("div", { class: "tb-stat" }, h("span", { class: "tb-stat-label" }, label), value), value };
  };
  ui.home = stat("Home");
  ui.moves = stat("Moves");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.best.node.title = "Fewest moves in a win";
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "tb-stats" }, ui.home.node, ui.moves.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" },
      h("button", { class: "btn", onclick: () => start() }, "New game"),
      h("button", { class: "btn", onclick: () => start(s.deal) }, "Restart")));

  const frame = gamePage({
    id: ID, title: TITLE, root, board: ui.tableWrap, turnCard: ui.turnCard, after: [ui.layer],
    setupRows: [
      choiceRow("Cards", namedChoices(CARD_STYLES), settings.cards,
        (v) => { settings.cards = v; persist(); renderBoard(); }).node,
      choiceRow("Suit colors", SUIT_COLOR_CHOICES,
        settings.suitColors, (v) => { settings.suitColors = Number(v); persist(); renderBoard(); }).node,
    ],
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start(deal = randomDeal()) {
    s = newGame(deal);
    history = [];
    cycle = null;
    drag.cancel();
    const snap = metrics ? snapshot() : null;
    render();
    if (snap) animate(snap, []);
  }

  // Move the cards at `from` to `to` as one undoable step, animating the
  // cards from where they were.
  function step(from, to) {
    const snap = snapshot();
    history.push(structuredClone(s));
    const wasWon = s.won;
    const auto = move(s, from, to);
    if (s.won && !wasWon) recordWin();
    render();
    animate(snap, auto);
  }

  // The place to take cards from when the card at `index` of column `i` is
  // tapped: that card if it can be lifted and goes somewhere, otherwise the
  // longest part of the sequence at the end of the column that goes
  // somewhere (or that sequence, if no part does).
  function tapFrom(i, index) {
    const col = s.columns[i];
    const from = { pile: "col", i, index };
    if (canLift(s, from)) return from;
    for (let k = runStart(col); k < col.length; k++) {
      const f = { pile: "col", i, index: k };
      if (targets(s, f).length) return f;
    }
    return { pile: "col", i, index: runStart(col) };
  }

  // A tap on a card: move it (and the cards below it) to the best place, or
  // on to the next place if it was just moved there by a tap.
  function tap(from) {
    if (s.won) return;
    if (from.pile === "col") from = tapFrom(from.i, from.index);
    const card = cardsAt(s, from)[0];
    if (!card) return;
    if (cycle && cycle.id === card.id && cycle.depth === history.length && cycle.order.length > 1) {
      const snap = snapshot();
      s = history.pop();
      cycle.k = (cycle.k + 1) % cycle.order.length;
      history.push(structuredClone(s));
      const auto = move(s, cycle.from, cycle.order[cycle.k]);
      if (s.won) recordWin();
      cycle.depth = history.length;
      render();
      animate(snap, auto);
      return;
    }
    const order = targets(s, from);
    if (!order.length) {
      shake(cardEls(from));
      cycle = null;
      return;
    }
    step(from, order[0]);
    cycle = { id: card.id, from, order, k: 0, depth: history.length };
  }

  // The place a card element is at, or null for a card on a foundation.
  function placeOf(el) {
    const pile = el.closest("[data-pile]");
    if (!pile || pile.dataset.pile === "home") return null;
    const i = Number(pile.dataset.i);
    return pile.dataset.pile === "col" ? { pile: "col", i, index: Number(el.dataset.index) } : { pile: "cell", i };
  }

  // The card elements at `from`.
  function cardEls(from) {
    const pile = ui.tableWrap.querySelector(`[data-pile="${from.pile}"][data-i="${from.i}"]`);
    if (!pile) return [];
    return [...pile.querySelectorAll("[data-id]")].filter((el) => from.pile !== "col" || Number(el.dataset.index) >= from.index);
  }

  function onClick(e) {
    if (drag.clickSuppressed()) return;
    const el = e.target.closest("[data-id]");
    if (!el) return;
    const from = placeOf(el);
    if (from) tap(from);
  }

  function onUndo() {
    if (!history.length) return;
    const snap = snapshot();
    s = history.pop();
    cycle = null;
    render();
    animate(snap, []);
  }

  function recordWin() {
    settings.wins++;
    if (settings.best === null || s.moves < settings.best) settings.best = s.moves;
    persist();
  }

  // ---- dragging ----

  // The pile nearest the dragged cards, made a legal place (a foundation means
  // the cards' own foundation, a full free cell an empty one).
  const drag = cardDrag({
    layer: ui.layer, prefix: "tb",
    start(e) {
      if (s.won) return null;
      const el = e.target.closest("[data-id]");
      const from = el && placeOf(el);
      return from && canLift(s, from) ? from : null;
    },
    cards: cardEls,
    piles: () => [...ui.tableWrap.querySelectorAll("[data-pile]")],
    size: () => [metrics?.w ?? 0, (metrics?.w ?? 0) * ASPECT],
    target(from, el) {
      const pile = el.dataset.pile;
      const i = Number(el.dataset.i);
      const card = cardsAt(s, from)[0];
      let to = { pile, i };
      if (pile === "home") to = { pile, i: homeOf(card) };
      if (pile === "cell" && s.cells[i]) {
        const free = s.cells.findIndex((c) => !c);
        if (free >= 0) to = { pile, i: free };
      }
      return canMove(s, from, to) ? to : null;
    },
    pileOf: (to) => ui.tableWrap.querySelector(`[data-pile="${to.pile}"][data-i="${to.i}"]`),
    onBegin: () => { cycle = null; },
    onDrop(from, to) {
      if (to && !samePlace(to, from)) {
        step(from, to);
      } else {
        const snap = snapshot();
        render();
        animate(snap, []);
      }
    },
    onCancel: render,
  });

  // ---- animation ----

  // Where every card is drawn now (a card being dragged where it is held).
  const snapshot = () => ({ rects: cardRects(ui.tableWrap, drag.group) });

  // Slide each card from where `snap` saw it to where it is now. The cards
  // in `auto` (played home by themselves) go one after another, after the
  // move.
  function animate(snap, auto) {
    const order = new Map(auto.map((c, k) => [String(c.id), k]));
    slideCards(ui.tableWrap, snap.rects, {
      duration: MOVE_MS,
      timing(id) {
        const k = order.get(id);
        return k === undefined ? {} : { delay: MOVE_MS * 0.7 + k * AUTO_STAGGER_MS, z: String(70 + k) };
      },
    });
  }

  // ---- rendering ----

  const face = (card) => cardSvg(card, settings.cards, settings.suitColors);

  // The step between cards in a column of `n` cards: a full strip when they
  // fit in the column height, squeezed when they do not.
  function stepFor(n, cardH, colH) {
    const u = cardH * INDEX_STRIP;
    if (n < 2 || (n - 1) * u <= colH - cardH) return u;
    return Math.max(cardH * 0.12, (colH - cardH) / (n - 1));
  }

  // The column height: room for the longest column at full step (and at
  // least a few cards more than the deal), up to the height there is.
  function columnHeight() {
    const cardH = metrics.w * ASPECT;
    const full = (n) => cardH * (1 + Math.max(0, n - 1) * INDEX_STRIP);
    return Math.floor(Math.min(metrics.maxColH, Math.max(full(10), ...s.columns.map((c) => full(c.length)))));
  }

  function cardNode(card, attrs, lift) {
    return lift
      ? h("button", { type: "button", class: "tb-card lift", "data-id": card.id, "aria-label": `Move the ${cardName(card)}`, ...attrs },
        face(card))
      : h("div", { class: "tb-card", "data-id": card.id, ...attrs }, face(card));
  }

  function columnNode(i, colH) {
    const col = s.columns[i];
    const cardH = metrics.w * ASPECT;
    const node = h("div", { class: "tb-col", "data-pile": "col", "data-i": i, "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "tb-slot" }));
      return node;
    }
    const u = stepFor(col.length, cardH, colH);
    const start = runStart(col);
    col.forEach((card, j) => node.append(cardNode(card, { style: `top: ${j * u}px`, "data-index": j }, j >= start)));
    return node;
  }

  function columnLabel(i) {
    const col = s.columns[i];
    return col.length ? `Column ${i + 1}: ${col.map(cardName).join(", ")}` : `Column ${i + 1}: empty`;
  }

  function renderTop() {
    const cells = s.cells.map((card, i) => h("div", {
      class: "tb-pile", "data-pile": "cell", "data-i": i,
      "aria-label": card ? `Free cell ${i + 1}: ${cardName(card)}` : `Free cell ${i + 1}: empty`,
    }, h("div", { class: "tb-slot" }), card ? cardNode(card, {}, true) : null));
    const homes = s.homes.map((pile, i) => h("div", {
      class: "tb-pile", "data-pile": "home", "data-i": i,
      "aria-label": `${SUIT_NAMES[FOUNDATION_SUITS[i]]} foundation: ${pile.length ? cardName(pile[pile.length - 1]) : "empty"}`,
    }, h("div", { class: "tb-slot tb-home" }, suitSvg(FOUNDATION_SUITS[i])), ...pile.map((card) => cardNode(card, {}, false))));
    ui.top.replaceChildren(...cells, ...homes);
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
    renderTop();
    const nodes = Array.from({ length: COLUMNS }, (_, i) => columnNode(i, colH));
    if (s.won) {
      nodes.push(h("div", { class: "tb-win" },
        h("b", {}, "You win!"),
        h("button", { class: "btn primary", onclick: () => start() }, "New game")));
    }
    ui.table.replaceChildren(...nodes);
    ui.dealNo.textContent = `Deal ${s.deal}`;
    ui.undo.disabled = !history.length;
  }

  function render() {
    renderBoard();
    const home = s.homes.reduce((t, p) => t + p.length, 0);
    ui.home.value.replaceChildren(String(home), h("small", {}, ` / ${DECK_SIZE}`));
    ui.moves.value.textContent = String(s.moves);
    ui.wins.value.textContent = String(settings.wins);
    ui.best.value.textContent = settings.best === null ? "—" : String(settings.best);
    let status = [];
    if (s.won) status = [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))];
    else if (!hasMoves(s)) status = [h("div", { class: "verdict" }, "No moves left. Undo, or start a new game.")];
    ui.status.replaceChildren(...status);
  }

  // ---- layout: the largest cards that fit eight across ----

  function measure() {
    const { wide, w: availW, h: roomH } = frame.room(ui.tableWrap, { frameless: true });
    const barH = ui.bar.getBoundingClientRect().height || 40;
    const gap = Math.round(Math.max(3, Math.min(12, availW / 70)));
    const availH = Math.floor(roomH - barH - 4 * gap);
    if (availW <= 0 || availH <= 0) return null;
    const byW = (availW - (COLUMNS - 1) * gap) / COLUMNS;
    // Room for the top row and a column of eleven cards at full step.
    const depth = ASPECT * (2 + 10 * INDEX_STRIP);
    const byH = availH / depth;
    const w = Math.floor(Math.max(MIN_CARD_W, Math.min(MAX_CARD_W, byW, byH)));
    const cardH = w * ASPECT;
    // Columns may grow into the rest of the height.
    const maxColH = Math.floor(Math.max(cardH * 3, availH - cardH));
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

  start();
  fitTable();

  return {
    get state() { return s; },
    tap,
    move: step,
    undo: onUndo,
    reset: start,
  };
}
