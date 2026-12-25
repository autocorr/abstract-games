// Myrmex: the page, common/cards/spider-page.js with this game's rules
// (rules.js), the Decktet's cards and the choice of an easier deal.

import * as rules from "./rules.js";
import { loadRecords, mountSpiderPage } from "../../common/cards/spider-page.js";
import { CROWN, DECK, cardById } from "../../common/decktet/deck.js";
import { CARD_H, CARD_W, STACKED_STRIP, preloadArt, stackedSvg } from "../../common/decktet/faces.js";
import { h } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { isDark, onThemeChange } from "../../common/theme.js";

const { RUNS, isStuck } = rules;

// The first cards of each column: only the last face up, or all of them.
const DEALS = [{ value: "closed", label: "Face down" }, { value: "open", label: "Face up" }];

const load = (stored) => ({
  deal: stored.deal === "open" ? "open" : "closed",
  ...loadRecords(stored, DEALS.map((d) => d.value)),
});

function statusNodes(s) {
  if (!isStuck(s)) return [];
  const n = s.done.length;
  return [
    h("div", { class: "verdict" }, h("b", {}, "You have no moves left.")),
    h("div", { class: "scoreline" }, n
      ? `You sorted ${n} of the ${RUNS} suits, a partial win.`
      : "You sorted none of the suits, a total loss."),
  ];
}

export function mountMyrmex(root) {
  const art = preloadArt();  // held, so the pictures stay loaded
  const app = mountSpiderPage({
    id: "myrmex",
    title: "Myrmex",
    rules,
    load,
    newGame: ({ deal }) => rules.newGame(Math.random, { open: deal === "open" }),
    variant: (s) => (s.open ? "open" : "closed"),
    bestTitle: "Fewest moves in a win with this deal",
    cardName: rules.cardName,
    face: (card) => stackedSvg(card && cardById(card.key), { cls: "tb-face", dark: isDark() }),
    runCard: (suit) => ({ key: DECK.find((c) => c.rank === CROWN && c.suits[0] === suit).id }),
    runFan: 0.66,   // its Crown and its suit
    aspect: CARD_H / CARD_W,
    backStrip: 0.13,
    indexStrip: STACKED_STRIP,
    deepest: [3, 8],
    setupRows: (settings, { save, start }) => [
      choiceRow("First cards", DEALS, settings.deal, (v) => { settings.deal = v; save(); start(); }).node,
    ],
    statusNodes,
  }, root);
  onThemeChange(app.redraw);
  return { ...app, get state() { return app.state; }, art };
}
