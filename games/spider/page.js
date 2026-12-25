// Spider: the page, common/cards/spider-page.js with this game's rules
// (rules.js), cards (cards.js) and settings.

import * as rules from "./rules.js";
import {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES, cardSvg,
} from "./cards.js";
import { loadRecords, mountSpiderPage } from "../../common/cards/spider-page.js";
import { choiceRow, namedChoices } from "../../common/ui/setup.js";

const { DEFAULT_SUITS, SUIT_COUNTS } = rules;

const load = (stored) => ({
  // Earlier versions had four-color styles of their own.
  cards: stored.cards in CARD_STYLES ? stored.cards : stored.cards === "nightFour" ? "night" : DEFAULT_CARD_STYLE,
  suitColors: SUIT_COLORS.includes(stored.suitColors) ? stored.suitColors
    : stored.cards === "four" || stored.cards === "nightFour" ? 4 : DEFAULT_SUIT_COLORS,
  suits: SUIT_COUNTS.includes(stored.suits) ? stored.suits : DEFAULT_SUITS,
  ...loadRecords(stored, SUIT_COUNTS),
});

function setupRows(settings, { save, start, redraw }) {
  // Four suit colors only differ from two in a four-suit deal, so the row is
  // off for the others.
  const suitColors = choiceRow("Suit colors", SUIT_COLOR_CHOICES,
    settings.suitColors, (v) => { settings.suitColors = Number(v); save(); redraw(); });
  const syncSuitColors = () => suitColors.control.disable(() => settings.suits !== 4);
  syncSuitColors();
  return [
    choiceRow("Suits dealt", SUIT_COUNTS.map((n) => ({ value: n, label: String(n) })), settings.suits,
      (v) => { settings.suits = Number(v); save(); syncSuitColors(); start(); }).node,
    choiceRow("Cards", namedChoices(CARD_STYLES), settings.cards,
      (v) => { settings.cards = v; save(); redraw(); }).node,
    suitColors.node,
  ];
}

export const mountSpider = (root) => mountSpiderPage({
  id: "spider",
  title: "Spider",
  rules,
  load,
  newGame: ({ suits }) => rules.newGame(Math.random, { suits }),
  variant: (s) => s.suits,
  bestTitle: "Fewest moves in a win with this many suits",
  cardName: rules.cardName,
  face: (card, { cards, suitColors }) => cardSvg(card, cards, suitColors),
  runCard: (suit) => ({ suit, rank: 13 }),
  aspect: ASPECT,
  backStrip: BACK_STRIP,
  indexStrip: INDEX_STRIP,
  deepest: [5, 9],
  setupRows,
}, root);
