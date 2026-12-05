// Shenzhen Solitaire: the page. Builds the usual game page layout (the free
// cells, the Dragon buttons, the Flower's place and the foundations over the
// eight columns, with the deal number and Undo under them, on the left; the
// gutter with the turn card, Setup and Rules on the right) around the rules
// in rules.js.
//
// Play is by tap or drag, as in FreeCell. Tapping a card moves it and the
// cards below it to the best place (see targets() in rules.js); tapping it
// again at once moves it on to the next place instead. Dragging chooses the
// place. A Dragon button lights up when its four Dragons can be collected;
// pressing it, or tapping one of those Dragons, collects them. Moves animate
// from where the cards were, and cards played home by themselves follow one
// after another.

import {
  COLUMNS, DECK_SIZE, DRAGONS, DRAGON_NAMES, canCollect, canLift, canMove, cardName, cardsAt, collect,
  collected, hasMoves, homeFor, isCollected, isDragon, move, newGame, randomDeal, runStart, targets,
} from "./rules.js";
import {
  ASPECT, DEFAULT_TILE_STYLE, INDEX_STRIP, TILE_STYLES, cardSvg, dragonSvg, flowerMark,
} from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { games } from "../../games.js";

const ID = "shenzhen-solitaire";
const TITLE = "Shenzhen Solitaire";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;  // below the board on a phone, so the turn card peeks up
const MAX_CARD_W = 100;
const MIN_CARD_W = 28;
const DRAG_PX = 8;             // how far a press moves before it is a drag
const MOVE_MS = 190;
const AUTO_STAGGER_MS = 70;

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  return {
    cards: stored.cards in TILE_STYLES ? stored.cards : DEFAULT_TILE_STYLE,
    wins: Number.isFinite(stored.wins) ? stored.wins : 0,
    best: Number.isFinite(stored.best) ? stored.best : null,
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
const samePlace = (a, b) => a.pile === b.pile && a.i === b.i;

// ---- mount ----

export function mountShenzhen(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = games.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let history = [];          // states before each move
  let cycle = null;          // the last tap's move: { id, from, order, k, depth }
  let drag = null;           // a press on a card: { from, x, y, ... } and, once moving, its layer
  let suppressClickUntil = 0;
  let metrics = null;        // { w, gap, maxColH, wide } from the last fit

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname }, "← Games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.top = h("div", { class: "sz-top" });
  ui.table = h("div", { class: "sz-table" });
  ui.dealNo = h("span", { class: "sz-deal" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  // On a phone the Dragon buttons sit in the bar, beside Undo.
  ui.barDragons = h("div", { class: "sz-bar-dragons" });
  ui.bar = h("div", { class: "sz-bar" }, ui.dealNo, h("div", { class: "sz-bar-end" }, ui.barDragons, ui.undo));
  ui.tableWrap = h("div", { class: "board-wrap sz-wrap", onclick: onClick, onpointerdown: onPointerDown },
    ui.top, ui.table, ui.bar);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);
  ui.layer = h("div", { class: "sz-layer", "aria-hidden": "true" });

  const stat = (label) => {
    const value = h("span", { class: "sz-stat-value" });
    return { node: h("div", { class: "sz-stat" }, h("span", { class: "sz-stat-label" }, label), value), value };
  };
  ui.cleared = stat("Cleared");
  ui.cleared.node.title = "Cards on the foundations, the Flower and collected Dragons";
  ui.moves = stat("Moves");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.best.node.title = "Fewest moves in a win";
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "sz-stats" }, ui.cleared.node, ui.moves.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" },
      h("button", { class: "btn", onclick: () => start() }, "New game"),
      h("button", { class: "btn", onclick: () => start(s.deal) }, "Restart")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Cards", Object.entries(TILE_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
      (v) => { settings.cards = v; persist(); renderBoard(); }).node,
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

  function start(deal = randomDeal()) {
    const snap = metrics && s ? snapshot() : null;
    s = newGame(deal);
    history = [];
    cycle = null;
    cancelDrag();
    render();
    if (snap) animate(snap, []);
  }

  // Run `act` (which changes s and returns the cards autoplay moved) as one
  // undoable step, animating the cards from where they were.
  function step(act) {
    const snap = snapshot();
    history.push(structuredClone(s));
    const wasWon = s.won;
    const auto = act();
    if (s.won && !wasWon) recordWin();
    render();
    animate(snap, auto);
  }

  const moveStep = (from, to) => step(() => move(s, from, to));
  const collectStep = (n) => {
    if (!canCollect(s, n)) return;
    cycle = null;
    step(() => collect(s, n));
  };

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

  // A tap on a card: collect its Dragons if they are ready, or move it (and
  // the cards below it) to the best place, or on to the next place if it was
  // just moved there by a tap.
  function tap(from) {
    if (s.won) return;
    if (from.pile === "col") from = tapFrom(from.i, from.index);
    const card = cardsAt(s, from)[0];
    if (!card) return;
    if (isDragon(card) && cardsAt(s, from).length === 1 && canCollect(s, card.n)) {
      collectStep(card.n);
      return;
    }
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
    moveStep(from, order[0]);
    cycle = { id: card.id, from, order, k: 0, depth: history.length };
  }

  // The place a card element is at, or null for a card that cannot move.
  function placeOf(el) {
    const pile = el.closest("[data-pile]");
    if (!pile) return null;
    const i = Number(pile.dataset.i);
    if (pile.dataset.pile === "col") return { pile: "col", i, index: Number(el.dataset.index) };
    if (pile.dataset.pile === "cell" && !isCollected(s, i)) return { pile: "cell", i };
    return null;
  }

  // The card elements at `from`.
  function cardEls(from) {
    const pile = ui.tableWrap.querySelector(`[data-pile="${from.pile}"][data-i="${from.i}"]`);
    if (!pile) return [];
    return [...pile.querySelectorAll("[data-id]")].filter((el) => from.pile !== "col" || Number(el.dataset.index) >= from.index);
  }

  function onClick(e) {
    if (performance.now() < suppressClickUntil) return;
    const button = e.target.closest("[data-dragon]");
    if (button) {
      collectStep(Number(button.dataset.dragon));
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
    settings.wins++;
    if (settings.best === null || s.moves < settings.best) settings.best = s.moves;
    persist();
  }

  // ---- dragging ----

  function onPointerDown(e) {
    if (s.won || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const el = e.target.closest("[data-id]");
    if (!el) return;
    const from = placeOf(el);
    if (!from || !canLift(s, from)) return;
    drag = { from, x: e.clientX, y: e.clientY, pointerId: e.pointerId, moving: false };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  }

  function piles() {
    return [...ui.tableWrap.querySelectorAll("[data-pile]")];
  }

  function beginDrag() {
    const els = cardEls(drag.from);
    const first = els[0].getBoundingClientRect();
    drag.moving = true;
    drag.group = h("div", { class: "sz-drag" });
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const clone = el.cloneNode(true);
      clone.style.left = `${r.left - first.left}px`;
      clone.style.top = `${r.top - first.top}px`;
      drag.group.append(clone);
      el.classList.add("sz-lifted");
    }
    drag.group.style.left = `${first.left}px`;
    drag.group.style.top = `${first.top}px`;
    drag.offsetX = drag.x - first.left;
    drag.offsetY = drag.y - first.top;
    drag.piles = piles().map((el) => ({ el, rect: el.getBoundingClientRect() }));
    ui.layer.append(drag.group);
    cycle = null;
  }

  // Where the dragged cards would go: the pile nearest the middle of their
  // first card, if it is close, made a legal place (a foundation means the
  // one that takes the card, a full free cell an empty one).
  function dropTarget(clientX, clientY) {
    const w = metrics?.w ?? 0;
    const mx = clientX - drag.offsetX + w / 2;
    const my = clientY - drag.offsetY + (w * ASPECT) / 2;
    let best = null;
    let dist = Infinity;
    for (const p of drag.piles) {
      const { rect: r } = p;
      const dx = mx < r.left ? r.left - mx : mx > r.right ? mx - r.right : 0;
      const dy = my < r.top ? r.top - my : my > r.bottom ? my - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < dist) { dist = d; best = p; }
    }
    if (!best || dist > w * 0.75) return null;
    const pile = best.el.dataset.pile;
    const i = Number(best.el.dataset.i);
    const card = cardsAt(s, drag.from)[0];
    let to = { pile, i };
    if (pile === "home") {
      const home = homeFor(s, card);
      if (home >= 0) to = { pile, i: home };
    }
    if (pile === "cell" && s.cells[i].length) {
      const free = s.cells.findIndex((c) => !c.length);
      if (free >= 0) to = { pile, i: free };
    }
    return canMove(s, drag.from, to) ? to : null;
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
      beginDrag();
    }
    e.preventDefault();
    drag.group.style.transform = `translate(${e.clientX - drag.x}px, ${e.clientY - drag.y}px)`;
    const to = dropTarget(e.clientX, e.clientY);
    for (const { el } of drag.piles) {
      el.classList.toggle("sz-over", !!to && el.dataset.pile === to.pile && Number(el.dataset.i) === to.i);
    }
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
    const to = dropTarget(e.clientX, e.clientY);
    if (to && !samePlace(to, d.from)) {
      moveStep(d.from, to);
    } else {
      const snap = snapshot();
      render();
      animate(snap, []);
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

  // Where every card is drawn now (a card being dragged where it is held).
  function snapshot() {
    const rects = new Map();
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) rects.set(el.dataset.id, el.getBoundingClientRect());
    if (drag?.group) {
      for (const el of drag.group.querySelectorAll("[data-id]")) rects.set(el.dataset.id, el.getBoundingClientRect());
    }
    return { rects };
  }

  // Slide each card from where `snap` saw it to where it is now. The cards
  // in `auto` (played home by themselves) go one after another, after the
  // move.
  function animate(snap, auto) {
    if (reducedMotion()) return;
    const order = new Map(auto.map((c, k) => [String(c.id), k]));
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) {
      const id = el.dataset.id;
      const from = snap.rects.get(id);
      if (!from) continue;
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const k = order.get(id);
      const delay = k === undefined ? 0 : MOVE_MS * 0.7 + k * AUTO_STAGGER_MS;
      el.style.zIndex = k === undefined ? "60" : String(70 + k);
      const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: MOVE_MS, delay, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" });
      a.onfinish = () => { el.style.zIndex = ""; };
    }
  }

  function shake(els) {
    if (reducedMotion()) return;
    for (const el of els) {
      el.animate([
        { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
        { transform: "translateX(-3px)" }, { transform: "translateX(0)" },
      ], { duration: 260 });
    }
  }

  // ---- rendering ----

  const face = (card) => cardSvg(card, settings.cards);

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

  function cardNode(card, attrs, lift, faceDown = false) {
    const svg = faceDown ? cardSvg(null, settings.cards) : face(card);
    return lift
      ? h("button", { type: "button", class: "sz-card lift", "data-id": card.id, "aria-label": `Move the ${cardName(card)}`, ...attrs }, svg)
      : h("div", { class: "sz-card", "data-id": card.id, ...attrs }, svg);
  }

  function columnNode(i, colH) {
    const col = s.columns[i];
    const cardH = metrics.w * ASPECT;
    const node = h("div", { class: "sz-col", "data-pile": "col", "data-i": i, "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "sz-slot" }));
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

  function cellNode(cell, i) {
    let label = `Free cell ${i + 1}: empty`;
    let cards = [];
    if (isCollected(s, i)) {
      label = `Free cell ${i + 1}: the ${DRAGON_NAMES[cell[0].n]} Dragons, collected`;
      cards = cell.map((card) => cardNode(card, {}, false, true));
    } else if (cell.length) {
      label = `Free cell ${i + 1}: ${cardName(cell[0])}`;
      cards = [cardNode(cell[0], {}, true)];
    }
    return h("div", { class: "sz-pile", "data-pile": "cell", "data-i": i, "aria-label": label }, h("div", { class: "sz-slot" }), ...cards);
  }

  function dragonButtons() {
    return h("div", { class: "sz-dragons" }, ...DRAGONS.map((n) => {
      const done = collected(s, n);
      const ready = canCollect(s, n);
      return h("button", {
        type: "button",
        class: `sz-dragon${ready ? " ready" : ""}${done ? " done" : ""}`,
        "data-dragon": n,
        disabled: !ready,
        "aria-label": done ? `The ${DRAGON_NAMES[n]} Dragons are collected` : `Collect the ${DRAGON_NAMES[n]} Dragons`,
        title: done ? `${DRAGON_NAMES[n]} Dragons collected` : `Collect the ${DRAGON_NAMES[n]} Dragons`,
      }, dragonSvg(n, settings.cards));
    }));
  }

  function renderTop() {
    const cells = s.cells.map(cellNode);
    const flower = h("div", {
      class: "sz-pile", "data-pile": "flower", "data-i": 0, "aria-label": s.flower.length ? "The Flower" : "The Flower's place: empty",
    }, h("div", { class: "sz-slot sz-home" }, flowerMark()), ...s.flower.map((card) => cardNode(card, {}, false)));
    const homes = s.homes.map((pile, i) => h("div", {
      class: "sz-pile", "data-pile": "home", "data-i": i,
      "aria-label": `Foundation ${i + 1}: ${pile.length ? cardName(pile[pile.length - 1]) : "empty"}`,
    }, h("div", { class: "sz-slot sz-home" }), ...pile.map((card) => cardNode(card, {}, false))));
    // A phone keeps the Dragon buttons in the bar and marks their place
    // here with a dotted line.
    const wide = metrics?.wide ?? true;
    const between = wide ? dragonButtons() : h("div", { class: "sz-divider", "aria-hidden": "true" });
    ui.top.replaceChildren(...cells, between, flower, ...homes);
    ui.barDragons.replaceChildren(...(wide ? [] : [dragonButtons()]));
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const m = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--sz-w", `${m.w}px`);
    t.setProperty("--sz-gap", `${m.gap}px`);
    const colH = columnHeight();
    t.setProperty("--sz-col-h", `${colH}px`);
    ui.layer.style.setProperty("--sz-w", `${m.w}px`);
    renderTop();
    const nodes = Array.from({ length: COLUMNS }, (_, i) => columnNode(i, colH));
    if (s.won) {
      nodes.push(h("div", { class: "sz-win" },
        h("b", {}, "You win!"),
        h("button", { class: "btn primary", onclick: () => start() }, "New game")));
    }
    ui.table.replaceChildren(...nodes);
    ui.dealNo.textContent = `Deal ${s.deal}`;
    ui.undo.disabled = !history.length;
  }

  function render() {
    renderBoard();
    const left = s.columns.reduce((t, c) => t + c.length, 0)
      + s.cells.reduce((t, c, i) => t + (isCollected(s, i) ? 0 : c.length), 0);
    ui.cleared.value.replaceChildren(String(DECK_SIZE - left), h("small", {}, ` / ${DECK_SIZE}`));
    ui.moves.value.textContent = String(s.moves);
    ui.wins.value.textContent = String(settings.wins);
    ui.best.value.textContent = settings.best === null ? "—" : String(settings.best);
    let status = [];
    if (s.won) status = [h("div", { class: "verdict" }, h("b", {}, `You win in ${s.moves} moves!`))];
    else if (!hasMoves(s)) status = [h("div", { class: "verdict" }, "No moves left. Undo, or start a new game.")];
    ui.status.replaceChildren(...status);
  }

  // ---- layout: the largest cards that fit eight across ----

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
    const barH = ui.bar.getBoundingClientRect().height || 40;
    const gap = Math.round(Math.max(3, Math.min(12, availW / 70)));
    const availH = Math.floor(vh - top - chromeY - below - barH - 4 * gap);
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
    if (s && !drag) renderBoard();
  }

  window.addEventListener("resize", fitTable);
  window.addEventListener("orientationchange", fitTable);
  wideQuery.addEventListener("change", fitTable);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitTable).observe(root);

  start();
  fitTable();

  return {
    get state() { return s; },
    tap,
    move: moveStep,
    collect: collectStep,
    undo: onUndo,
    reset: start,
  };
}
