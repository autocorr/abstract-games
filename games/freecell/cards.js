// FreeCell: the cards, drawn by common/cards/faces.js with this page's class
// names, and the landing-page thumbnail.

import { svgEl } from "../../common/ui/dom.js";
import { CARD_H, CARD_W, INDEX_STRIP, cardFace, cardSvg as drawCard, suitSvg as drawSuit } from "../../common/cards/faces.js";

export {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES,
} from "../../common/cards/faces.js";

export const cardSvg = (card, styleKey, suitColors) => drawCard(card, styleKey, suitColors, "tb-face");
export const suitSvg = (s) => drawSuit(s, "tb-mark");

// The landing-page thumbnail: free cells and foundations over five columns.
export function thumbnail(svg) {
  const card = (rank, s) => ({ rank, suit: s });
  const top = [card(7, "D"), null, card(4, "S"), card(3, "H")];
  const columns = [
    [card(13, "C"), card(12, "H"), card(11, "S"), card(10, "D")],
    [card(9, "H"), card(8, "C")],
    [card(6, "S"), card(10, "H"), card(9, "C"), card(8, "D"), card(7, "S")],
    [card(12, "D"), card(5, "C")],
  ];
  const gap = 12;
  const up = CARD_H * INDEX_STRIP;
  const w = 4 * CARD_W + 3 * gap;
  const colTop = CARD_H + gap * 2;
  const h = colTop + Math.max(...columns.map((c) => (c.length - 1) * up + CARD_H));
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  top.forEach((c, i) => {
    const x = i * (CARD_W + gap);
    if (c) place(cardFace(c), x, 0);
    else place(svgEl("rect", { x: 2, y: 2, width: CARD_W - 4, height: CARD_H - 4, rx: 9, fill: "none", stroke: "#8a8a8a", "stroke-width": 3, "stroke-dasharray": "8 6" }), x, 0);
  });
  columns.forEach((faces, i) => {
    faces.forEach((c, j) => place(cardFace(c), i * (CARD_W + gap), colTop + j * up));
  });
}
