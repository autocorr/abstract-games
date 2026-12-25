// Adaman: the page. Builds the usual game page layout (the palace, the
// capital and the resources on the left, the gutter with the turn card and
// Rules on the right) around the rules in rules.js.
//
// Tap a card in the palace or the capital to aim at it, tap the resources to
// spend, and press Control (or tap the target again). Resources may be picked
// first; the targets they already control are then marked. Undo takes back a
// play only while the deck is empty, so it never shows what comes next.
//
// A game's result counts once, when it first ends; undoing a loss and then
// ending the game otherwise replaces it.

import {
  PALACE_MAX, PERSONALITIES, ROW, canControl, control, dealPlayable, pays, score, total, usable,
} from "./rules.js";
import { cardName, isPersonality, shareSuit, theCard } from "../../common/decktet/deck.js";
import { cardSvg, illustrationUrl, preloadArt } from "../../common/decktet/faces.js";
import { cardRects, shake, slideCards } from "../../common/cards/table.js";
import { h, readStored, writeStored } from "../../common/ui/dom.js";
import { gamePage, plural } from "../../common/ui/page.js";
import { isDark, onThemeChange } from "../../common/theme.js";

const ID = "adaman";
const TITLE = "Adaman";
const STORAGE_KEY = `abstract-games:${ID}`;
const NARROW_RESERVE_PX = 110;
const MAX_CARD_W = 150;
const MIN_CARD_W = 36;
const LABEL_PX = 20;      // the label over each row
const ACTIONS_PX = 54;    // the buttons under the table
const MOVE_MS = 260;

const capitalize = (str) => str[0].toUpperCase() + str.slice(1);

function loadStats() {
  const stored = readStored(STORAGE_KEY);
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { played: count(stored.played), wins: count(stored.wins), best: Number.isFinite(stored.best) ? stored.best : null };
}

// ---- mount ----

export function mountAdaman(root = document.body) {
  let stats = loadStats();
  const art = preloadArt();  // held, so the pictures stay loaded

  let s = null;              // the rules state
  let target = null;         // the card aimed at
  let picked = new Set();    // the resources chosen to spend
  let history = [];          // states before each play that dealt nothing
  let statsBefore = null;    // the stats before this game counted
  let message = "";
  let newBest = false;

  // ---- DOM ----
  const ui = {};
  const row = (label, cls) => {
    const count = h("span", { class: "ad-row-count" });
    const cards = h("div", { class: `ad-row ${cls}` });
    return { node: h("section", { class: "ad-line", "aria-label": label }, h("div", { class: "ad-label" }, h("span", {}, label), count), cards), cards, count };
  };
  ui.palace = row("Palace", "ad-palace");
  ui.capital = row("Capital", "ad-capital");
  ui.resources = row("Resources", "ad-resources");
  ui.actions = h("div", { class: "ad-actions" });
  ui.tableWrap = h("div", { class: "board-wrap ad-wrap" }, ui.palace.node, ui.capital.node, ui.resources.node, ui.actions);

  const stat = (label) => {
    const value = h("span", { class: "ad-stat-value" });
    return { node: h("div", { class: "ad-stat" }, h("span", { class: "ad-stat-label" }, label), value), value };
  };
  ui.deck = stat("Deck");
  ui.score = stat("Score");
  ui.best = stat("Best");
  ui.wins = stat("Wins");
  ui.people = h("div", { class: "ad-people", role: "list", "aria-label": "Personalities controlled" });
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "ad-stats" }, ui.deck.node, ui.score.node, ui.best.node, ui.wins.node),
    ui.people,
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const frame = gamePage({ id: ID, title: TITLE, root, board: ui.tableWrap, turnCard: ui.turnCard });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start() {
    s = dealPlayable();
    target = null;
    picked = new Set();
    history = [];
    statsBefore = null;
    message = "";
    newBest = false;
    render();
  }

  const pickedCards = () => s.resources.filter((c) => c && picked.has(c));
  const ready = () => target !== null && pays(target, pickedCards());

  function onTarget(card) {
    if (s.result) return;
    if (target === card) {
      if (ready()) { play(); return; }
      target = null;
    } else {
      target = card;
      // Resources that cannot be spent on it are put back.
      for (const c of picked) if (!shareSuit(c, card)) picked.delete(c);
    }
    message = "";
    render();
  }

  function onResource(card) {
    if (s.result) return;
    if (target && !shareSuit(card, target)) {
      shake(ui.resources.cards.querySelectorAll(`[data-id="${card.id}"]`));
      return;
    }
    if (!picked.delete(card)) picked.add(card);
    message = "";
    render();
  }

  function play() {
    const before = copyState(s);
    const spent = pickedCards();
    const taken = target;
    const inPalace = s.palace.length;
    const dealt = control(s, taken, spent);
    target = null;
    picked = new Set();
    history = dealt === 0 && s.result !== "win" ? [...history, before] : [];
    const came = s.palace.length - inPalace + (before.palace.includes(taken) ? 1 : 0);
    message = `${capitalize(theCard(taken))} ${isPersonality(taken) ? "is under your control." : "joins your resources."}`
      + (came > 0 ? ` ${capitalize(plural(came, "personality", "personalities"))} came to the palace.` : "");
    if (s.result) finish();
    render(true);
  }

  // The cards are shared, not copied, so states can be compared by card.
  function copyState(state) {
    return Object.fromEntries(Object.entries(state).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v]));
  }

  function onUndo() {
    if (!history.length) return;
    s = history.pop();
    target = null;
    picked = new Set();
    message = "Took back the last play.";
    render(true);
  }

  function finish() {
    statsBefore ??= stats;
    const sc = score(s);
    newBest = sc > (statsBefore.best ?? 0);
    stats = {
      played: statsBefore.played + 1,
      wins: statsBefore.wins + (s.result === "win" ? 1 : 0),
      best: newBest ? sc : statsBefore.best ?? sc,
    };
    writeStored(STORAGE_KEY, stats);
  }

  // ---- rendering ----

  const emptySlot = () => h("div", { class: "ad-slot ad-empty" });

  function cardButton(card, { cls = "", pressed, label, onclick }) {
    return h("div", { class: "ad-slot" }, h("button", {
      type: "button", class: `ad-card${cls}`, "data-id": card.id, disabled: s.result !== null,
      "aria-label": `${cardName(card)}${isPersonality(card) ? ", a personality" : ""}${label}`,
      "aria-pressed": String(pressed), onclick,
    }, cardSvg(card, { cls: "ad-face", band: true, dark: isDark() })));
  }

  function targetCard(card) {
    const aimed = target === card;
    // Marked: what the picked resources control now. Faded: out of reach.
    const marked = !target && picked.size > 0 && pays(card, pickedCards());
    const beyond = !s.result && !canControl(s, card);
    return cardButton(card, {
      cls: `${aimed ? " selected" : ""}${marked ? " marked" : ""}${beyond ? " beyond" : ""}`,
      pressed: aimed, label: beyond ? ", beyond your resources" : "", onclick: () => onTarget(card),
    });
  }

  function resourceCard(card) {
    const chosen = picked.has(card);
    const useless = target !== null && !shareSuit(card, target);
    return cardButton(card, {
      cls: `${chosen ? " selected" : ""}${useless ? " beyond" : ""}`,
      pressed: chosen, label: useless ? ", shares no suit" : "", onclick: () => onResource(card),
    });
  }

  function renderTable() {
    const palace = s.palace.map(targetCard);
    while (palace.length < PALACE_MAX) palace.push(emptySlot());
    ui.palace.cards.replaceChildren(...palace);
    ui.palace.cards.classList.toggle("crowded", s.palace.length > PALACE_MAX);
    ui.palace.count.textContent = `${s.palace.length} of ${PALACE_MAX}`;
    ui.palace.count.classList.toggle("ad-warn", s.palace.length >= PALACE_MAX);
    ui.capital.cards.replaceChildren(...s.capital.map((c) => (c ? targetCard(c) : emptySlot())));
    ui.resources.cards.replaceChildren(...s.resources.map((c) => (c ? resourceCard(c) : emptySlot())));
    ui.tableWrap.classList.toggle("finished", s.result !== null);
  }

  function renderActions() {
    const buttons = [];
    if (s.result) {
      buttons.push(h("button", { class: "btn primary", onclick: () => start() }, "New game"));
    } else {
      const sum = total(pickedCards());
      buttons.push(h("button", { class: "btn primary", disabled: !ready(), onclick: play },
        target ? `Control ${theCard(target)} (${sum} of ${target.rank})` : picked.size ? `${sum} to spend` : "Control"));
    }
    if (history.length || (!s.result && !s.deck.length)) {
      buttons.push(h("button", { class: "btn", disabled: !history.length, onclick: onUndo }, "Undo"));
    }
    ui.actions.replaceChildren(...buttons);
  }

  function renderPeople() {
    ui.people.replaceChildren(...PERSONALITIES.map((c) => {
      const held = s.controlled.includes(c);
      return h("span", {
        class: `ad-person${held ? " held" : ""}`, role: "listitem", title: cardName(c),
        "aria-label": `${c.name}: ${held ? "controlled" : "not controlled"}`,
        style: `background-image: url("${illustrationUrl(c)}")`,
      });
    }));
  }

  // Draw everything; with `animate`, slide the cards that moved and fade in
  // the new ones.
  function render(animate = false) {
    const rects = animate ? cardRects(ui.tableWrap) : null;
    const focused = document.activeElement?.dataset?.id;
    renderTable();
    renderActions();
    renderPeople();
    ui.deck.value.textContent = String(s.deck.length);
    ui.score.value.textContent = String(score(s));
    ui.best.value.textContent = stats.best === null ? "—" : String(stats.best);
    ui.wins.value.replaceChildren(String(stats.wins), h("small", {}, ` / ${stats.played}`));
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
    fitTable();
    // The buttons are new: give a keyboard its place back.
    if (focused) ui.tableWrap.querySelector(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
    if (!rects) return;
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) el.classList.toggle("dealt", !rects.has(el.dataset.id));
    slideCards(ui.tableWrap, rects, { duration: MOVE_MS });
  }

  function statusNodes() {
    const said = message ? h("span", {}, message) : null;
    if (s.result) {
      const left = PERSONALITIES.length - s.controlled.length;
      const verdict = {
        win: "Everyone who matters is under your control. You win!",
        stuck: `You have no move left, with ${plural(left, "personality", "personalities")} still free. You lose.`,
        exposed: "A sixth personality came to the palace and your plot is discovered. You lose!",
      }[s.result];
      return [
        said,
        h("div", { class: "verdict" }, h("b", {}, verdict)),
        h("div", { class: "scoreline" }, `Score: ${score(s)}. ${newBest ? "A new best score!" : `Best score: ${stats.best}.`}`),
      ];
    }
    let task;
    if (target) {
      const most = total(usable(s, target));
      if (most < target.rank) task = `Your resources can spend only ${most} of the ${target.rank} that ${theCard(target)} needs.`;
      else if (ready()) task = `Control ${theCard(target)}, or change the cards you spend.`;
      else task = `Choose resources worth ${target.rank} or more to control ${theCard(target)}.`;
    } else if (picked.size) {
      task = "Choose a card in the palace or the capital to spend them on.";
    } else {
      task = "Choose a card in the palace or the capital to control.";
    }
    return [said, h("div", { class: "scoreline" }, task)];
  }

  // ---- layout: the largest cards that fit three rows of five ----

  function fitTable() {
    const { w: availW, h: availH } = frame.room(ui.tableWrap, { reserve: NARROW_RESERVE_PX, frameless: true });
    if (availW <= 0 || availH <= 0) return;
    const gap = Math.round(Math.max(5, Math.min(14, availW / 60)));
    const byWidth = (availW - (ROW - 1) * gap) / ROW;
    const byHeight = (availH - ACTIONS_PX - 3 * (LABEL_PX + gap)) / (3 * 1.4);
    // On a narrow page the cards take the width; the page scrolls if need be.
    const fit = frame.wideQuery.matches ? Math.min(byWidth, byHeight) : byWidth;
    const w = Math.floor(Math.max(MIN_CARD_W, Math.min(MAX_CARD_W, fit)));
    ui.tableWrap.style.setProperty("--ad-w", `${w}px`);
    ui.tableWrap.style.setProperty("--ad-gap", `${gap}px`);
  }

  frame.onResize(fitTable);

  // The cards are drawn for the theme; ad-dark tunes the page's own styles.
  const followTheme = () => root.classList.toggle("ad-dark", isDark());
  followTheme();
  onThemeChange(() => { followTheme(); render(); });

  start();

  return {
    get state() { return s; },
    // Start from the state `next` (for trying out positions).
    load(next) { start(); s = next; render(); },
    undo: onUndo,
    reset: start,
    art,
  };
}
