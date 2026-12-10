// Waste-pile solitaires (Golf, TriPeaks): the page. Builds the usual game page
// layout (the layout of cards over a bar of the stock, the waste, the deal
// number and Undo on the left; the gutter with the turn card, Setup and Rules
// on the right) around the rules in waste.js and a game's spec.
//
// Tap an uncovered card to play it onto the waste, or tap the stock to turn
// its next card. Undo takes back plays, but not past a card turned from the
// stock, so you cannot look ahead in the stock, nor past a win. Moves
// animate from where the cards were.
//
// A game's result counts once, when it first ends: a win, or a loss with the
// cards left in the layout, the game's score (fewer is better, and a win
// scores 0). Undoing a loss and then winning turns it into a win. Results are
// kept apart for each setting of the game's options.

import {
  canDraw, canPlay, cardName, cardsLeft, draw, isFree, isOver, isWon, last, newGame, play, randomDeal,
} from "./waste.js";
import { ASPECT, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, SUIT_COLORS, SUIT_COLOR_CHOICES, cardSvg } from "./faces.js";
import { h, readStored, writeStored } from "../ui/dom.js";
import { choiceRow, namedChoices } from "../ui/setup.js";
import { gamePage, reducedMotion } from "../ui/page.js";

const MAX_CARD_W = 110;
const MIN_CARD_W = 24;
const MOVE_MS = 200;
const STOCK_FAN = 0.035;       // the step between stock cards, in card widths
const STOCK_SHOWN = 8;         // the most stock cards drawn

function loadSettings(key, options) {
  const stored = readStored(key);
  const count = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  const stats = {};
  for (const [k, v] of Object.entries(stored.stats ?? {})) {
    stats[k] = { wins: count(v?.wins), played: count(v?.played), best: Number.isFinite(v?.best) ? v.best : null };
  }
  const chosen = {};
  for (const o of options) {
    const v = stored.options?.[o.key];
    chosen[o.key] = o.choices.some((c) => c.value === v) ? v : o.value;
  }
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors : DEFAULT_SUIT_COLORS,
    options: chosen,
    stats,
  };
}

// Mount the page of the game with registry id `id`, title `title` and rules
// `spec` (see waste.js). Each of `options` ({ key, label, choices: [{ value,
// label }], value }, `value` the default) is a Setup row whose choice sets
// spec[key].
export function mountWasteSolitaire({ id, title, spec: baseSpec, options = [] }, root = document.body) {
  const storageKey = `abstract-games:${id}`;
  const settings = loadSettings(storageKey, options);
  const specOf = () => ({ ...baseSpec, ...settings.options });
  let spec = specOf();
  // The results kept for the options as set now.
  const stats = () => {
    const key = options.map((o) => settings.options[o.key]).join(",") || "default";
    settings.stats[key] ??= { wins: 0, played: 0, best: null };
    return settings.stats[key];
  };
  const persist = () => writeStored(storageKey, settings);
  const cols = Math.max(...spec.slots.map((p) => p.x)) + 1;
  const rows = Math.max(...spec.slots.map((p) => p.y)) + 1;
  // Draw lower cards first, so the cards on them lie on top.
  const order = spec.slots.map((_, i) => i).sort((a, b) => spec.slots[a].y - spec.slots[b].y || spec.slots[a].x - spec.slots[b].x);

  let s = null;              // the rules state
  let history = [];          // states before each play since the last draw
  let result = null;         // "win" or "loss" once the game has counted
  let metrics = null;        // { w, gap, wide } from the last fit

  // ---- DOM ----
  const ui = {};
  ui.layout = h("div", { class: "ws-layout", onclick: onLayoutClick });
  ui.stock = h("button", { type: "button", class: "ws-pile ws-stock", onclick: onDraw });
  ui.waste = h("div", { class: "ws-pile ws-waste", "aria-live": "polite" });
  ui.note = h("span", { class: "ws-note" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.bar = h("div", { class: "ws-bar" }, ui.stock, ui.waste, ui.note, ui.undo);
  ui.tableWrap = h("div", { class: "board-wrap ws-wrap" }, ui.layout, ui.bar);

  const stat = (label) => {
    const value = h("span", { class: "ws-stat-value" });
    return { node: h("div", { class: "ws-stat" }, h("span", { class: "ws-stat-label" }, label), value), value };
  };
  ui.left = stat("Left");
  ui.left.node.title = "Cards left in the layout";
  ui.stockStat = stat("Stock");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.wins.node.title = "Deals won, of deals played to the end";
  ui.best.node.title = "Fewest cards left at the end of a deal (0 is a win)";
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "ws-stats" }, ui.left.node, ui.stockStat.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" },
      h("button", { class: "btn", onclick: () => start() }, "New game"),
      h("button", { class: "btn", onclick: () => start(s.deal) }, "Restart")));

  const frame = gamePage({
    id, title, root, board: ui.tableWrap, turnCard: ui.turnCard,
    setupRows: [
      ...options.map((o) => choiceRow(o.label, o.choices, settings.options[o.key], (v) => {
        settings.options[o.key] = o.choices.find((c) => String(c.value) === v)?.value ?? o.value;
        persist();
        spec = specOf();
        start();
      }).node),
      choiceRow("Cards", namedChoices(CARD_STYLES), settings.cards,
        (v) => { settings.cards = v; persist(); renderBoard(); }).node,
      choiceRow("Suit colors", SUIT_COLOR_CHOICES, settings.suitColors,
        (v) => { settings.suitColors = Number(v); persist(); renderBoard(); }).node,
    ],
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start(deal = randomDeal()) {
    s = newGame(spec, deal);
    history = [];
    result = null;
    render();
  }

  // Apply `change` to the game, animating the cards from where they were.
  function step(change) {
    const snap = snapshot();
    change();
    record();
    render();
    animate(snap);
  }

  // Count the game's result once it ends (see the top of this file).
  function record() {
    if (!isOver(spec, s)) return;
    const left = cardsLeft(s);
    const st = stats();
    if (result === null) st.played++;
    if (left === 0 && result !== "win") st.wins++;
    if (result !== "win") result = left === 0 ? "win" : "loss";
    if (st.best === null || left < st.best) st.best = left;
    persist();
  }

  function tap(i) {
    if (!s.layout[i] || isWon(s)) return;
    if (!canPlay(spec, s, i)) {
      shake(ui.layout.querySelector(`[data-slot="${i}"]`));
      return;
    }
    step(() => {
      history.push(structuredClone(s));
      play(spec, s, i);
    });
  }

  function onLayoutClick(e) {
    const el = e.target.closest("button[data-slot]");
    if (el) tap(Number(el.dataset.slot));
  }

  function onDraw() {
    if (!canDraw(spec, s)) return;
    step(() => {
      history = [];
      draw(spec, s);
    });
  }

  function onUndo() {
    if (!history.length || isWon(s)) return;
    const snap = snapshot();
    s = history.pop();
    render();
    animate(snap);
  }

  // ---- animation ----

  // Where every card is drawn now, and where the stock is.
  function snapshot() {
    const rects = new Map();
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) rects.set(el.dataset.id, el.getBoundingClientRect());
    return { rects, stock: ui.stock.getBoundingClientRect() };
  }

  // Slide each card from where `snap` saw it (or from the stock) to where it
  // is now.
  function animate(snap) {
    if (reducedMotion()) return;
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) {
      const to = el.getBoundingClientRect();
      const from = snap.rects.get(el.dataset.id) ?? snap.stock;
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      el.style.zIndex = "5";
      const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: MOVE_MS, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" });
      a.onfinish = () => { el.style.zIndex = ""; };
    }
  }

  function shake(el) {
    if (!el || reducedMotion()) return;
    el.animate([
      { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
      { transform: "translateX(-3px)" }, { transform: "translateX(0)" },
    ], { duration: 260 });
  }

  // ---- rendering ----

  const face = (card) => cardSvg(card, settings.cards, settings.suitColors, "ws-face");

  function renderLayout() {
    const { w, gap } = metrics;
    const cardH = w * ASPECT;
    const nodes = [];
    for (const i of order) {
      const card = s.layout[i];
      if (!card) continue;
      const p = spec.slots[i];
      const style = `left: ${p.x * (w + gap)}px; top: ${p.y * cardH}px`;
      const attrs = { class: "ws-card", style, "data-id": card.id, "data-slot": i };
      if (!s.up[i]) {
        nodes.push(h("div", { ...attrs, "aria-label": "Face down" }, face(null)));
      } else if (isFree(spec, s, i)) {
        nodes.push(h("button", { type: "button", ...attrs, "aria-label": `Play the ${cardName(card)}` }, face(card)));
      } else {
        nodes.push(h("div", { ...attrs, "aria-label": cardName(card) }, face(card)));
      }
    }
    if (isWon(s)) {
      nodes.push(h("div", { class: "ws-win" },
        h("b", {}, "You win!"),
        h("button", { class: "btn primary", onclick: () => start() }, "New game")));
    }
    ui.layout.replaceChildren(...nodes);
  }

  function renderBar() {
    const { w } = metrics;
    const n = s.stock.length;
    const shown = Math.min(n, STOCK_SHOWN);
    ui.stock.replaceChildren(...Array.from({ length: shown }, (_, k) =>
      h("div", { class: "ws-pile-card", style: `left: ${k * w * STOCK_FAN}px` }, face(null))));
    if (!n) ui.stock.append(h("div", { class: "ws-slot" }));
    ui.stock.disabled = !canDraw(spec, s);
    ui.stock.setAttribute("aria-label", n ? `Turn the next card (${n} left)` : "Stock empty");
    // The top two waste cards, so the one under shows while the top one moves.
    ui.waste.replaceChildren(...s.waste.slice(-2).map((card) =>
      h("div", { class: "ws-pile-card", "data-id": card.id, "aria-label": cardName(card) }, face(card))));
    ui.waste.setAttribute("aria-label", `Waste: ${cardName(last(s.waste))}`);
    const stuck = isOver(spec, s) && !isWon(s);
    ui.note.textContent = stuck ? "No more plays" : `Deal ${s.deal}`;
    ui.note.classList.toggle("stuck", stuck);
    ui.undo.disabled = !history.length || isWon(s);
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const { w, gap } = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--ws-w", `${w}px`);
    t.setProperty("--ws-gap", `${gap}px`);
    t.setProperty("--ws-layout-w", `${(cols - 1) * (w + gap) + w}px`);
    t.setProperty("--ws-layout-h", `${rows * w * ASPECT}px`);
    renderLayout();
    renderBar();
  }

  function render() {
    renderBoard();
    const left = cardsLeft(s);
    ui.left.value.textContent = String(left);
    ui.stockStat.value.textContent = String(s.stock.length);
    const st = stats();
    ui.wins.value.replaceChildren(String(st.wins), h("small", {}, ` / ${st.played}`));
    ui.best.value.textContent = st.best === null ? "—" : String(st.best);
    let status = [];
    if (isWon(s)) status = [h("div", { class: "verdict" }, h("b", {}, "You win!"))];
    else if (isOver(spec, s)) {
      status = [h("div", { class: "verdict" }, h("b", {}, `No more plays: ${left} card${left === 1 ? "" : "s"} left.`))];
    }
    ui.status.replaceChildren(...status);
  }

  // ---- layout: the largest cards that fit ----

  function measure() {
    const { wide, w: availW, h: roomH } = frame.room(ui.tableWrap, { frameless: true });
    const availH = Math.floor(roomH);
    if (availW <= 0 || availH <= 0) return null;
    const gap = Math.round(Math.max(3, Math.min(10, availW / 90)));
    const byW = (availW - (cols - 1) * gap) / cols;
    // The layout, then the bar a card high under it.
    const byH = (availH - 2 * gap) / ((rows + 1) * ASPECT);
    const w = Math.floor(Math.max(MIN_CARD_W, Math.min(MAX_CARD_W, byW, byH)));
    return { w, gap, wide };
  }

  function fitTable() {
    const m = measure();
    if (!m) return;
    if (metrics && m.w === metrics.w && m.gap === metrics.gap && m.wide === metrics.wide) return;
    metrics = m;
    if (s) renderBoard();
  }

  frame.onResize(fitTable);

  fitTable();
  start();

  return {
    get state() { return s; },
    tap,
    draw: onDraw,
    undo: onUndo,
    reset: start,
  };
}
