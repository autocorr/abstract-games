// Klondike: the cards, drawn by common/cards/faces.js with this page's class
// names, and the landing-page thumbnail.

import { BACK_STRIP, CARD_H, CARD_W, INDEX_STRIP, cardBack, cardFace, cardSvg as drawCard, suitSvg as drawSuit } from "../../common/cards/faces.js";

export {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES,
} from "../../common/cards/faces.js";

export const cardSvg = (card, styleKey, suitColors) => drawCard(card, styleKey, suitColors, "tb-face");
export const suitSvg = (s) => drawSuit(s, "tb-mark");

// The landing-page thumbnail: the stock and the waste over four columns,
// face-down cards under sequences.
export function thumbnail(svg) {
  const card = (rank, s) => ({ rank, suit: s });
  const columns = [
    [0, [card(13, "S"), card(12, "H"), card(11, "C")]],
    [1, [card(8, "D"), card(7, "S")]],
    [2, [card(10, "C"), card(9, "H"), card(8, "S"), card(7, "H")]],
    [3, [card(5, "H")]],
  ];
  const gap = 12;
  const down = CARD_H * BACK_STRIP;
  const up = CARD_H * INDEX_STRIP;
  const w = 4 * CARD_W + 3 * gap;
  const colTop = CARD_H + gap * 2;
  const h = colTop + Math.max(...columns.map(([d, u]) => d * down + (u.length - 1) * up + CARD_H));
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  place(cardBack(), 0, 0);
  [card(4, "C"), card(12, "D"), card(6, "S")].forEach((c, k) => place(cardFace(c), CARD_W + gap + k * CARD_W * 0.48, 0));
  place(cardFace(card(2, "H")), 3 * (CARD_W + gap), 0);
  columns.forEach(([d, faces], i) => {
    const x = i * (CARD_W + gap);
    for (let j = 0; j < d; j++) place(cardBack(), x, colTop + j * down);
    faces.forEach((c, j) => place(cardFace(c), x, colTop + d * down + j * up));
  });
}
