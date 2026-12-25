// Adaman's landing-page thumbnail: three cards of the capital over three
// resources, one of them raised to be played.

import { cardById } from "../../common/decktet/deck.js";
import { CARD_H, CARD_W, cardFace } from "../../common/decktet/faces.js";

const ROWS = [["bard", "sailor", "castle"], ["desert", "origin", "mill"]];
const GAP = 10;

export function thumbnail(svg) {
  const w = 3 * CARD_W + 2 * GAP;
  const h = 2 * CARD_H + 2 * GAP;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  ROWS.forEach((row, r) => row.forEach((id, i) => {
    const face = cardFace(cardById(id), { band: true });
    face.setAttribute("transform", `translate(${i * (CARD_W + GAP)} ${r * (CARD_H + 2 * GAP) - (id === "origin" ? GAP : 0)})`);
    svg.append(face);
  }));
}
