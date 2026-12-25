// Myrmex's landing-page thumbnail: a run of Suns, 7-6-5, beside the 8 it can
// go onto, over face-down cards.

import { cardById } from "../../common/decktet/deck.js";
import { emblemCard } from "../../common/decktet/emblems.js";
import { CARD_H, CARD_W, cardBack } from "../../common/decktet/faces.js";

// Each column: how many cards are face down, then the cards face up.
const COLUMNS = [[2, ["castle", "penitent", "discovery"]], [3, ["mill"]], [1, ["bard", "pact"]]];
const GAP = 14;
const DOWN = 20;
const UP = 113;   // an emblem card shows its rank and suits above this

export function thumbnail(svg) {
  const w = COLUMNS.length * CARD_W + (COLUMNS.length - 1) * GAP;
  const h = Math.max(...COLUMNS.map(([down, up]) => down * DOWN + (up.length - 1) * UP + CARD_H));
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  COLUMNS.forEach(([down, up], i) => {
    const place = (node, y) => {
      node.setAttribute("transform", `translate(${i * (CARD_W + GAP)} ${y})`);
      svg.append(node);
    };
    for (let j = 0; j < down; j++) place(cardBack(), j * DOWN);
    up.forEach((id, j) => place(emblemCard(cardById(id)), down * DOWN + j * UP));
  });
}
