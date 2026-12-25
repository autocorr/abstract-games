// Aucteraden: the page. Builds the usual game page layout (the market, the
// suits and the tableau on the left, the gutter with the score card and
// Rules on the right) around the rules in rules.js.
//
// Tap a card in the market, then a space, to try it there: the scores show
// what it would do. Pick the chips to pay with if there is a choice, and
// press Place (or tap the card again). Tap a suit to mark its longest chain.
// Undo takes back a turn only if it dealt no cards, so it never shows what
// comes next.
//
// The tableau has no fixed edges until it is four wide and four high. It is
// shown in a four by four frame, which slides over it as it grows; a space
// just outside the frame shows as a narrow strip along the edge.
//
// A game's result counts once, when it first ends; undoing the end and then
// ending the game otherwise replaces it.

import {
  CHIPS, DISCARD_PENALTY, GREAT_WIN, MARKET, SIZE, WIN, bounds, buy, canBuy, canPlace, copyState, discardMarket,
  newGame, payable, preview, price, score, spots,
} from "./rules.js";
import { SUIT_NAMES, SUITS, cardName, theCard } from "../../common/decktet/deck.js";
import { cardSvg, preloadArt, suitUrl } from "../../common/decktet/faces.js";
import { cardRects, shake, slideCards } from "../../common/cards/table.js";
import { h, readStored, writeStored } from "../../common/ui/dom.js";
import { gamePage, plural } from "../../common/ui/page.js";
import { isDark, onThemeChange } from "../../common/theme.js";

const ID = "aucteraden";
const TITLE = "Aucteraden";
const STORAGE_KEY = `abstract-games:${ID}`;
const NARROW_RESERVE_PX = 16;
const MAX_CARD_W = 150;
const MIN_CARD_W = 36;
const MIN_WIDE_CARD_W = 66;  // on a low page, which then scrolls
const SUITS_PX = 50;      // the row of suits
const ACTIONS_PX = 48;    // the buttons under the table
const LABEL_PX = 18;      // a price
const MOVE_MS = 260;

const capitalize = (str) => str[0].toUpperCase() + str.slice(1);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const points = (n) => (n < 0 ? `−${-n}` : String(n));
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
const priceName = (i) => (price(i) ? plural(price(i), "chip") : "Free");
const suitIcon = (suit) => h("img", { class: "au-icon", src: suitUrl(suit), alt: "", draggable: "false" });

function loadStats() {
  const stored = readStored(STORAGE_KEY);
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { played: count(stored.played), wins: count(stored.wins), best: Number.isFinite(stored.best) ? stored.best : null };
}

// ---- mount ----

export function mountAucteraden(root = document.body) {
  let stats = loadStats();
  const art = preloadArt();  // held, so the pictures stay loaded

  let s = null;              // the rules state
  let chosen = null;         // the market slot of the card being bought
  let pay = null;            // the suit that pays for it, or null
  let spot = null;           // the space it is tried in, or null
  let discarding = false;    // Discard was pressed once
  let marked = null;         // the suit whose chain is marked
  let frameAt = { x: -1, y: -1 };  // the tableau place at the frame's corner
  let history = [];          // states before each turn that dealt nothing
  let statsBefore = null;    // the stats before this game counted
  let message = "";
  let newBest = false;

  // ---- DOM ----
  const ui = {};
  ui.market = h("section", { class: "au-market", "aria-label": "Market" });
  ui.suits = h("div", { class: "au-suits", role: "group", "aria-label": "Suits: chips left and points" });
  ui.tableau = h("section", { class: "au-tableau", "aria-label": "Tableau" });
  ui.actions = h("div", { class: "au-actions" });
  ui.tableWrap = h("div", { class: "board-wrap au-wrap" }, ui.market, ui.suits, ui.tableau, ui.actions);

  const stat = (label) => {
    const value = h("span", { class: "au-stat-value" });
    return { node: h("div", { class: "au-stat" }, h("span", { class: "au-stat-label" }, label), value), value };
  };
  ui.score = stat("Score");
  ui.best = stat("Best");
  ui.wins = stat("Wins");
  ui.parts = h("dl", { class: "au-parts" });
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "au-stats" }, ui.score.node, ui.best.node, ui.wins.node),
    ui.parts,
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const frame = gamePage({ id: ID, title: TITLE, root, board: ui.tableWrap, turnCard: ui.turnCard });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function letGo() {
    chosen = null;
    pay = null;
    spot = null;
    discarding = false;
  }

  function start() {
    s = newGame();
    letGo();
    marked = null;
    frameAt = { x: -1, y: -1 };
    history = [];
    statsBefore = null;
    message = "";
    newBest = false;
    render();
  }

  // The state shown: with the chosen card where it is tried, if it is.
  const shown = () => (spot ? preview(s, chosen, pay, spot.x, spot.y) : s);

  // Of the suits that can pay, the one with the most chips left.
  const defaultPay = (i) => payable(s, i).reduce((a, b) => (a === null || s.chips[b] > s.chips[a] ? b : a), null);

  function onMarket(i) {
    if (s.over) return;
    if (!canBuy(s, i)) {
      shake(ui.market.querySelectorAll(`[data-id="${s.market[i].id}"]`));
      return;
    }
    const again = chosen === i;
    letGo();
    if (!again) {
      chosen = i;
      pay = defaultPay(i);
    }
    message = "";
    render(true);
  }

  function onSpot(p) {
    spot = p;
    render(true);
  }

  function onPlace() {
    if (!spot) return;
    const card = s.market[chosen];
    turn((next) => buy(next, chosen, pay, spot.x, spot.y), `${capitalize(theCard(card))} joins your tableau.`);
  }

  function onDiscard() {
    if (!discarding && canPlace(s)) {
      letGo();
      discarding = true;
      message = "";
      render(true);
      return;
    }
    turn(discardMarket, "You discarded the market.");
  }

  function turn(act, said) {
    const before = copyState(s);
    const { dealt, swept, by } = act(s);
    letGo();
    history = dealt === 0 ? [...history, before] : [];
    message = said + (swept.length ? ` ${capitalize(theCard(by))} swept ${list(swept.map(theCard))} out of the market.` : "");
    if (s.over) finish();
    render(true);
  }

  function onUndo() {
    if (!history.length) return;
    s = history.pop();
    letGo();
    message = "Took back the last turn.";
    render(true);
  }

  function finish() {
    statsBefore ??= stats;
    const { total } = score(s);
    newBest = statsBefore.best !== null && total > statsBefore.best;
    stats = {
      played: statsBefore.played + 1,
      wins: statsBefore.wins + (total >= WIN ? 1 : 0),
      best: Math.max(total, statsBefore.best ?? total),
    };
    writeStored(STORAGE_KEY, stats);
  }

  // ---- rendering ----

  const face = (card) => cardSvg(card, { cls: "au-face", dark: isDark() });
  const emptySlot = () => h("div", { class: "au-slot au-empty" });

  // The deck, then the market toward its free end, each over its price.
  function renderMarket() {
    const place = (label, ...content) => h("div", { class: "au-place" }, h("div", { class: "au-price" }, label), ...content);
    const deck = s.deck.length
      ? h("div", { class: "au-slot" }, cardSvg(null, { cls: "au-face au-back" }))
      : emptySlot();
    const slots = s.market.map((card, i) => {
      if (!card || (chosen === i && spot)) {
        return place(priceName(i), card
          ? h("button", { type: "button", class: "au-slot au-empty au-return", "aria-label": `Put back ${theCard(card)}`, onclick: () => { spot = null; render(true); } })
          : emptySlot());
      }
      const beyond = !s.over && !canBuy(s, i);
      return place(priceName(i), h("div", { class: "au-slot" }, h("button", {
        type: "button", class: `au-card${chosen === i ? " selected" : ""}${beyond ? " beyond" : ""}${discarding ? " leaving" : ""}`,
        "data-id": card.id, disabled: s.over, "aria-pressed": String(chosen === i),
        "aria-label": `${cardName(card)}, ${priceName(i)}${beyond ? ", which you cannot buy" : ""}`,
        onclick: () => onMarket(i),
      }, face(card))));
    });
    ui.market.replaceChildren(place(`Deck ${s.deck.length}`, deck), ...slots);
  }

  function renderSuits(sc) {
    const now = shown();
    ui.suits.replaceChildren(...sc.suits.map(({ suit, chain, points: earned, chips }) => {
      const left = now.chips[suit];
      const pips = Array.from({ length: CHIPS }, (_, i) => h("i", { class: i < left ? "" : "spent" }));
      const sum = earned + chips;
      return h("button", {
        type: "button", class: `au-suit${marked === suit ? " selected" : ""}`, "data-suit": suit, "aria-pressed": String(marked === suit),
        title: `${SUIT_NAMES[suit]}: chain of ${chain.length}, ${points(earned)}${chips ? `; chips ${points(chips)}` : ""}`,
        "aria-label": `${SUIT_NAMES[suit]}: ${plural(left, "chip")} left, a chain of ${chain.length}, ${points(sum)} points. Mark the chain.`,
        onclick: () => { marked = marked === suit ? null : suit; render(); },
      }, suitIcon(suit), h("span", { class: "au-pips" }, pips), h("b", { class: sum < 0 ? "minus" : "" }, points(sum)));
    }));
  }

  // Slide the frame just enough to hold the tableau shown, `t`, and center
  // one or two rows or columns in it.
  function placeFrame(t) {
    if (!t.length) { frameAt = { x: -1, y: -1 }; return; }
    const b = bounds(t);
    const along = (lo, hi, at) => (hi - lo < 2 ? lo - 1 : Math.min(lo, Math.max(hi - SIZE + 1, at)));
    frameAt = { x: along(b.x0, b.x1, frameAt.x), y: along(b.y0, b.y1, frameAt.y) };
  }

  function renderTableau(sc) {
    const now = shown();
    placeFrame(now.tableau);
    const chain = marked ? sc.suits.find((r) => r.suit === marked).chain : [];
    const at = (x, y) => {
      const col = x - frameAt.x;
      const row = y - frameAt.y;
      const edge = `${col < 0 ? " west" : col >= SIZE ? " east" : ""}${row < 0 ? " north" : row >= SIZE ? " south" : ""}`;
      return { style: `--col: ${col}; --row: ${row}`, edge, name: `row ${row + 1}, column ${col + 1}` };
    };
    const nodes = [];
    if (!s.over || s.tableau.length < SIZE * SIZE) {
      for (let i = 0; i < SIZE * SIZE; i++) {
        nodes.push(h("div", { class: "au-cell", style: `--col: ${i % SIZE}; --row: ${Math.floor(i / SIZE)}` }));
      }
    }
    for (const { card, x, y } of now.tableau) {
      const trying = spot && x === spot.x && y === spot.y;
      const link = chain.findIndex((t) => t.card === card);
      const cls = `au-card au-laid${trying ? " trying" : ""}${marked ? (link < 0 ? " beyond" : " linked") : ""}`;
      const { style, name } = at(x, y);
      nodes.push(trying
        ? h("button", { type: "button", class: cls, style, "data-id": card.id, "aria-label": `${cardName(card)}, ${name}: place it here`, onclick: onPlace }, face(card))
        : h("div", { class: cls, style, "data-id": card.id, role: "img", "aria-label": `${cardName(card)}, ${name}` }, face(card)));
    }
    if (chosen !== null) {
      for (const p of spots(s, s.market[chosen])) {
        if (spot && p.x === spot.x && p.y === spot.y) continue;
        const { style, edge, name } = at(p.x, p.y);
        nodes.push(h("button", {
          type: "button", class: `au-spot${edge}`, style, "aria-label": edge ? `Beyond the ${edge.trim().replace(" ", " and ")} edge, ${name}` : capitalize(name), onclick: () => onSpot(p),
        }));
      }
    }
    ui.tableau.replaceChildren(...nodes);
  }

  function renderActions() {
    const buttons = [];
    if (s.over) {
      buttons.push(h("button", { class: "btn primary", onclick: () => start() }, "New game"));
    } else if (discarding) {
      buttons.push(
        h("button", { class: "btn primary", onclick: onDiscard }, `Discard the market for −${DISCARD_PENALTY}`),
        h("button", { class: "btn", onclick: () => { letGo(); render(); } }, "Keep it"));
    } else if (chosen !== null) {
      const cost = price(chosen);
      const ways = payable(s, chosen);
      if (cost) {
        buttons.push(h("div", { class: "au-pay", role: "group", "aria-label": "Pay with" }, h("span", {}, `Pay ${cost}`), ways.map((suit) => h("button", {
          type: "button", class: `btn au-pay-suit${pay === suit ? " selected" : ""}`, "aria-pressed": String(pay === suit),
          "aria-label": SUIT_NAMES[suit], title: SUIT_NAMES[suit], onclick: () => { pay = suit; render(); },
        }, suitIcon(suit)))));
      }
      buttons.push(h("button", { class: "btn primary", disabled: !spot, onclick: onPlace }, spot ? "Place" : "Choose a space"));
    } else {
      buttons.push(h("button", { class: `btn${canPlace(s) ? "" : " primary"}`, onclick: onDiscard }, `Discard market (−${DISCARD_PENALTY})`));
    }
    if (history.length && chosen === null && !discarding) buttons.push(h("button", { class: "btn", onclick: onUndo }, "Undo"));
    ui.actions.replaceChildren(...buttons);
  }

  function renderScore(sc) {
    ui.score.value.textContent = points(sc.total);
    ui.best.value.textContent = stats.best === null ? "—" : points(stats.best);
    ui.wins.value.replaceChildren(String(stats.wins), h("small", {}, ` / ${stats.played}`));
    ui.parts.replaceChildren(...[["Chains", sc.chains], ["Chips", sc.chips], ["Empty spaces", sc.empty], ["Discards", sc.discards]]
      .map(([name, n]) => h("div", {}, h("dt", {}, name), h("dd", {}, points(n)))));
  }

  // Draw everything; with `animate`, slide the cards that moved and fade in
  // the new ones.
  function render(animate = false) {
    const rects = animate ? cardRects(ui.tableWrap) : null;
    const focused = document.activeElement?.dataset;
    const focusOn = focused?.id ? `[data-id="${focused.id}"]` : focused?.suit ? `[data-suit="${focused.suit}"]` : null;
    const sc = score(shown());
    renderMarket();
    renderSuits(sc);
    renderTableau(sc);
    renderActions();
    renderScore(sc);
    ui.tableWrap.classList.toggle("finished", s.over);
    ui.status.replaceChildren(...statusNodes(sc).filter(Boolean));
    fitTable();
    // The buttons are new: give a keyboard its place back.
    if (focusOn) ui.tableWrap.querySelector(focusOn)?.focus({ preventScroll: true });
    if (!rects) return;
    for (const el of ui.tableWrap.querySelectorAll("[data-id]")) el.classList.toggle("dealt", !rects.has(el.dataset.id));
    slideCards(ui.tableWrap, rects, { duration: MOVE_MS });
  }

  function statusNodes(sc) {
    const said = message ? h("span", {}, message) : null;
    const line = (str) => h("div", { class: "scoreline" }, str);
    if (s.over) {
      const verdict = sc.total >= GREAT_WIN ? "A commanding win!" : sc.total >= WIN ? "You win!" : `You lose: a win takes ${WIN} points.`;
      return [
        said,
        h("div", { class: "verdict" }, h("b", {}, `${plural(sc.total, "point").replace("-", "−")}. ${verdict}`)),
        line(newBest ? "A new best score!" : `Best score: ${points(stats.best)}.`),
      ];
    }
    if (discarding) return [line("All the cards in the market leave the game, and new ones are dealt.")];
    if (spot) return [line(`${capitalize(theCard(s.market[chosen]))} here: ${signed(sc.total - score(s).total)}. Press Place, or try another space.`)];
    if (chosen !== null) return [line(`Choose a space for ${theCard(s.market[chosen])}.`)];
    if (!canPlace(s)) return [said, line("You cannot place any card you can pay for, so you must discard the market.")];
    return [said, line("Choose a card from the market.")];
  }

  // ---- layout: the largest cards that fit ----
  //
  // On a wide page the market stands in a column beside the tableau, on a
  // narrow one in a row over it.

  function fitTable() {
    const { wide, w: availW, h: availH } = frame.room(ui.tableWrap, { reserve: NARROW_RESERVE_PX, frameless: true });
    if (availW <= 0 || availH <= 0) return;
    ui.tableWrap.classList.toggle("beside", wide);
    const gap = Math.round(Math.max(4, Math.min(10, availW / 80)));
    const edge = Math.round(Math.max(18, Math.min(30, availW / 20)));  // the strips around the frame
    const cols = SIZE + (wide ? 1 : 0);
    const gapsX = (SIZE - 1) * gap + 2 * edge + (wide ? 3 * gap : 0);
    const byWidth = (availW - gapsX) / cols;
    // The market's column holds four cards and their prices; the tableau's
    // four rows and its strips.
    const fixedH = SUITS_PX + ACTIONS_PX + 2 * gap;
    const byHeight = (availH - fixedH - Math.max((SIZE - 1) * gap + 2 * edge, (MARKET + 1) * (LABEL_PX + gap))) / (SIZE * 1.4);
    // On a narrow or low page the page scrolls if need be.
    const fit = wide ? Math.min(byWidth, Math.max(MIN_WIDE_CARD_W, byHeight)) : byWidth;
    const w = Math.floor(Math.max(MIN_CARD_W, Math.min(MAX_CARD_W, fit)));
    for (const [name, v] of [["w", w], ["gap", gap], ["edge", edge]]) ui.tableWrap.style.setProperty(`--au-${name}`, `${v}px`);
  }

  frame.onResize(fitTable);

  // The cards are drawn for the theme; au-dark tunes the page's own styles.
  const followTheme = () => root.classList.toggle("au-dark", isDark());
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
