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
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, cardSvg, suitSvg,
} from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { games } from "../../games.js";

const ID = "klondike";
const TITLE = "Klondike";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;  // below the board on a phone, so the turn card peeks up
const MAX_CARD_W = 110;
const MIN_CARD_W = 28;
const DRAG_PX = 8;             // how far a press moves before it is a drag
const MOVE_MS = 190;
const AUTO_STAGGER_MS = 70;
const DRAW_STAGGER_MS = 50;
const FAN = 0.48;              // the overlap of the waste's top cards, in card widths

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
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

export function mountKlondike(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = games.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let history = [];          // states before each move or draw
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

  ui.top = h("div", { class: "kl-top" });
  ui.table = h("div", { class: "kl-table" });
  ui.dealNo = h("span", { class: "kl-deal" });
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.bar = h("div", { class: "kl-bar" }, ui.dealNo, ui.undo);
  ui.tableWrap = h("div", { class: "board-wrap kl-wrap", onclick: onClick, onpointerdown: onPointerDown },
    ui.top, ui.table, ui.bar);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);
  ui.layer = h("div", { class: "kl-layer", "aria-hidden": "true" });

  const stat = (label) => {
    const value = h("span", { class: "kl-stat-value" });
    return { node: h("div", { class: "kl-stat" }, h("span", { class: "kl-stat-label" }, label), value), value };
  };
  ui.home = stat("Home");
  ui.moves = stat("Moves");
  ui.wins = stat("Wins");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "kl-stats" }, ui.home.node, ui.moves.node, ui.wins.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" },
      h("button", { class: "btn", onclick: () => start() }, "New game"),
      h("button", { class: "btn", onclick: () => start(s.deal) }, "Restart")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Draw", DRAWS.map((n) => ({ value: n, label: n === 1 ? "One" : "Three" })), settings.draw,
      (v) => { settings.draw = Number(v); persist(); start(); }).node,
    choiceRow("Cards", Object.entries(CARD_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
      (v) => { settings.cards = v; persist(); renderBoard(); }).node,
    choiceRow("Suit colors", SUIT_COLORS.map((n) => ({ value: n, label: n === 2 ? "Two" : "Four" })),
      settings.suitColors, (v) => { settings.suitColors = Number(v); persist(); renderBoard(); }).node,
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
    s = newGame(deal, { draw: settings.draw });
    autoplay(s);
    history = [];
    cycle = null;
    cancelDrag();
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
    if (performance.now() < suppressClickUntil) return;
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

  function beginDrag() {
    const els = cardEls(drag.from);
    const first = els[0].getBoundingClientRect();
    drag.moving = true;
    drag.group = h("div", { class: "kl-drag" });
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const clone = el.cloneNode(true);
      clone.style.left = `${r.left - first.left}px`;
      clone.style.top = `${r.top - first.top}px`;
      drag.group.append(clone);
      el.classList.add("kl-lifted");
    }
    drag.group.style.left = `${first.left}px`;
    drag.group.style.top = `${first.top}px`;
    drag.offsetX = drag.x - first.left;
    drag.offsetY = drag.y - first.top;
    drag.piles = [...ui.tableWrap.querySelectorAll('[data-pile="col"], [data-pile="home"]')]
      .map((el) => ({ el, rect: el.getBoundingClientRect() }));
    ui.layer.append(drag.group);
    cycle = null;
  }

  // Where the dragged cards would go: the pile nearest the middle of their
  // first card, if it is close, made a legal place (a foundation means the
  // cards' own foundation).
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
    const card = cardsAt(s, drag.from)[0];
    const to = pile === "home" ? { pile, i: homeOf(card) } : { pile, i: Number(best.el.dataset.i) };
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
      el.classList.toggle("kl-over", !!to && el.dataset.pile === to.pile && Number(el.dataset.i) === to.i);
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
      step(() => move(s, d.from, to));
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
  // in `drawn` (turned onto the waste) go one after another; those in `auto`
  // (played home by themselves) follow after the move.
  function animate(snap, auto, drawn = []) {
    if (reducedMotion()) return;
    const autoOrder = new Map(auto.map((c, k) => [String(c.id), k]));
    const drawOrder = new Map(drawn.map((c, k) => [String(c.id), k]));
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) {
      const id = el.dataset.id;
      const from = snap.rects.get(id);
      if (!from) continue;
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const k = autoOrder.get(id);
      const j = drawOrder.get(id);
      const delay = k !== undefined ? MOVE_MS * 0.7 + k * AUTO_STAGGER_MS : j !== undefined ? j * DRAW_STAGGER_MS : 0;
      el.style.zIndex = k !== undefined ? String(70 + k) : j !== undefined ? String(60 + j) : "60";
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
      ? h("button", { type: "button", class: "kl-card lift", "data-id": card.id, "aria-label": label, ...attrs }, face(card))
      : h("div", { class: "kl-card", "data-id": card.id, ...attrs }, face(card.up === false ? null : card));
  }

  function columnNode(i, colH) {
    const col = s.columns[i];
    const cardH = metrics.w * ASPECT;
    const node = h("div", { class: "kl-col", "data-pile": "col", "data-i": i, "aria-label": columnLabel(i) });
    if (!col.length) {
      node.append(h("div", { class: "kl-slot" }));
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
      type: "button", class: "kl-pile kl-stock", "data-pile": "stock", "data-i": 0,
      "aria-label": stockLabel, disabled: !canDraw(s) ? "" : null,
    }, h("div", { class: "kl-slot" }, s.stock.length || !s.waste.length ? null : h("span", { class: "kl-redeal", "aria-hidden": "true" }, "↻")),
    ...s.stock.map((card) => cardNode(card, {}, false)));
    const fanned = Math.min(s.draw, s.waste.length);
    const firstFanned = s.waste.length - fanned;
    const waste = h("div", {
      class: "kl-pile", "data-pile": "waste", "data-i": 0,
      "aria-label": s.waste.length ? `Waste: ${cardName(s.waste[s.waste.length - 1])}` : "Waste: empty",
    }, ...s.waste.map((card, j) => cardNode(card,
      { style: `left: ${Math.max(0, j - firstFanned) * w * FAN}px`, "data-flat": j < firstFanned ? "" : null }, j === s.waste.length - 1 && !s.won)));
    const homes = s.homes.map((pile, i) => h("div", {
      class: "kl-pile", "data-pile": "home", "data-i": i,
      "aria-label": `${SUIT_NAMES[FOUNDATION_SUITS[i]]} foundation: ${pile.length ? cardName(pile[pile.length - 1]) : "empty"}`,
    }, h("div", { class: "kl-slot kl-home" }, suitSvg(FOUNDATION_SUITS[i])),
    ...pile.map((card, j) => cardNode(card, {}, j === pile.length - 1 && !s.won))));
    ui.top.replaceChildren(stock, waste, h("div"), ...homes);
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const m = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--kl-w", `${m.w}px`);
    t.setProperty("--kl-gap", `${m.gap}px`);
    const colH = columnHeight();
    t.setProperty("--kl-col-h", `${colH}px`);
    ui.layer.style.setProperty("--kl-w", `${m.w}px`);
    renderTop();
    const nodes = Array.from({ length: COLUMNS }, (_, i) => columnNode(i, colH));
    if (s.won) {
      nodes.push(h("div", { class: "kl-win" },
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
    move: (from, to) => step(() => move(s, from, to)),
    draw: onDraw,
    undo: onUndo,
    reset: start,
  };
}
