// Klondike: the page. Builds the usual game page layout (the stock, the
// waste and the foundations over the seven columns, with the deal number and
// Undo under them, on the left; the gutter with the turn card, Setup and
// Rules on the right) around the rules in rules.js.
//
// Play is by tap or drag. Tapping the stock draws. Tapping a face-up card
// moves it and the cards below it to the best place (see targets() in
// rules.js); tapping it again at once moves it on to the next place instead.
// Dragging chooses the place. Every card always has an element, the stock's
// and the waste's stacked in their piles, so moves animate from where the
// cards were, and cards played home by themselves follow one after another.

import {
  COLUMNS, DECK_SIZE, DEFAULT_DRAW, DRAWS, autoplay, FOUNDATION_SUITS, SUIT_NAMES, canDraw, canLift, canMove, cardName,
  cardsAt, draw, firstUp, hasMoves, homeOf, move, newGame, randomDeal, targets,
} from "./rules.js";
import {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES, cardSvg, suitSvg,
} from "./cards.js";
import { h, readStored, writeStored } from "../../common/ui/dom.js";
import { choiceRow, namedChoices } from "../../common/ui/setup.js";
import { gamePage } from "../../common/ui/page.js";
import { cardDrag, cardRects, slideCards, shake } from "../../common/cards/table.js";

const ID = "klondike";
const TITLE = "Klondike";
const STORAGE_KEY = `abstract-games:${ID}`;
const MAX_CARD_W = 110;
const MIN_CARD_W = 28;
const MOVE_MS = 190;
const AUTO_STAGGER_MS = 70;
const DRAW_STAGGER_MS = 50;
const FAN = 0.48;              // the overlap of the waste's top cards, in card widths

function loadSettings() {
  const stored = readStored(STORAGE_KEY);
  const wins = {};
  const best = {};
  for (const n of DRAWS) {
    wins[n] = Number.isFinite(stored.wins?.[n]) ? stored.wins[n] : 0;
    best[n] = Number.isFinite(stored.best?.[n]) ? stored.best[n] : null;
  }
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors : DEFAULT_SUIT_COLORS,
    draw: DRAWS.includes(stored.draw) ? stored.draw : DEFAULT_DRAW,
    wins,
    best,
  };
}

const samePlace = (a, b) => a.pile === b.pile && a.i === b.i;

// ---- mount ----

export function mountKlondike(root = document.body) {
  const settings = loadSettings();
  const persist = () => writeStored(STORAGE_KEY, settings);

  let s = null;              // the rules state
  let history = [];          // states before each move or draw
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
      choiceRow("Draw", DRAWS.map((n) => ({ value: n, label: n === 1 ? "One" : "Three" })), settings.draw,
        (v) => { settings.draw = Number(v); persist(); start(); }).node,
      choiceRow("Cards", namedChoices(CARD_STYLES), settings.cards,
        (v) => { settings.cards = v; persist(); renderBoard(); }).node,
      choiceRow("Suit colors", SUIT_COLOR_CHOICES,
        settings.suitColors, (v) => { settings.suitColors = Number(v); persist(); renderBoard(); }).node,
    ],
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start(deal = randomDeal()) {
    s = newGame(deal, { draw: settings.draw });
    autoplay(s);
    history = [];
    cycle = null;
    drag.cancel();
    const snap = metrics ? snapshot() : null;
    render();
    if (snap) animate(snap, []);
  }

  // Apply `change` (which returns the cards autoplay moved) as one undoable
  // step, animating the cards from where they were.
  function step(change, drawn = []) {
    const snap = snapshot();
    history.push(structuredClone(s));
    const wasWon = s.won;
    const auto = change();
    if (s.won && !wasWon) recordWin();
    render();
    animate(snap, auto, drawn);
  }

  // A tap on a card: move it (and the cards below it) to the best place, or
  // on to the next place if it was just moved there by a tap.
  function tap(from) {
    if (s.won || !canLift(s, from)) return;
    const card = cardsAt(s, from)[0];
    if (cycle && cycle.id === card.id && cycle.depth === history.length && cycle.order.length > 1) {
      const snap = snapshot();
      s = history.pop();
      cycle.k = (cycle.k + 1) % cycle.order.length;
      history.push(structuredClone(s));
      const wasWon = s.won;
      const auto = move(s, cycle.from, cycle.order[cycle.k]);
      if (s.won && !wasWon) recordWin();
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
    step(() => move(s, from, order[0]));
    cycle = { id: card.id, from, order, k: 0, depth: history.length };
  }

  function onDraw() {
    if (!canDraw(s)) return;
    cycle = null;
    const n = s.stock.length ? Math.min(s.draw, s.stock.length) : 0;
    const drawn = s.stock.slice(-n || s.stock.length).reverse();
    step(() => draw(s), n ? drawn : []);
  }

  // The place a card element is at, or null for one that cannot be picked up.
  function placeOf(el) {
    const pile = el.closest("[data-pile]");
    if (!pile || !el.classList.contains("lift")) return null;
    const i = Number(pile.dataset.i);
    if (pile.dataset.pile === "col") return { pile: "col", i, index: Number(el.dataset.index) };
    if (pile.dataset.pile === "waste" || pile.dataset.pile === "home") return { pile: pile.dataset.pile, i };
    return null;
  }

  // The card elements at `from`.
  function cardEls(from) {
    const pile = ui.tableWrap.querySelector(`[data-pile="${from.pile}"][data-i="${from.i}"]`);
    if (!pile) return [];
    const els = [...pile.querySelectorAll("[data-id]")];
    if (from.pile === "col") return els.filter((el) => Number(el.dataset.index) >= from.index);
    return els.slice(-1);
  }

  function onClick(e) {
    if (drag.clickSuppressed()) return;
    if (e.target.closest('[data-pile="stock"]')) {
      onDraw();
      return;
    }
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
    settings.wins[s.draw]++;
    const best = settings.best[s.draw];
    if (best === null || s.moves < best) settings.best[s.draw] = s.moves;
    persist();
  }

  // ---- dragging ----

  // The pile nearest the dragged cards, made a legal place (a foundation
  // means the cards' own foundation).
  const drag = cardDrag({
    layer: ui.layer, prefix: "tb",
    start(e) {
      if (s.won) return null;
      const el = e.target.closest("[data-id]");
      const from = el && placeOf(el);
      return from && canLift(s, from) ? from : null;
    },
    cards: cardEls,
    piles: () => [...ui.tableWrap.querySelectorAll('[data-pile="col"], [data-pile="home"]')],
    size: () => [metrics?.w ?? 0, (metrics?.w ?? 0) * ASPECT],
    target(from, el) {
      const pile = el.dataset.pile;
      const to = pile === "home" ? { pile, i: homeOf(cardsAt(s, from)[0]) } : { pile, i: Number(el.dataset.i) };
      return canMove(s, from, to) ? to : null;
    },
    pileOf: (to) => ui.tableWrap.querySelector(`[data-pile="${to.pile}"][data-i="${to.i}"]`),
    onBegin: () => { cycle = null; },
    onDrop(from, to) {
      if (to && !samePlace(to, from)) {
        step(() => move(s, from, to));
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
  // in `drawn` (turned onto the waste) go one after another; those in `auto`
  // (played home by themselves) follow after the move.
  function animate(snap, auto, drawn = []) {
    const autoOrder = new Map(auto.map((c, k) => [String(c.id), k]));
    const drawOrder = new Map(drawn.map((c, k) => [String(c.id), k]));
    slideCards(ui.tableWrap, snap.rects, {
      duration: MOVE_MS,
      timing(id) {
        const k = autoOrder.get(id);
        const j = drawOrder.get(id);
        if (k !== undefined) return { delay: MOVE_MS * 0.7 + k * AUTO_STAGGER_MS, z: String(70 + k) };
        if (j !== undefined) return { delay: j * DRAW_STAGGER_MS, z: String(60 + j) };
        return {};
      },
    });
  }

  // ---- rendering ----

  const face = (card) => cardSvg(card, settings.cards, settings.suitColors);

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

  // The column height: room for the longest column at full step (and at
  // least the deal's longest column with a few cards on it), up to the
  // height there is.
  function columnHeight() {
    const cardH = metrics.w * ASPECT;
    const full = (col) => {
      const down = firstUp(col);
      return cardH * (1 + down * BACK_STRIP + Math.max(0, col.length - down - 1) * INDEX_STRIP);
    };
    const least = cardH * (1 + 6 * BACK_STRIP + 4 * INDEX_STRIP);
    return Math.floor(Math.min(metrics.maxColH, Math.max(least, ...s.columns.map(full))));
  }

  function cardNode(card, attrs, lift, label = `Move the ${cardName(card)}`) {
    return lift
      ? h("button", { type: "button", class: "tb-card lift", "data-id": card.id, "aria-label": label, ...attrs }, face(card))
      : h("div", { class: "tb-card", "data-id": card.id, ...attrs }, face(card.up === false ? null : card));
  }

  function columnNode(i, colH) {
    const col = s.columns[i];
    const cardH = metrics.w * ASPECT;
    const node = h("div", { class: "tb-col", "data-pile": "col", "data-i": i, "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "tb-slot" }));
      return node;
    }
    const down = firstUp(col);
    const { d, u } = steps(down, col.length - down, cardH, colH);
    let y = 0;
    col.forEach((card, j) => {
      node.append(cardNode(card, { style: `top: ${y}px`, "data-index": j }, card.up));
      y += card.up ? u : d;
    });
    return node;
  }

  function columnLabel(i) {
    const col = s.columns[i];
    if (!col.length) return `Column ${i + 1}: empty`;
    const down = firstUp(col);
    const up = col.slice(down).map(cardName).join(", ");
    return `Column ${i + 1}: ${down ? `${down} face down, ` : ""}${up}`;
  }

  function renderTop() {
    const w = metrics.w;
    const stockLabel = s.stock.length ? `Draw (${s.stock.length} left)` : s.waste.length ? "Turn the waste over" : "Stock empty";
    const stock = h("button", {
      type: "button", class: "tb-pile tb-stock", "data-pile": "stock", "data-i": 0,
      "aria-label": stockLabel, disabled: !canDraw(s) ? "" : null,
    }, h("div", { class: "tb-slot" }, s.stock.length || !s.waste.length ? null : h("span", { class: "tb-redeal", "aria-hidden": "true" }, "↻")),
    ...s.stock.map((card) => cardNode(card, {}, false)));
    const fanned = Math.min(s.draw, s.waste.length);
    const firstFanned = s.waste.length - fanned;
    const waste = h("div", {
      class: "tb-pile", "data-pile": "waste", "data-i": 0,
      "aria-label": s.waste.length ? `Waste: ${cardName(s.waste[s.waste.length - 1])}` : "Waste: empty",
    }, ...s.waste.map((card, j) => cardNode(card,
      { style: `left: ${Math.max(0, j - firstFanned) * w * FAN}px`, "data-flat": j < firstFanned ? "" : null }, j === s.waste.length - 1 && !s.won)));
    const homes = s.homes.map((pile, i) => h("div", {
      class: "tb-pile", "data-pile": "home", "data-i": i,
      "aria-label": `${SUIT_NAMES[FOUNDATION_SUITS[i]]} foundation: ${pile.length ? cardName(pile[pile.length - 1]) : "empty"}`,
    }, h("div", { class: "tb-slot tb-home" }, suitSvg(FOUNDATION_SUITS[i])),
    ...pile.map((card, j) => cardNode(card, {}, j === pile.length - 1 && !s.won))));
    ui.top.replaceChildren(stock, waste, h("div"), ...homes);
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
    ui.undo.disabled = !history.length || s.won;
  }

  function render() {
    renderBoard();
    const home = s.homes.reduce((t, p) => t + p.length, 0);
    ui.home.value.replaceChildren(String(home), h("small", {}, ` / ${DECK_SIZE}`));
    ui.moves.value.textContent = String(s.moves);
    ui.wins.value.textContent = String(settings.wins[s.draw]);
    const best = settings.best[s.draw];
    ui.best.value.textContent = best === null ? "—" : String(best);
    ui.best.node.title = `Fewest moves in a win, drawing ${s.draw === 1 ? "one card" : "three cards"}`;
    let status = [];
    if (s.won) status = [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))];
    else if (!hasMoves(s)) status = [h("div", { class: "verdict" }, "No moves left that help. Undo, or start a new game.")];
    ui.status.replaceChildren(...status);
  }

  // ---- layout: the largest cards that fit seven across ----

  function measure() {
    const { wide, w: availW, h: roomH } = frame.room(ui.tableWrap, { frameless: true });
    const barH = ui.bar.getBoundingClientRect().height || 40;
    const gap = Math.round(Math.max(3, Math.min(12, availW / 70)));
    const availH = Math.floor(roomH - barH - 4 * gap);
    if (availW <= 0 || availH <= 0) return null;
    const byW = (availW - (COLUMNS - 1) * gap) / COLUMNS;
    // Room for the top row and a column of six face-down cards under eight
    // face-up ones at full step.
    const depth = ASPECT * (2 + 6 * BACK_STRIP + 7 * INDEX_STRIP);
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
    move: (from, to) => step(() => move(s, from, to)),
    draw: onDraw,
    undo: onUndo,
    reset: start,
  };
}
