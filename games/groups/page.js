// Groups: the page. Builds the usual game page layout (the table of cards
// on the left, the gutter with the turn card, Setup and Rules on the right)
// around the rules in rules.js, and keeps the clock: it runs while the
// cards are in view, stops while paused or while the page is hidden, and
// stops for good when no group is left.

import { DECKS, FEATURES, TABLE_SIZE, dealMore, feature, isGroup, isOver, newGame, pick } from "./rules.js";
import { SCHEMES, DEFAULT_SCHEME, MIDDLE_FILLS, DEFAULT_MIDDLE, cardSvg } from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { otherGames } from "../../games.js";

const ID = "groups";
const TITLE = "Groups";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 110;
const MAX_CARD_W = 210;
const FOUND_MS = 380;    // how long a found group shows before it is taken
const WRONG_MS = 520;    // how long a wrong pick shakes before it clears

// ---- settings: deck, auto-deal, scheme, middle fill and best times (per deck and
// auto-deal), saved in localStorage ----

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  return {
    deck: stored.deck in DECKS ? stored.deck : "full",
    autoDeal: stored.autoDeal === "on" ? "on" : "off",
    scheme: stored.scheme in SCHEMES ? stored.scheme : DEFAULT_SCHEME,
    middle: stored.middle in MIDDLE_FILLS ? stored.middle : DEFAULT_MIDDLE,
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

// m:ss, or h:mm:ss past an hour; with tenths when `tenths`.
export function formatTime(ms, tenths = false) {
  const total = Math.max(0, ms) / 1000;
  const s = Math.floor(total);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  const t = tenths ? `.${Math.floor((total * 10) % 10)}` : "";
  return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}${t}` : `${mm}:${ss}${t}`;
}

const FEATURE_NAMES = { count: "numbers", shape: "shapes", fill: "fills", color: "colors" };

// Why three cards are not a group: the features that are neither all the
// same nor all different.
function whyNot(cards) {
  const bad = FEATURES.filter((_, f) => new Set(cards.map((c) => feature(c, f))).size === 2).map((n) => FEATURE_NAMES[n]);
  const list = bad.length > 1 ? `${bad.slice(0, -1).join(", ")} and ${bad[bad.length - 1]}` : bad[0];
  return `Not a group: the ${list} are neither all the same nor all different.`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- mount ----

export function mountGroups(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = otherGames.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let selected = [];         // slots picked so far
  let busy = false;          // a found or wrong pick is showing
  let elapsed = 0;           // ms on the clock before the current run
  let runningSince = null;   // performance.now() when the clock last started
  let paused = false;
  let finished = false;
  let message = "";
  let newBest = false;
  let timers = [];

  const clock = () => elapsed + (runningSince === null ? 0 : performance.now() - runningSince);
  const startClock = () => { if (runningSince === null && !paused && !finished && !document.hidden) runningSince = performance.now(); };
  const stopClock = () => { if (runningSince !== null) { elapsed += performance.now() - runningSince; runningSince = null; } };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname + "other/" }, "← Other games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.table = h("div", { class: "g-table", role: "group", "aria-label": "Cards on the table" });
  ui.resume = h("button", { class: "btn primary", onclick: () => setPaused(false) }, "Resume");
  ui.pauseCover = h("div", { class: "g-cover", hidden: true }, h("p", {}, "Paused"), ui.resume);
  ui.tableWrap = h("div", { class: "board-wrap g-wrap" }, ui.table, ui.pauseCover);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);

  const stat = (label) => {
    const value = h("span", { class: "g-stat-value" });
    return { node: h("div", { class: "g-stat" }, h("span", { class: "g-stat-label" }, label), value), value };
  };
  ui.time = stat("Time");
  ui.found = stat("Groups");
  ui.wrong = stat("Wrong");
  ui.deck = stat("Deck");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.pause = h("button", { class: "btn", onclick: () => setPaused(!paused) }, "Pause");
  // Without auto-deal: claim there is no group and deal three more.
  ui.deal = h("button", { class: "btn", onclick: onDeal }, "Deal three");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "g-stats" }, ui.time.node, ui.found.node, ui.wrong.node, ui.deck.node),
    ui.status,
    h("div", { class: "turn-buttons" }, ui.deal, ui.pause, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Deck", Object.entries(DECKS).map(([value, d]) => ({ value, label: d.name })), settings.deck,
      (v) => { settings.deck = v; persist(); start(); }).node,
    choiceRow("Auto-deal", [{ value: "on", label: "On" }, { value: "off", label: "Off" }], settings.autoDeal,
      (v) => { settings.autoDeal = v; persist(); start(); }).node,
    choiceRow("Colors", Object.entries(SCHEMES).map(([value, sc]) => ({ value, label: sc.name })), settings.scheme,
      (v) => { settings.scheme = v; persist(); renderTable(); }).node,
    choiceRow("Middle fill", Object.entries(MIDDLE_FILLS).map(([value, label]) => ({ value, label })), settings.middle,
      (v) => { settings.middle = v; persist(); renderTable(); }).node,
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
    for (const t of timers) clearTimeout(t);
    timers = [];
    s = newGame(settings.deck, Math.random, { autoDeal: settings.autoDeal === "on" });
    selected = [];
    busy = false;
    elapsed = 0;
    runningSince = null;
    paused = false;
    finished = false;
    newBest = false;
    message = s.extra ? extraText(s.extra) : "";
    startClock();
    renderTable();
    render();
  }

  const extraText = (n) => `No group on the table, so ${n === 3 ? "three" : n} more cards were dealt.`;

  function onCard(slot) {
    if (busy || paused || finished) return;
    const at = selected.indexOf(slot);
    if (at >= 0) selected.splice(at, 1);
    else selected.push(slot);
    if (selected.length < 3) {
      renderSelection();
      return;
    }
    const slots = selected.slice();
    const cards = slots.map((i) => s.table[i]);
    busy = true;
    renderSelection();
    if (isGroup(...cards)) {
      mark(slots, "found");
      later(() => {
        const { extra } = pick(s, slots);
        selected = [];
        busy = false;
        message = extra ? extraText(extra) : "";
        if (isOver(s)) finish();
        renderTable();
        render();
      }, FOUND_MS);
    } else {
      pick(s, slots);   // counts the wrong guess
      message = whyNot(cards);
      mark(slots, "wrong");
      render();
      later(() => {
        selected = [];
        busy = false;
        renderTable();
      }, WRONG_MS);
    }
  }

  // Best times are kept per deck, and apart for dealing by hand.
  const bestKey = () => s.deckKind + (s.autoDeal ? "" : "-manual");

  function onDeal() {
    if (busy || paused || finished || s.autoDeal || !s.deck.length) return;
    const { ok } = dealMore(s);
    message = ok ? "No group indeed, so three more cards were dealt." : "There is a group on the table: that counts as a wrong guess.";
    if (ok) {
      if (isOver(s)) finish();
      renderTable();
    }
    render();
  }

  function finish() {
    stopClock();
    finished = true;
    const time = Math.round(elapsed);
    const best = settings.best[bestKey()];
    newBest = !best || time < best.time;
    if (newBest) {
      settings.best[bestKey()] = { time, wrong: s.wrong };
      persist();
    }
  }

  function setPaused(on) {
    if (finished || paused === on) return;
    paused = on;
    if (on) stopClock();
    else startClock();
    render();
  }

  // ---- rendering ----

  function mark(slots, cls) {
    for (const i of slots) ui.table.children[i]?.classList.add(cls);
  }

  function renderSelection() {
    [...ui.table.children].forEach((node, i) => {
      const on = selected.includes(i);
      node.classList.toggle("selected", on);
      node.setAttribute("aria-pressed", String(on));
    });
  }

  function renderTable() {
    const scheme = SCHEMES[settings.scheme];
    ui.table.replaceChildren(...s.table.map((card, i) => h("button", {
      type: "button", class: "g-card", "aria-pressed": "false", "aria-label": cardName(card),
      onclick: () => onCard(i),
    }, cardSvg(card, scheme, settings.middle))));
    renderSelection();
    fitTable();
  }

  function cardName(card) {
    const count = feature(card, 0) + 1;
    const shape = ["circle", "triangle", "square"][feature(card, 1)];
    const fill = ["solid", settings.middle === "half" ? "half-filled" : "hatched", "open"][feature(card, 2)];
    const color = SCHEMES[settings.scheme].colorNames[feature(card, 3)];
    return `${count} ${fill} ${color} ${shape}${count > 1 ? "s" : ""}`;
  }

  function render() {
    ui.found.value.textContent = String(s.found.length);
    ui.wrong.value.textContent = String(s.wrong);
    ui.deck.value.textContent = String(s.deck.length);
    renderClock();
    ui.pause.textContent = paused ? "Resume" : "Pause";
    ui.pause.disabled = finished;
    ui.deal.hidden = s.autoDeal;
    ui.deal.disabled = finished || paused || !s.deck.length;
    ui.tableWrap.classList.toggle("paused", paused);
    ui.pauseCover.hidden = !paused;
    ui.tableWrap.classList.toggle("finished", finished);
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
  }

  function statusNodes() {
    if (finished) {
      const best = settings.best[bestKey()];
      const left = s.table.length;
      return [
        h("div", { class: "verdict" }, h("b", {}, `Done in ${formatTime(elapsed, true)}`)),
        h("div", { class: "scoreline" },
          `${plural(s.found.length, "group")} found, ${plural(s.wrong, "wrong guess", "wrong guesses")}` +
          (left ? `; no group among the last ${plural(left, "card")}.` : ".")),
        h("div", { class: "scoreline" }, newBest ? "A new best time with these settings!" : `Best time with these settings: ${formatTime(best.time, true)}.`),
      ];
    }
    if (paused) return [h("span", {}, "Paused. The cards are hidden until you resume.")];
    const best = settings.best[bestKey()];
    return [
      h("span", {}, message || (s.autoDeal ? "Pick three cards that form a group." : "Pick three cards that form a group, or deal three more if there is none.")),
      best ? h("div", { class: "scoreline" }, `Best time with these settings: ${formatTime(best.time, true)}.`) : null,
    ];
  }

  function renderClock() {
    ui.time.value.textContent = finished ? formatTime(elapsed, true) : formatTime(clock());
  }

  function tick() {
    if (runningSince !== null) renderClock();
  }
  setInterval(tick, 250);

  // The clock stops while the page is hidden (and the cards are covered on
  // the way back, so time spent away cannot be used to look).
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (!finished && !paused) setPaused(true);
      stopClock();
    } else {
      startClock();
    }
  });

  // ---- layout: the largest cards that fit, in three rows or three columns ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  function fitTable() {
    if (!s) return;
    const wide = wideQuery.matches;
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
    if (availW <= 0 || availH <= 0) return;

    const gap = Math.max(6, Math.min(12, availW / 60));
    const lines = Math.max(TABLE_SIZE, s.table.length) / 3;   // keep room for twelve
    const cardW = (cols, rows) => Math.min((availW - (cols - 1) * gap) / cols, ((availH - (rows - 1) * gap) / rows) * 1.5);
    const inRows = cardW(lines, 3);      // three rows, columns of three
    const inCols = cardW(3, lines);      // three columns, rows of three
    const byRows = inRows >= inCols;
    const w = Math.floor(Math.min(MAX_CARD_W, byRows ? inRows : inCols));
    ui.table.classList.toggle("by-rows", byRows);
    ui.table.style.setProperty("--g-card-w", `${w}px`);
    ui.table.style.setProperty("--g-gap", `${gap}px`);
    ui.table.style.setProperty("--g-lines", String(Math.ceil(s.table.length / 3)));
  }

  window.addEventListener("resize", fitTable);
  window.addEventListener("orientationchange", fitTable);
  wideQuery.addEventListener("change", fitTable);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitTable).observe(root);

  start();

  return {
    get state() { return s; },
    get time() { return clock(); },
    pick: (slots) => { selected = []; for (const i of slots) onCard(i); },
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    reset: start,
  };
}
