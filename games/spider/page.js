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
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, cardSvg,
} from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { otherGames } from "../../games.js";

const ID = "spider";
const TITLE = "Spider";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;  // below the board on a phone, so the turn card peeks up
const MAX_CARD_W = 96;
const MIN_CARD_W = 24;
const DRAG_PX = 8;             // how far a press moves before it is a drag
const MOVE_MS = 190;
const DEAL_STAGGER_MS = 35;
const FAN = 0.28;              // the overlap of the stock's and the runs' cards, in card widths
const DIFFICULTIES = [
  { value: 1, label: "Easy" },
  { value: 2, label: "Medium" },
  { value: 4, label: "Hard" },
];

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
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

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or storage disabled: settings just won't persist.
  }
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- mount ----

export function mountSpider(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = otherGames.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let history = [];          // states before each move or deal
  let cycle = null;          // the last tap's move: { id, from, index, order, k, depth }
  let drag = null;           // a press on a card: { col, index, x, y, ... } and, once moving, its layer
  let suppressClickUntil = 0;
  let metrics = null;        // { w, gap, maxColH, wide } from the last fit

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname + "other/" }, "← Other games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.table = h("div", { class: "sp-table", onclick: onTableClick, onpointerdown: onPointerDown });
  ui.done = h("div", { class: "sp-done", "aria-label": "Runs taken off" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.stock = h("button", { type: "button", class: "sp-stock", onclick: onDeal });
  ui.bar = h("div", { class: "sp-bar" }, ui.done, ui.undo, ui.stock);
  ui.tableWrap = h("div", { class: "board-wrap sp-wrap" }, ui.table, ui.bar);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);
  ui.layer = h("div", { class: "sp-layer", "aria-hidden": "true" });

  const stat = (label) => {
    const value = h("span", { class: "sp-stat-value" });
    return { node: h("div", { class: "sp-stat" }, h("span", { class: "sp-stat-label" }, label), value), value };
  };
  ui.runs = stat("Runs");
  ui.moves = stat("Moves");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "sp-stats" }, ui.runs.node, ui.moves.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  // Four suit colors only differ from two in a Hard deal, so the row is off
  // for the others.
  const suitColorsRow = choiceRow("Suit colors", SUIT_COLORS.map((n) => ({ value: n, label: n === 2 ? "Two" : "Four" })),
    settings.suitColors, (v) => { settings.suitColors = Number(v); persist(); renderBoard(); });
  const syncSuitColors = () => suitColorsRow.control.disable(() => settings.suits !== 4);
  syncSuitColors();
  const setupNode = h("div", { class: "setup" },
    choiceRow("Difficulty", DIFFICULTIES, settings.suits,
      (v) => { settings.suits = Number(v); persist(); syncSuitColors(); start(); }).node,
    choiceRow("Cards", Object.entries(CARD_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
      (v) => { settings.cards = v; persist(); renderBoard(); }).node,
    suitColorsRow.node,
    choiceRow("Theme", THEMES, loadTheme(), setTheme).node);
  ui.setup = section("setup", "Setup", setupNode, { open: wideQuery.matches });
  const rulesTemplate = document.getElementById("rules");
  ui.rules = section("rules", "Rules", [
    blurb ? h("p", { class: "rules-blurb" }, blurb) : null,
    rulesTemplate ? h("div", { class: "rules" }, rulesTemplate.content.cloneNode(true)) : null,
  ]);

  ui.gutter = h("aside", { class: "gutter" }, ui.head, ui.turnCard, ui.setup, ui.rules);
  ui.page = h("div", { class: "page" }, ui.boardCol, ui.gutter);
  root.append(ui.page, ui.layer);

  // ---- play ----

  function start() {
    s = newGame(Math.random, { suits: settings.suits });
    history = [];
    cycle = null;
    cancelDrag();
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
    if (performance.now() < suppressClickUntil) return;
    const el = e.target.closest("[data-col]");
    if (!el || !el.dataset.index) return;
    tap(Number(el.dataset.col), Number(el.dataset.index));
  }

  function onDeal() {
    if (s.won || !s.stock.length) return;
    if (!canDeal(s)) {
      shake([ui.stock]);
      for (const el of ui.table.querySelectorAll(".sp-slot")) flash(el);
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

  function onPointerDown(e) {
    if (s.won || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const el = e.target.closest("[data-col][data-index]");
    if (!el) return;
    const col = Number(el.dataset.col);
    const index = Number(el.dataset.index);
    if (!canLift(s, col, index)) return;
    drag = { col, index, x: e.clientX, y: e.clientY, pointerId: e.pointerId, moving: false };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  }

  function beginDrag() {
    const els = [...ui.table.querySelectorAll(`[data-col="${drag.col}"][data-index]`)]
      .filter((el) => Number(el.dataset.index) >= drag.index);
    const first = els[0].getBoundingClientRect();
    drag.moving = true;
    drag.group = h("div", { class: "sp-drag" });
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const clone = el.cloneNode(true);
      clone.removeAttribute("data-col");
      clone.style.left = `${r.left - first.left}px`;
      clone.style.top = `${r.top - first.top}px`;
      drag.group.append(clone);
      el.classList.add("sp-lifted");
    }
    drag.group.style.left = `${first.left}px`;
    drag.group.style.top = `${first.top}px`;
    drag.offsetX = drag.x - first.left;
    drag.cols = [...ui.table.children].map((c) => c.getBoundingClientRect());
    ui.layer.append(drag.group);
    cycle = null;
  }

  // The column the dragged cards' middle is over.
  function dropColumn(clientX) {
    const mid = clientX - drag.offsetX + (metrics?.w ?? 0) / 2;
    let best = null;
    let dist = Infinity;
    drag.cols.forEach((r, i) => {
      const d = mid < r.left ? r.left - mid : mid > r.right ? mid - r.right : 0;
      if (d < dist) { dist = d; best = i; }
    });
    return dist <= (metrics?.w ?? 0) ? best : null;
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
      beginDrag();
    }
    e.preventDefault();
    drag.group.style.transform = `translate(${e.clientX - drag.x}px, ${e.clientY - drag.y}px)`;
    const over = dropColumn(e.clientX);
    [...ui.table.children].forEach((c, i) => c.classList.toggle("sp-over", i === over && canMove(s, drag.col, drag.index, i)));
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    if (!d.moving) {
      stopListening();
      drag = null;
      return;   // a tap: the click that follows handles it
    }
    suppressClickUntil = performance.now() + 400;
    const to = dropColumn(e.clientX);
    if (to !== null && canMove(s, d.col, d.index, to)) {
      step(() => move(s, d.col, d.index, to));
    } else {
      const snap = snapshot();
      render();
      animate(snap);
    }
    cancelDrag();
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    cancelDrag();
    render();
  }

  function stopListening() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
  }

  function cancelDrag() {
    stopListening();
    drag?.group?.remove();
    drag = null;
  }

  // ---- animation ----

  // Where every card is drawn now (a card being dragged where it is held),
  // with the elements themselves, and which cards are in the stock.
  function snapshot() {
    const rects = new Map();
    const els = new Map();
    for (const el of ui.table.querySelectorAll("[data-id]")) {
      rects.set(el.dataset.id, el.getBoundingClientRect());
      els.set(el.dataset.id, el);
    }
    if (drag?.group) {
      for (const el of drag.group.querySelectorAll("[data-id]")) {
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
      const to = el.getBoundingClientRect();
      const fromStock = snap.stock.has(id);
      const from = snap.rects.get(id) ?? (fromStock ? snap.stockRect : snap.doneRect);
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const delay = fromStock && !snap.rects.has(id) ? Number(el.dataset.col) * DEAL_STAGGER_MS : 0;
      el.style.zIndex = "5";
      const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: MOVE_MS, delay, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" });
      a.onfinish = () => { el.style.zIndex = ""; };
    }
    // Cards that left the table: back to the stock (an undone deal) or off as a run.
    let k = 0;
    for (const [id, from] of snap.rects) {
      if (now.has(id)) continue;
      const to = stockNow.has(id) ? ui.stock.getBoundingClientRect() : doneSlot();
      const ghost = snap.els.get(id).cloneNode(true);
      ghost.classList.remove("sp-lifted");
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

  function shake(els, keep = () => true) {
    if (reducedMotion()) return;
    for (const el of els) {
      if (!keep(el)) continue;
      el.animate([
        { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
        { transform: "translateX(-3px)" }, { transform: "translateX(0)" },
      ], { duration: 260 });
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
    const node = h("div", { class: "sp-col", "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "sp-slot" }));
      return node;
    }
    const down = col.filter((c) => !c.up).length;
    const { d, u } = steps(down, col.length - down, cardH, colH);
    const start = runStart(col);
    let y = 0;
    col.forEach((card, j) => {
      const attrs = { class: "sp-card", style: `top: ${y}px`, "data-id": card.id, "data-col": i, "data-index": j };
      if (card.up && j >= start) {
        node.append(h("button", { type: "button", ...attrs, class: "sp-card lift", "aria-label": `Move the ${cardName(card)}` },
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
      h("div", { class: "sp-pile-card", style: `left: ${k * w * FAN}px` }, face(null))));
    if (!n) ui.stock.append(h("div", { class: "sp-slot" }));
    ui.stock.disabled = !n || s.won;
    ui.stock.setAttribute("aria-label", n ? `Deal (${n} left)` : "Stock empty");
    ui.done.replaceChildren(...s.done.map((suit, k) =>
      h("div", { class: "sp-pile-card", style: `left: ${k * w * FAN}px` }, face({ suit, rank: 13 }))));
    if (!s.done.length) ui.done.append(h("div", { class: "sp-slot" }));
    ui.undo.disabled = !history.length;
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const m = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--sp-w", `${m.w}px`);
    t.setProperty("--sp-gap", `${m.gap}px`);
    const colH = columnHeight();
    t.setProperty("--sp-col-h", `${colH}px`);
    ui.layer.style.setProperty("--sp-w", `${m.w}px`);
    const nodes = Array.from({ length: COLUMNS }, (_, i) => columnNode(i, colH));
    if (s.won) {
      nodes.push(h("div", { class: "sp-win" },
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
    ui.best.node.title = "Fewest moves in a win at this difficulty";
    ui.status.replaceChildren(...(s.won
      ? [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))]
      : []));
  }

  // ---- layout: the largest cards that fit ten across ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  function measure() {
    const wide = wideQuery.matches;
    ui.tableWrap.classList.toggle("frameless", !wide);
    const vh = svhProbe.getBoundingClientRect().height || window.innerHeight;
    const wrapStyle = getComputedStyle(ui.tableWrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
    let availW = ui.page.clientWidth;
    if (wide) availW -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    availW -= chromeX;
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : NARROW_RESERVE_PX;
    const availH = Math.floor(vh - top - chromeY - below);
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
    if (s && !drag) renderBoard();
  }

  window.addEventListener("resize", fitTable);
  window.addEventListener("orientationchange", fitTable);
  wideQuery.addEventListener("change", fitTable);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitTable).observe(root);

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
