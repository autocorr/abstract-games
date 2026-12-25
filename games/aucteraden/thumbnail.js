// Aucteraden's landing-page thumbnail: a tableau with a chain of Suns from
// the Ace to the Crown.

import { cardById } from "../../common/decktet/deck.js";
import { emblemCard } from "../../common/decktet/emblems.js";
import { CARD_H, CARD_W } from "../../common/decktet/faces.js";
import { svgEl } from "../../common/ui/dom.js";

const ROWS = [["ace-of-suns", "desert", "savage"], ["origin", "discovery", "castle"], [null, "author", "bard"]];
const CHAIN = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]];
const GAP = 14;

export function thumbnail(svg) {
  const w = 3 * CARD_W + 2 * GAP;
  const h = 3 * CARD_H + 2 * GAP;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const left = (x) => x * (CARD_W + GAP);
  const top = (y) => y * (CARD_H + GAP);
  // The chain runs under the cards and shows in the gaps between them.
  svg.append(svgEl("path", {
    d: CHAIN.map(([x, y], i) => `${i ? "L" : "M"}${left(x) + CARD_W / 2} ${top(y) + CARD_H / 2}`).join(""),
    fill: "none", stroke: "#ee8a1d", "stroke-width": 26, "stroke-linejoin": "round",
  }));
  ROWS.forEach((row, y) => row.forEach((id, x) => {
    if (!id) return;
    const card = emblemCard(cardById(id));
    card.setAttribute("transform", `translate(${left(x)} ${top(y)})`);
    svg.append(card);
  }));
}
