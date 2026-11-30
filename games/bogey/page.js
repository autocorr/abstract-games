// The Bogey: the page. Builds the usual game page layout (the table of
// columns and your hand on the left, the gutter with the turn card, Setup
// and Rules on the right) around the rules in rules.js. Undo takes back
// plays and discards within your turn, but never past the bogey's card or a
// draw, so it cannot show what comes next.

import {
  DECK_SIZE, HAND_SIZES, DEFAULT_HAND_SIZE, LEVELS, MAX_COLUMNS, cardName, cardText, discard, endTurn, levelFor,
  newGame, placeBogey, play, tableCount, targets,
} from "./rules.js";
import { CARD_STYLES, DEFAULT_CARD_STYLE, INDEX_STRIP, cardSvg } from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { otherGames } from "../../games.js";

const ID = "bogey";
const TITLE = "The Bogey";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 110;
const MAX_CARD_W = 110;
const LABEL_PX = 18;       // room under the hand row for its labels
const ACTIONS_PX = 54;     // the action buttons under the table
const MIN_COL_CARDS = 5;   // a column has room for this many cards at full step

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  const best = {};
  for (const n of HAND_SIZES) best[n] = Number.isFinite(stored.best?.[n]) ? stored.best[n] : null;
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    handSize: HAND_SIZES.includes(stored.handSize) ? stored.handSize : DEFAULT_HAND_SIZE,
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

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const where = (columns, col) => (col === columns.length ? "a new column" : `column ${col + 1}`);

// ---- mount ----

export function mountBogey(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = otherGames.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let selected = null;       // the hand index of the card you are placing
  let history = [];          // states before each play or discard this turn
  let message = "";
  let note = "";             // the bogey's turn, told on the board itself
  let fresh = 0;             // cards just drawn, at the end of the hand
  let newBest = false;
  let metrics = null;        // { layout, w, gap, maxColH, discardPile } from the last fit

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname + "other/" }, "← Other games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.table = h("div", { class: "bo-table" });
  ui.hand = h("div", { class: "bo-hand" });
  ui.actions = h("div", { class: "bo-actions" });
  ui.note = h("div", { class: "bo-note", "aria-live": "polite" });
  ui.tableWrap = h("div", { class: "board-wrap bo-wrap" }, ui.table, ui.hand, ui.note, ui.actions);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);

  const stat = (label) => {
    const value = h("span", { class: "bo-stat-value" });
    return { node: h("div", { class: "bo-stat" }, h("span", { class: "bo-stat-label" }, label), value), value };
  };
  ui.columns = stat("Columns");
  ui.deck = stat("Deck");
  ui.discard = stat("Discards");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "bo-stats" }, ui.columns.node, ui.deck.node, ui.discard.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Hand", HAND_SIZES.map((n) => ({ value: n, label: `${n} cards` })), settings.handSize,
      (v) => { settings.handSize = v; persist(); metrics = null; start(); fitTable(); }).node,
    choiceRow("Cards", Object.entries(CARD_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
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
  root.append(ui.page);

  // ---- play ----

  function start() {
    s = newGame(Math.random, { handSize: settings.handSize });
    selected = null;
    history = [];
    message = "";
    note = "";
    fresh = 0;
    newBest = false;
    render();
  }

  // The card being placed: the one selected from your hand, or the bogey's.
  function placing() {
    if (s.phase === "bogey") return s.bogey;
    if (s.phase === "play" && selected !== null) return s.hand[selected];
    return null;
  }

  function onHandCard(i) {
    if (s.phase !== "play") return;
    selected = selected === i ? null : i;
    note = "";
    fresh = 0;
    render();
  }

  function onColumn(col) {
    const card = placing();
    if (!card || !targets(s.columns, card).includes(col)) return;
    if (s.phase === "bogey") {
      message = `The bogey's ${cardText(card)} went to ${where(s.columns, col)}.`;
      const held = s.hand.length;
      placeBogey(s, col, Math.random);
      afterBogey(held);
      return;
    }
    note = "";
    fresh = 0;
    const before = structuredClone(s);
    message = `You played the ${cardText(card)} to ${where(s.columns, col)}.`;
    play(s, selected, col);
    history.push(before);
    selected = null;
    if (s.phase === "over") finish();
    render();
  }

  function onDiscard() {
    if (s.phase !== "play" || selected === null) return;
    const before = structuredClone(s);
    message = `You discarded the ${cardText(s.hand[selected])}.`;
    discard(s, selected);
    history.push(before);
    note = "";
    fresh = 0;
    selected = null;
    render();
  }

  function onUndo() {
    if (!history.length || s.phase !== "play") return;
    s = history.pop();
    selected = null;
    note = "";
    fresh = 0;
    message = "Took back your last card.";
    render();
  }

  function onEndTurn() {
    if (s.phase !== "play") return;
    selected = null;
    history = [];
    const result = endTurn(s, Math.random);
    fresh = 0;
    if (result === "skip") {
      message = "The deck and the discards are empty, so the bogey skips its turn.";
      note = message;
    } else if (result === "lost") {
      message = `The bogey turned up the ${cardText(s.bogey)}, and it has nowhere to go.`;
      note = message;
      finish();
    } else {
      const t = targets(s.columns, s.bogey);
      if (t.length === 1) {
        message = `The bogey's ${cardText(s.bogey)} went to ${where(s.columns, t[0])}, its only place.`;
        const held = s.hand.length;
        placeBogey(s, t[0], Math.random);
        afterBogey(held);
        return;
      }
      message = "";
      note = `The bogey turned up the ${cardText(s.bogey)}. Click a highlighted column for it.`;
    }
    render();
  }

  // After the bogey's card is placed: the game is won, or you have drawn
  // back up for your next turn.
  function afterBogey(held) {
    if (s.phase === "over") {
      finish();
      note = "";
    } else {
      fresh = s.hand.length - held;
      const drew = fresh ? ` You drew ${plural(fresh, "card")}.` : s.hand.length < s.handSize ? " There were no cards to draw." : "";
      note = message + drew;
    }
    render();
  }

  function finish() {
    if (!s.won) return;
    const best = settings.best[s.handSize];
    newBest = best === null || s.columns.length < best;
    if (newBest) {
      settings.best[s.handSize] = s.columns.length;
      persist();
    }
  }

  // ---- rendering ----

  function cardButton(card, { onclick, disabled, selected: sel, label, extra = "" }) {
    return h("button", {
      type: "button", class: `bo-card${sel ? " selected" : ""}${extra}`, disabled, "aria-label": label,
      "aria-pressed": sel ? "true" : null, onclick,
    }, cardSvg(card, settings.cards));
  }

  function columnNode(i, colH) {
    const m = metrics;
    const col = s.columns[i];
    const card = placing();
    const isTarget = !!card && targets(s.columns, card).includes(i);
    if (!col) {
      const level = LEVELS.find((l) => l.columns === i + 1);
      const label = level ? h("span", { class: "bo-level" }, level.name) : null;
      if (isTarget) {
        return h("button", {
          type: "button", class: "bo-col bo-empty target", "aria-label": `Start column ${i + 1} with the ${cardName(card)}`,
          onclick: () => onColumn(i),
        }, label);
      }
      return h("div", { class: "bo-col bo-empty" }, label);
    }
    const cardH = m.w * 1.4;
    const step = col.length > 1 ? Math.min(cardH * INDEX_STRIP, (colH - cardH) / (col.length - 1)) : 0;
    const cards = col.map((c, j) => h("div", { class: "bo-in-col", style: `top: ${j * step}px` }, cardSvg(c, settings.cards)));
    const label = `Column ${i + 1}: ${col.map(cardText).join(" ")}`;
    const style = `height: ${cardH + (col.length - 1) * step}px`;
    if (isTarget) {
      return h("button", {
        type: "button", class: "bo-col target", style, "aria-label": `${label}. Play the ${cardName(card)} here.`,
        onclick: () => onColumn(i),
      }, ...cards);
    }
    return h("div", { class: "bo-col", style, "aria-label": label }, ...cards);
  }

  function pile(label, count, { card = null, onclick = null, target = false } = {}) {
    const slot = h("div", { class: `bo-slot bo-pile${count > 1 ? " deep" : ""}${count || card ? "" : " empty"}` });
    if (card) {
      slot.append(h("div", { class: "bo-card bogey", "aria-label": `The bogey's card: ${cardName(card)}` }, cardSvg(card, settings.cards)));
    } else if (count) {
      const inner = cardSvg(null);
      if (onclick) {
        slot.append(h("button", { type: "button", class: `bo-card${target ? " target" : ""}`, disabled: !target, "aria-label": `${label}: ${plural(count, "card")}`, onclick }, inner));
      } else {
        slot.append(inner);
      }
      slot.append(h("span", { class: "bo-count" }, String(count)));
    } else if (onclick && target) {
      slot.append(h("button", { type: "button", class: "bo-card bo-drop target", "aria-label": label, onclick }));
    }
    slot.append(h("span", { class: "bo-label" }, card ? "Bogey" : label));
    return slot;
  }

  function renderBoard() {
    if (!metrics) return;
    const m = metrics;
    // Columns have room for five cards at full step, more as they grow,
    // squeezing their cards together beyond the height there is.
    const cardH = m.w * 1.4;
    const longest = Math.max(MIN_COL_CARDS, ...s.columns.map((col) => col.length));
    const colH = Math.floor(Math.min(m.maxColH, cardH * (1 + (longest - 1) * INDEX_STRIP)));
    ui.table.replaceChildren(...Array.from({ length: MAX_COLUMNS }, (_, i) => columnNode(i, colH)));
    const t = ui.tableWrap.style;
    t.setProperty("--bo-card-w", `${m.w}px`);
    t.setProperty("--bo-col-h", `${colH}px`);
    t.setProperty("--bo-gap", `${m.gap}px`);
    t.setProperty("--bo-cols", m.layout === "wide" ? "12" : "6");

    const hand = [];
    for (let i = 0; i < s.handSize; i++) {
      const card = s.hand[i];
      if (!card) {
        hand.push(h("div", { class: "bo-slot empty" }));
        continue;
      }
      hand.push(h("div", { class: "bo-slot" }, cardButton(card, {
        onclick: () => onHandCard(i), disabled: s.phase !== "play", selected: selected === i,
        label: cardName(card), extra: i >= s.hand.length - fresh ? " fresh" : "",
      })));
    }
    const deck = pile("Deck", s.deck.length, { card: s.phase === "bogey" || (s.phase === "over" && !s.won) ? s.bogey : null });
    const parts = [deck, h("div", { class: "bo-hand-cards" }, ...hand)];
    if (m.discardPile) {
      parts.push(pile("Discard", s.discard.length, { onclick: onDiscard, target: s.phase === "play" && selected !== null }));
    }
    ui.hand.replaceChildren(...parts);
    ui.tableWrap.classList.toggle("finished", s.phase === "over");
    ui.tableWrap.classList.toggle("bogey-turn", s.phase === "bogey");
  }

  function renderActions() {
    const buttons = [];
    if (s.phase === "play") {
      if (selected !== null) {
        buttons.push(h("button", { class: "btn", onclick: onDiscard }, `Discard the ${cardText(s.hand[selected])}`));
      }
      buttons.push(
        h("button", { class: "btn", disabled: !history.length, onclick: onUndo }, "Undo"),
        h("button", { class: "btn primary", onclick: onEndTurn }, "End turn"));
    }
    ui.actions.replaceChildren(...buttons);
    ui.note.textContent = note;
    ui.note.hidden = !note;
  }

  function render() {
    renderBoard();
    renderActions();
    const n = s.columns.length;
    const level = levelFor(n);
    ui.columns.value.replaceChildren(String(n), h("small", {}, ` / ${MAX_COLUMNS}`));
    ui.columns.node.title = level && n ? `${level.name} so far` : "";
    ui.deck.value.textContent = String(s.deck.length);
    ui.discard.value.textContent = String(s.discard.length);
    const best = settings.best[s.handSize];
    ui.best.value.textContent = best === null ? "—" : String(best);
    ui.best.node.title = `Fewest columns in a win with a hand of ${s.handSize}`;
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
  }

  function statusNodes() {
    const msg = message ? h("span", {}, message) : null;
    if (s.phase === "over") {
      const best = settings.best[s.handSize];
      if (s.won) {
        const n = s.columns.length;
        return [
          msg,
          h("div", { class: "verdict" }, h("b", {}, `You win in ${plural(n, "column")}: ${levelFor(n).name}!`)),
          h("div", { class: "scoreline" }, newBest ? "A new best!" : `Best: ${plural(best, "column")}.`),
        ];
      }
      return [
        msg,
        h("div", { class: "verdict" }, h("b", {}, "You lose.")),
        h("div", { class: "scoreline" }, `${tableCount(s)} of ${DECK_SIZE} cards are on the table.`),
      ];
    }
    let task;
    if (s.phase === "bogey") {
      task = `Choose where the bogey's ${cardText(s.bogey)} goes.`;
    } else if (selected !== null) {
      const card = s.hand[selected];
      task = targets(s.columns, card).length
        ? `Play the ${cardText(card)} to a highlighted column, or discard it.`
        : `The ${cardText(card)} has nowhere to go: discard it or hold it.`;
    } else {
      task = "Play, discard or hold your cards, then end your turn.";
    }
    return [msg, h("div", { class: "scoreline" }, task)];
  }

  // ---- layout: the largest cards that fit, in twelve columns or six ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  // The card width, column height and layout that fit: "wide" (the twelve
  // columns in one row) or "narrow" (two rows of six).
  function measure() {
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
    if (availW <= 0 || availH <= 0) return null;
    const gap = Math.max(4, Math.min(12, availW / 80));
    const colFactor = 1.4 * (1 + (MIN_COL_CARDS - 1) * INDEX_STRIP);
    // Height: `rows` rows of columns, the hand row with its labels, the buttons.
    const fit = (cols, rows) => {
      const byW = (availW - (cols - 1) * gap) / cols;
      const byH = (availH - ACTIONS_PX - LABEL_PX - rows * gap) / (rows * colFactor + 1.4);
      return Math.min(byW, byH);
    };
    const twelve = fit(12, 1);
    const six = fit(6, 2);
    // Prefer one row unless two make the cards clearly larger.
    const layout = six > twelve * 1.15 ? "narrow" : "wide";
    const rows = layout === "wide" ? 1 : 2;
    const w = Math.floor(Math.max(30, Math.min(MAX_CARD_W, layout === "wide" ? twelve : six)));
    const cardH = w * 1.4;
    // Columns may take the height left over, up to room for thirteen cards.
    const spare = (availH - ACTIONS_PX - LABEL_PX - rows * gap - cardH) / rows;
    const maxColH = Math.max(cardH * (1 + (MIN_COL_CARDS - 1) * INDEX_STRIP), Math.min(spare, cardH * (1 + 12 * INDEX_STRIP)));
    // The discard pile joins the deck and your hand when the row has room.
    const slots = s ? s.handSize + 2 : settings.handSize + 2;
    const discardPile = slots * w + (slots + 1) * gap <= availW;
    return { layout, w, gap, maxColH, discardPile };
  }

  function fitTable() {
    const m = measure();
    if (!m) return;
    if (metrics && m.layout === metrics.layout && m.w === metrics.w && m.maxColH === metrics.maxColH && m.gap === metrics.gap
      && m.discardPile === metrics.discardPile) return;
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
    select: onHandCard,
    column: onColumn,
    discard: onDiscard,
    endTurn: onEndTurn,
    undo: onUndo,
    reset: start,
  };
}
