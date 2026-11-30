// Spider: drawing the cards as SVG. Suits are drawn as paths rather than
// text, since some fonts and phones show the suit characters as emoji.
//
// Ten columns leave narrow cards on a phone, and only a strip of each upper
// card shows, so a face fills its top strip with a large rank, the suit
// beside it, and a large suit below.

import { svgEl } from "../../common/ui/dom.js";

export const CARD_W = 100;
export const CARD_H = 140;
export const ASPECT = CARD_H / CARD_W;
// The share of a card's height that shows its rank and suit, and the strip
// of a face-down card that shows above the next card.
export const INDEX_STRIP = 0.4;
export const BACK_STRIP = 0.13;

// Card styles, the first the default: the colors of the face and the back,
// and the ink of each suit with two suit colors and with four. Orange
// uses the colorblind-safe Okabe-Ito palette; on Night's dark faces its vermilion and
// blue are lifted a little to stay legible.
const LIGHT = { face: "#fdfcf8", edge: "rgba(0, 0, 0, 0.25)", back: "#2d4a7a", backEdge: "#1b2f52", backLine: "#6382b5" };
const NIGHT = { face: "#1c1f25", edge: "rgba(255, 255, 255, 0.22)", back: "#0b3a5c", backEdge: "#04192a", backLine: "#3a9ad9" };
const two = (black, red) => ({ S: black, C: black, H: red, D: red });
export const CARD_STYLES = {
  classic: {
    name: "Classic", ...LIGHT,
    two: two("#1d1d1f", "#c62828"), four: { S: "#1d1d1f", H: "#c62828", D: "#1565c0", C: "#2e7d32" },
  },
  okabe: {
    name: "Orange", ...LIGHT,
    two: two("#1d1d1f", "#d55e00"), four: { S: "#1d1d1f", H: "#d55e00", D: "#0072b2", C: "#009e73" },
  },
  night: {
    name: "Night", ...NIGHT,
    two: two("#3a9ad9", "#e8692a"), four: { S: "#d8dde6", H: "#e8692a", D: "#3a9ad9", C: "#1fb386" },
  },
};
export const DEFAULT_CARD_STYLE = "classic";
export const SUIT_COLORS = [2, 4];
export const DEFAULT_SUIT_COLORS = 2;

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
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 9, fill: style.face, stroke: style.edge, "stroke-width": 2 }));
  const t = svgEl("text", {
    x: 4, y: 50, "font-family": "Inter, system-ui, sans-serif", "font-weight": 800, "font-size": 60, fill: ink,
  });
  if (rank.length > 1) {
    t.setAttribute("textLength", 60);
    t.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  t.textContent = rank;
  g.append(t);
  g.append(suit(card.suit, 68, 10, 28, ink));
  g.append(suit(card.suit, 22, 72, 56, ink));
  return g;
}

// A face-down card.
export function cardBack(styleKey = DEFAULT_CARD_STYLE) {
  const { back, backEdge, backLine } = styleOf(styleKey);
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 9, fill: back, stroke: backEdge, "stroke-width": 2 }));
  g.append(svgEl("rect", { x: 9, y: 9, width: CARD_W - 18, height: CARD_H - 18, rx: 5, fill: "none", stroke: backLine, "stroke-width": 3 }));
  g.append(svgEl("path", { d: "M50 34L74 70L50 106L26 70Z", fill: "none", stroke: backLine, "stroke-width": 3 }));
  return g;
}

// A whole <svg> for one card, face up (or face down for null).
export function cardSvg(card, styleKey = DEFAULT_CARD_STYLE, suitColors = DEFAULT_SUIT_COLORS) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: "sp-face", "aria-hidden": "true" });
  svg.append(card ? cardFace(card, styleKey, suitColors) : cardBack(styleKey));
  return svg;
}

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
