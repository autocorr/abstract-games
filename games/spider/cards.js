// Spider: the cards, drawn by common/cards/faces.js with this page's class
// names, and the landing-page thumbnail.

import { CARD_H, CARD_W, BACK_STRIP, INDEX_STRIP, cardBack, cardFace, cardSvg as drawCard } from "../../common/cards/faces.js";

export {
  ASPECT, BACK_STRIP, CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS, INDEX_STRIP, SUIT_COLORS, SUIT_COLOR_CHOICES,
} from "../../common/cards/faces.js";

export const cardSvg = (card, styleKey, suitColors) => drawCard(card, styleKey, suitColors, "tb-face");

// The landing-page thumbnail: five columns of face-down cards under runs.
export function thumbnail(svg) {
  const card = (rank, s = "S") => ({ rank, suit: s });
  const columns = [
    [3, [card(9), card(8), card(7)]],
    [2, [card(13), card(12, "H"), card(11), card(10)]],
    [4, [card(5)]],
    [2, [card(6, "H"), card(5, "H"), card(4)]],
    [3, [card(11, "H"), card(10)]],
  ];
  const gap = 10;
  const down = CARD_H * BACK_STRIP;
  const up = CARD_H * INDEX_STRIP;
  const w = columns.length * CARD_W + (columns.length - 1) * gap;
  const h = Math.max(...columns.map(([d, u]) => d * down + (u.length - 1) * up + CARD_H));
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  columns.forEach(([d, faces], i) => {
    const x = i * (CARD_W + gap);
    for (let j = 0; j < d; j++) place(cardBack(), x, j * down);
    faces.forEach((c, j) => place(cardFace(c), x, d * down + j * up));
  });
}
