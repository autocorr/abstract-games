// The Bogey: drawing the cards as SVG. Suits are drawn as paths rather than
// text, since some fonts and phones show the suit characters as emoji.
//
// Cards sit in columns with only a strip of each upper card showing, so a
// face puts its rank and suit side by side across its top strip, with a
// large suit below. The colors are the shared card styles of
// common/cards/faces.js.

import { svgEl } from "../../common/ui/dom.js";
import { CARD_STYLES, DEFAULT_CARD_STYLE } from "../../common/cards/faces.js";

export { CARD_STYLES, DEFAULT_CARD_STYLE, SUIT_COLORS, SUIT_COLOR_CHOICES } from "../../common/cards/faces.js";

export const CARD_W = 100;
export const CARD_H = 140;
// The share of a card's height that shows its rank and suit.
export const INDEX_STRIP = 0.27;

// Four suit colors by default, since each column holds a single suit.
export const DEFAULT_SUIT_COLORS = 4;

const styleOf = (key) => CARD_STYLES[key] ?? CARD_STYLES[DEFAULT_CARD_STYLE];

const LETTERS = { 1: "A", 11: "J", 12: "Q", 13: "K" };

// Each suit in a 100 x 100 box.
const SUIT_PATHS = {
  H: "M50 92C22 68 2 50 2 29C2 13 14 2 28 2C38 2 46 8 50 17C54 8 62 2 72 2C86 2 98 13 98 29C98 50 78 68 50 92Z",
  D: "M50 0L86 50L50 100L14 50Z",
  S: "M50 2C38 20 2 38 2 62C2 76 13 86 27 86C36 86 43 82 47 75C46 86 41 94 31 100H69C59 94 54 86 53 75C57 82 64 86 73 86C87 86 98 76 98 62C98 38 62 20 50 2Z",
  C: "M50 2A22 22 0 0 0 33 38A22 22 0 1 0 47 76C46 86 41 94 31 100H69C59 94 54 86 53 76A22 22 0 1 0 67 38A22 22 0 0 0 50 2Z",
};

// A suit symbol of size `size` with its top-left corner at (x, y).
function suit(s, x, y, size, color) {
  return svgEl("path", { d: SUIT_PATHS[s], fill: color, transform: `translate(${x} ${y}) scale(${size / 100})` });
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin.
export function cardFace(card, styleKey = DEFAULT_CARD_STYLE, suitColors = DEFAULT_SUIT_COLORS) {
  const style = styleOf(styleKey);
  const ink = (suitColors === 4 ? style.four : style.two)[card.suit];
  const rank = LETTERS[card.rank] ?? String(card.rank);
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: style.face, stroke: style.edge, "stroke-width": 2 }));
  const t = svgEl("text", {
    x: 7, y: 33, "font-family": "Inter, system-ui, sans-serif", "font-weight": 800, "font-size": 34, fill: ink,
  });
  if (rank.length > 1) {
    t.setAttribute("textLength", 40);
    t.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  t.textContent = rank;
  g.append(t);
  g.append(suit(card.suit, 62, 7, 30, ink));
  g.append(suit(card.suit, 22, 58, 56, ink));
  return g;
}

// A face-down card.
export function cardBack(styleKey = DEFAULT_CARD_STYLE) {
  const { back, backEdge, backLine } = styleOf(styleKey);
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: back, stroke: backEdge, "stroke-width": 2 }));
  let d = "";
  for (let k = -CARD_H; k < CARD_W + CARD_H; k += 12) d += `M${k} 0L${k - CARD_H} ${CARD_H}M${k - CARD_H} 0L${k} ${CARD_H}`;
  const clipId = `bo-back-${Math.random().toString(36).slice(2, 8)}`;
  const clip = svgEl("clipPath", { id: clipId });
  clip.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4 }));
  g.append(clip);
  g.append(svgEl("path", { d, stroke: backLine, "stroke-width": 1.5, "clip-path": `url(#${clipId})` }));
  g.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4, fill: "none", stroke: backLine, "stroke-width": 1.5 }));
  return g;
}

// A whole <svg> for one card, face up (or face down for null).
export function cardSvg(card, styleKey = DEFAULT_CARD_STYLE, suitColors = DEFAULT_SUIT_COLORS) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: "bo-face", "aria-hidden": "true" });
  svg.append(card ? cardFace(card, styleKey, suitColors) : cardBack(styleKey));
  return svg;
}

// The landing-page thumbnail: four columns over a hand of five and the deck.
export function thumbnail(svg) {
  const card = (rank, suit) => ({ rank, suit });
  const columns = [
    [card(13, "S"), card(10, "S"), card(6, "S"), card(2, "S")],
    [card(12, "H"), card(9, "H"), card(8, "H")],
    [card(11, "D"), card(4, "D")],
    [card(13, "C"), card(7, "C"), card(5, "C"), card(3, "C")],
  ];
  const hand = [card(9, "D"), card(1, "S"), card(4, "H"), card(6, "C"), card(12, "D")];
  const gap = 10;
  const step = CARD_H * INDEX_STRIP;
  const colH = CARD_H + 3 * step;
  const w = 5 * CARD_W + 4 * gap;
  const h = colH + gap * 2 + CARD_H;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  columns.forEach((col, i) => col.forEach((c, j) => place(cardFace(c), i * (CARD_W + gap), j * step)));
  place(cardBack(), 4 * (CARD_W + gap), 0);
  const handY = colH + gap * 2;
  hand.forEach((c, i) => place(cardFace(c), i * (CARD_W + gap), handY));
}
