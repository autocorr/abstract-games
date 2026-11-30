// Scoundrel: drawing the cards as SVG. Suits are drawn as paths rather than
// text, since some fonts and phones show the suit characters as emoji.

import { svgEl } from "../../common/ui/dom.js";
import { isRed, rankText } from "./rules.js";

export const CARD_W = 100;
export const CARD_H = 140;

const INK = { red: "#c4202f", black: "#1d1f24" };
const FACE = "#fbfaf6";
const EDGE = "#c9c5bb";
const BACK = "#7a2f2f";
const BACK_EDGE = "#4f1c1c";
const BACK_LINE = "#a65555";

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

function text(x, y, str, attrs) {
  const t = svgEl("text", {
    x, y, "text-anchor": "middle", "font-family": "Inter, system-ui, sans-serif", "font-weight": 700, ...attrs,
  });
  t.textContent = str;
  return t;
}

// The corner index: the rank over a small suit, centred at x.
function index(card, color) {
  const g = svgEl("g");
  const r = rankText(card.rank);
  g.append(text(13, 27, r, { "font-size": r.length > 1 ? 21 : 24, fill: color, "letter-spacing": r.length > 1 ? -1.5 : 0 }));
  g.append(suit(card.suit, 6, 32, 14, color));
  return g;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin: the
// index in two corners, a large suit in the middle, and the value under it
// for a face card or Ace.
export function cardFace(card) {
  const color = isRed(card) ? INK.red : INK.black;
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: FACE, stroke: EDGE, "stroke-width": 2 }));
  g.append(index(card, color));
  const flip = index(card, color);
  flip.setAttribute("transform", `rotate(180 ${CARD_W / 2} ${CARD_H / 2})`);
  g.append(flip);
  const big = 44;
  const face = card.rank > 10;
  g.append(suit(card.suit, (CARD_W - big) / 2, CARD_H / 2 - big / 2 - (face ? 9 : 0), big, color));
  if (face) g.append(text(CARD_W / 2, CARD_H / 2 + 34, String(card.rank), { "font-size": 17, fill: color, opacity: 0.75 }));
  return g;
}

// A face-down card.
export function cardBack() {
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: BACK, stroke: BACK_EDGE, "stroke-width": 2 }));
  let d = "";
  for (let k = -CARD_H; k < CARD_W + CARD_H; k += 12) d += `M${k} 0L${k - CARD_H} ${CARD_H}M${k - CARD_H} 0L${k} ${CARD_H}`;
  const clipId = `sc-back-${Math.random().toString(36).slice(2, 8)}`;
  const clip = svgEl("clipPath", { id: clipId });
  clip.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4 }));
  g.append(clip);
  g.append(svgEl("path", { d, stroke: BACK_LINE, "stroke-width": 1.5, "clip-path": `url(#${clipId})` }));
  g.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4, fill: "none", stroke: BACK_LINE, "stroke-width": 1.5 }));
  return g;
}

// A whole <svg> for one card, face up (or face down for null).
export function cardSvg(card, cls = "sc-face") {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  svg.append(card ? cardFace(card) : cardBack());
  return svg;
}

// The landing-page thumbnail: a room of four over the weapon, with two
// monsters on it, and the dungeon.
export function thumbnail(svg) {
  const card = (rank, suit) => ({ rank, suit });
  const room = [card(12, "S"), card(7, "H"), card(4, "D"), card(9, "C")];
  const stack = [card(8, "D"), card(11, "S"), card(5, "C")];
  const gap = 10;
  const w = 4 * CARD_W + 3 * gap;
  const h = 2 * CARD_H + gap * 3;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  const y2 = CARD_H + gap * 3;
  room.forEach((c, i) => place(cardFace(c), i * (CARD_W + gap), 0));
  stack.forEach((c, i) => place(cardFace(c), i * 32, y2));
  place(cardBack(), 3 * (CARD_W + gap), y2);
}
