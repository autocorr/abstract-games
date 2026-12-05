// Cribbage Solitaire: the page. Builds the usual game page layout (the four
// columns and the stack beside them over a bar of the deal number, New stack
// and Undo on the left; the gutter with the turn card, Setup and Rules on the
// right) around the rules in rules.js.
//
// Cards are drawn as in spheniscine's browser version: nearly square, rank
// and suit the same size, and every card you cannot play greyed. The scoring
// table in the turn card lights what the stack scores as it stands.
//
// New game deals only deals that the solver (solver.js) wins.
//
// Tap the last card of a column to play it onto the stack. When no card fits,
// tap the stack, New stack, or any column's last card, which starts a new
// stack and plays it. Every card is face up, so Undo takes back any play.
// Keys 1 to 4 play a column, N or Space starts a new stack, U or Z undoes.
//
// A game's result counts once, when it is first decided: a win when the score
// reaches 61, or a loss when the last card is played short of it. Undoing a
// loss and then winning turns it into a win. Best is the highest final score.

import {
  GOAL, LIMIT, PER_COLUMN, canPlay, cardName, count, go, isOver, isWon, mustGo, newGame, play, scoreStack, scoringName,
} from "./rules.js";
import { CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, SUIT_COLORS } from "../../common/cards/faces.js";
import { ASPECT, STRIP, cardSvg } from "./cards.js";
import { winnableDeal } from "./solver.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { games } from "../../games.js";

const ID = "cribbage-solitaire";
const TITLE = "Cribbage Solitaire";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;  // below the board on a phone, so the turn card peeks up
const MAX_CARD_W = 110;
const MIN_CARD_W = 30;
const BAR_PX = 44;
const MOVE_MS = 200;
const ROWS = (PER_COLUMN - 1) * STRIP + 1;   // a full column's height, in card heights

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors : DEFAULT_SUIT_COLORS,
    wins: n(stored.wins),
    played: n(stored.played),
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

// The scoring table: a row for each way to score, lit while the stack scores it.
const SCORING_ROWS = [
  { label: "Jack first", points: "+2", lit: (p) => p.kind === "heels" },
  { label: "Fifteen", points: "+2", lit: (p) => p.kind === "15" },
  { label: "Thirty-one", points: "+2", lit: (p) => p.kind === "31" },
  { label: "Pair", points: "+2", lit: (p) => p.kind === "set" && p.n === 2 },
  { label: "Three of a kind", points: "+6", lit: (p) => p.kind === "set" && p.n === 3 },
  { label: "Four of a kind", points: "+12", lit: (p) => p.kind === "set" && p.n === 4 },
  { label: "Run of 3 to 7", points: "+1 a card", lit: (p) => p.kind === "run", run: true },
];

export function mountCribbageSolitaire(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = games.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let history = [];          // states before each play or new stack
  let result = null;         // "win" or "loss" once the game has counted
  let metrics = null;        // { w, gap, wide } from the last fit

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname }, "← Games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.table = h("div", { class: "cs-table", onclick: onTableClick });
  ui.note = h("span", { class: "cs-note" });
  ui.go = h("button", { type: "button", class: "btn", onclick: onGo }, "New stack");
  ui.undo = h("button", { type: "button", class: "btn", onclick: onUndo }, "Undo");
  ui.count = h("div", { class: "cs-count", "aria-live": "polite" });
  ui.bar = h("div", { class: "cs-bar" }, ui.note, ui.go, ui.undo, ui.count);
  ui.tableWrap = h("div", { class: "board-wrap cs-wrap" }, ui.table, ui.bar);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);

  const stat = (label, title) => {
    const value = h("span", { class: "cs-stat-value" });
    return { node: h("div", { class: "cs-stat", title }, h("span", { class: "cs-stat-label" }, label), value), value };
  };
  ui.score = stat("Score", `Points scored; ${GOAL} wins`);
  ui.left = stat("Left", "Cards left in the columns");
  ui.wins = stat("Wins", "Deals won, of deals decided");
  ui.best = stat("Best", "Highest score at the end of a deal");
  ui.track = h("div", { class: "cs-track" }, h("div", { class: "cs-track-fill" }));
  ui.scoring = SCORING_ROWS.map((row) => {
    const label = h("td", {}, row.label);
    const points = h("td", {}, row.points);
    return { row, label, points, node: h("tr", {}, label, points) };
  });
  ui.table2 = h("table", { class: "cs-scoring", "aria-label": "Scoring" }, h("tbody", {}, ...ui.scoring.map((r) => r.node)));
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "cs-stats" }, ui.score.node, ui.left.node, ui.wins.node, ui.best.node),
    ui.track,
    ui.table2,
    ui.status,
    h("div", { class: "turn-buttons" },
      h("button", { class: "btn", onclick: () => start() }, "New game"),
      h("button", { class: "btn", onclick: () => start(s.deal) }, "Restart")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Cards", Object.entries(CARD_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
      (v) => { settings.cards = v; persist(); renderBoard(); }).node,
    choiceRow("Suit colors", SUIT_COLORS.map((n) => ({ value: n, label: n === 2 ? "Two" : "Four" })), settings.suitColors,
      (v) => { settings.suitColors = Number(v); persist(); renderBoard(); }).node,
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

  function start(deal = winnableDeal()) {
    s = newGame(deal);
    history = [];
    result = null;
    render();
  }

  // Apply `change` to the game as one step of Undo, animating the cards from
  // where they were. `change` returns what was scored, if anything.
  function step(change) {
    const snap = snapshot();
    history.push(structuredClone(s));
    const scored = change() ?? [];
    record();
    render();
    animate(snap);
    if (scored.length) popup(scored);
  }

  // Count the game's result once it is decided (see the top of this file).
  function record() {
    if (isWon(s) && result !== "win") {
      if (result === null) settings.played++;
      settings.wins++;
      result = "win";
    } else if (isOver(s) && result === null) {
      settings.played++;
      result = "loss";
    }
    if (isOver(s) && (settings.best === null || s.score > settings.best)) settings.best = s.score;
    persist();
  }

  function tap(c) {
    if (!s.columns[c].length) return;
    if (mustGo(s)) {
      step(() => { go(s); return play(s, c); });
      return;
    }
    if (!canPlay(s, c)) {
      shake(ui.table.querySelector(`[data-col="${c}"]`));
      return;
    }
    step(() => play(s, c));
  }

  function onGo() {
    if (mustGo(s)) step(() => { go(s); });
  }

  function onUndo() {
    if (!history.length) return;
    const snap = snapshot();
    s = history.pop();
    render();
    animate(snap);
  }

  function onTableClick(e) {
    const el = e.target.closest("[data-col], .cs-stack");
    if (!el) return;
    if (el.dataset.col !== undefined) tap(Number(el.dataset.col));
    else onGo();
  }

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea")) return;
    if (e.key >= "1" && e.key <= "4") tap(Number(e.key) - 1);
    else if (e.key === "n" || e.key === " ") {
      if (e.key === " " && e.target.closest("button")) return;
      onGo();
    } else if (e.key === "u" || e.key === "z") onUndo();
    else return;
    e.preventDefault();
  }
  document.addEventListener("keydown", onKey);

  // ---- animation ----

  // Where every card is drawn now.
  function snapshot() {
    const rects = new Map();
    for (const el of ui.table.querySelectorAll("[data-id]")) rects.set(el.dataset.id, el.getBoundingClientRect());
    return rects;
  }

  // Slide each card from where `snap` saw it to where it is now.
  function animate(snap) {
    if (reducedMotion()) return;
    for (const el of ui.table.querySelectorAll("[data-id]")) {
      const from = snap.get(el.dataset.id);
      if (!from) continue;
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      el.style.zIndex = "50";
      const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: MOVE_MS, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" });
      a.onfinish = () => { el.style.zIndex = ""; };
    }
  }

  // The points just scored, rising from the stack's top card.
  function popup(scored) {
    const top = ui.table.querySelector(".cs-stack [data-id]:last-of-type");
    if (!top) return;
    const total = scored.reduce((t, p) => t + p.points, 0);
    const node = h("div", { class: "cs-popup", "aria-hidden": "true", style: `left: ${top.offsetLeft}px; top: ${top.offsetTop + top.offsetHeight * STRIP}px` },
      h("b", {}, `+${total}`), h("span", {}, scored.map(scoringName).join(", ")));
    top.parentNode.append(node);
    if (reducedMotion()) {
      setTimeout(() => node.remove(), 1200);
      return;
    }
    node.animate([
      { opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(-8px)", offset: 0.15 },
      { opacity: 1, transform: "translateY(-14px)", offset: 0.75 }, { opacity: 0, transform: "translateY(-22px)" },
    ], { duration: 1300, delay: MOVE_MS * 0.6, easing: "ease-out", fill: "both" }).onfinish = () => node.remove();
  }

  function shake(el) {
    if (!el || reducedMotion()) return;
    el.animate([
      { transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" },
      { transform: "translateX(-3px)" }, { transform: "translateX(0)" },
    ], { duration: 260 });
  }

  // ---- rendering ----

  const face = (card, grey = false) => cardSvg(card, settings.cards, settings.suitColors, grey);
  const top = (r) => `top: ${r * STRIP * metrics.w * ASPECT}px`;

  function columnNode(c) {
    const col = s.columns[c];
    const node = h("div", { class: "cs-col" });
    if (!col.length) node.append(h("div", { class: "cs-slot" }));
    col.forEach((card, r) => {
      const attrs = { class: "cs-card", style: top(r), "data-id": card.id };
      if (r < col.length - 1) {
        node.append(h("div", { ...attrs, "aria-label": cardName(card) }, face(card, true)));
        return;
      }
      const fits = canPlay(s, c) || mustGo(s);
      node.append(h("button", {
        type: "button", ...attrs, "data-col": c,
        "aria-label": `Play the ${cardName(card)}${fits ? "" : " (over 31)"}`,
      }, face(card, !fits)));
    });
    return node;
  }

  function stackNode() {
    const going = mustGo(s);
    const node = h(going ? "button" : "div", {
      class: `cs-col cs-stack${going ? " go" : ""}`,
      "aria-label": going ? "No card fits: start a new stack" : `Stack, count ${count(s)}`,
      ...(going ? { type: "button" } : {}),
    });
    node.append(h("div", { class: "cs-slot" }, s.stack.length ? null : h("span", {}, "Stack")));
    s.stack.forEach((card, r) => node.append(h("div", { class: "cs-card", style: top(r), "data-id": card.id, "aria-label": cardName(card) }, face(card))));
    return node;
  }

  function renderBoard() {
    if (!metrics || !s) return;
    const { w, gap } = metrics;
    const t = ui.tableWrap.style;
    t.setProperty("--cs-w", `${w}px`);
    t.setProperty("--cs-gap", `${gap}px`);
    t.setProperty("--cs-h", `${ROWS * w * ASPECT}px`);
    ui.table.replaceChildren(...s.columns.map((_, c) => columnNode(c)), stackNode());
    const going = mustGo(s);
    ui.go.disabled = !going;
    ui.go.classList.toggle("primary", going);
    ui.undo.disabled = !history.length;
    ui.note.textContent = `Deal ${s.deal}`;
    ui.count.replaceChildren(h("small", {}, "Count"), String(count(s)));
    ui.count.classList.toggle("full", count(s) === LIMIT);
  }

  function render() {
    renderBoard();
    const left = s.columns.reduce((t, col) => t + col.length, 0);
    ui.score.value.replaceChildren(String(s.score), h("small", {}, ` / ${GOAL}`));
    ui.score.value.classList.toggle("won", isWon(s));
    ui.left.value.textContent = String(left);
    ui.wins.value.replaceChildren(String(settings.wins), h("small", {}, ` / ${settings.played}`));
    ui.best.value.textContent = settings.best === null ? "—" : String(settings.best);
    ui.track.style.setProperty("--cs-progress", String(Math.min(1, s.score / GOAL)));
    ui.track.classList.toggle("won", isWon(s));
    const scored = scoreStack(s.stack);
    for (const r of ui.scoring) {
      const p = scored.find(r.row.lit);
      r.node.classList.toggle("lit", !!p);
      r.label.textContent = p && r.row.run ? `Run of ${p.n}` : r.row.label;
      r.points.textContent = p && r.row.run ? `+${p.points}` : r.row.points;
    }
    const nodes = [];
    if (isOver(s)) {
      nodes.push(h("div", { class: "verdict" }, h("b", {}, isWon(s) ? `You win with ${s.score} points!` : `All cards played: ${s.score} points.`)));
    } else if (isWon(s)) {
      nodes.push(h("div", { class: "verdict" }, h("b", {}, "You win!")),
        h("div", { class: "scoreline" }, "Play on for a higher score."));
    } else if (mustGo(s)) {
      nodes.push(h("div", { class: "scoreline" }, "No card fits: start a new stack."));
    }
    ui.status.replaceChildren(...nodes);
  }

  // ---- layout: the largest cards that fit ----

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
    const gap = Math.round(Math.max(4, Math.min(12, availW / 60)));
    // Five columns, with a double gap before the stack.
    const byW = (availW - 5 * gap) / 5;
    const byH = (availH - BAR_PX - gap) / (ROWS * ASPECT);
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

  window.addEventListener("resize", fitTable);
  window.addEventListener("orientationchange", fitTable);
  wideQuery.addEventListener("change", fitTable);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitTable).observe(root);

  fitTable();
  start();

  return {
    get state() { return s; },
    tap,
    go: onGo,
    undo: onUndo,
    reset: start,
  };
}
