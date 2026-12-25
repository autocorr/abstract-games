// Adaman's landing-page thumbnail: three personalities over three resources,
// one of them raised to be played.

import { cardById } from "../../common/decktet/deck.js";
import { emblemCard } from "../../common/decktet/emblems.js";
import { CARD_H, CARD_W } from "../../common/decktet/faces.js";

const ROWS = [["bard", "sailor", "penitent"], ["ace-of-suns", "origin", "castle"]];
const RAISED = "origin";
const GAP = 12;

export function thumbnail(svg) {
  const w = 3 * CARD_W + 2 * GAP;
  const h = 2 * CARD_H + 2 * GAP;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  ROWS.forEach((row, r) => row.forEach((id, i) => {
    const card = emblemCard(cardById(id), { band: true });
    const y = r * (CARD_H + 2 * GAP) - (id === RAISED ? GAP : 0);
    card.setAttribute("transform", `translate(${i * (CARD_W + GAP)} ${y})`);
    svg.append(card);
  }));
}
