// Adaman's landing-page thumbnail: two personalities over two Aces of their
// suits, one raised to be played. The landing page fetches the art of the
// cards shown here, so they are few and share their suits.

import { cardById } from "../../common/decktet/deck.js";
import { CARD_H, CARD_W, cardFace } from "../../common/decktet/faces.js";

const ROWS = [["huntress", "bard"], ["ace-of-moons", "ace-of-suns"]];
const RAISED = "ace-of-suns";
const GAP = 12;

export function thumbnail(svg) {
  const w = 2 * CARD_W + GAP;
  const h = 2 * CARD_H + 2 * GAP;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  ROWS.forEach((row, r) => row.forEach((id, i) => {
    const face = cardFace(cardById(id), { band: true });
    const y = r * (CARD_H + 2 * GAP) - (id === RAISED ? GAP : 0);
    face.setAttribute("transform", `translate(${i * (CARD_W + GAP)} ${y})`);
    svg.append(face);
  }));
}
