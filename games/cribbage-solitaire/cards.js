// Cribbage Solitaire: drawing the cards as SVG. A card is nearly square, a
// 2 x 2 grid of its rank and suit, then its suit and rank, all of one size,
// so the top half shows the card when the next card covers the bottom half.
// A card you cannot play is greyed. The colors are those of the shared card
// styles (common/cards/faces.js). Suits are drawn as paths rather than text,
// since some fonts and phones show the suit characters as emoji.

import { CARD_STYLES, DEFAULT_CARD_STYLE, DEFAULT_SUIT_COLORS } from "../../common/cards/faces.js";
import { svgEl } from "../../common/ui/dom.js";

export const CARD_W = 120;
export const CARD_H = 130;
export const ASPECT = CARD_H / CARD_W;
export const STRIP = 0.5;   // the share of a card's height that shows above the next

const LETTERS = { 1: "A", 11: "J", 12: "Q", 13: "K" };

// Each suit in a 100 x 100 box (as in common/cards/faces.js).
const SUIT_PATHS = {
  H: "M50 92C22 68 2 50 2 29C2 13 14 2 28 2C38 2 46 8 50 17C54 8 62 2 72 2C86 2 98 13 98 29C98 50 78 68 50 92Z",
  D: "M50 0L86 50L50 100L14 50Z",
  S: "M50 2C38 20 2 38 2 62C2 76 13 86 27 86C36 86 43 82 47 75C46 86 41 94 31 100H69C59 94 54 86 53 75C57 82 64 86 73 86C87 86 98 76 98 62C98 38 62 20 50 2Z",
  C: "M50 2A22 22 0 0 0 33 38A22 22 0 1 0 47 76C46 86 41 94 31 100H69C59 94 54 86 53 76A22 22 0 1 0 67 38A22 22 0 0 0 50 2Z",
};

// How much a greyed card darkens, on light faces and on dark ones.
const GREY = { light: 0.15, dark: 0.4 };

// The suit `s`, `size` across, centered on (cx, cy).
function suit(s, cx, cy, size, color) {
  return svgEl("path", { d: SUIT_PATHS[s], fill: color, transform: `translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 100})` });
}

function rank(r, cx, cy, color) {
  const str = LETTERS[r] ?? String(r);
  const t = svgEl("text", {
    x: cx, y: cy + 17, "text-anchor": "middle", "font-family": "Inter, system-ui, sans-serif", "font-weight": 700,
    "font-size": 48, fill: color,
  });
  if (str.length > 1) {
    t.setAttribute("textLength", 50);
    t.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  t.textContent = str;
  return t;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin,
// greyed if `grey`.
export function cardFace(card, styleKey = DEFAULT_CARD_STYLE, suitColors = DEFAULT_SUIT_COLORS, grey = false) {
  const style = CARD_STYLES[styleKey] ?? CARD_STYLES[DEFAULT_CARD_STYLE];
  const ink = (suitColors === 4 ? style.four : style.two)[card.suit];
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1.5, y: 1.5, width: CARD_W - 3, height: CARD_H - 3, rx: 14, fill: style.face, stroke: style.edge, "stroke-width": 3 }));
  const [x1, x2] = [CARD_W * 0.27, CARD_W * 0.73];
  const [y1, y2] = [CARD_H * 0.25, CARD_H * 0.75];
  g.append(rank(card.rank, x1, y1, ink), suit(card.suit, x2, y1, 40, ink),
    suit(card.suit, x1, y2, 40, ink), rank(card.rank, x2, y2, ink));
  if (grey) {
    const dark = styleKey === "night";
    g.append(svgEl("rect", {
      x: 1.5, y: 1.5, width: CARD_W - 3, height: CARD_H - 3, rx: 14, fill: "#000", "fill-opacity": dark ? GREY.dark : GREY.light,
    }));
  }
  return g;
}

// A whole <svg> for one card, with class `cls` for the page's styles.
export function cardSvg(card, styleKey, suitColors, grey = false, cls = "cs-face") {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  svg.append(cardFace(card, styleKey, suitColors, grey));
  return svg;
}
