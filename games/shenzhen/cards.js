// Shenzhen: the cards, drawn as SVG with the Mahjong tile art of
// common/mahjong/art.js in one of its tile styles, and the landing-page
// thumbnail.
//
// A card is CARD_W x CARD_H. Its top strip, all that shows of a card with
// another on it, holds its index: the number in its suit's ink with a small
// sign of the suit, or a Dragon's or the Flower's sign (中, 發 and 白 for
// the Red, Green and White Dragons). The tile's drawing
// fills the rest. Each suit is drawn in one ink, so suits tell apart at a
// glance: Dots red, Bamboo green and Characters black.

import { svgEl } from "../../common/ui/dom.js";
import { DEFAULT_TILE_STYLE, TILE_H, TILE_STYLES, TILE_W, faceArt, styleOf } from "../../common/mahjong/art.js";

export { DEFAULT_TILE_STYLE, TILE_STYLES } from "../../common/mahjong/art.js";

export const CARD_W = 60;
export const CARD_H = 100;
export const ASPECT = CARD_H / CARD_W;
// The share of a card's height that shows its index.
export const INDEX_STRIP = 0.27;

const RADIUS = 5;
const ART_SCALE = 0.8;
const ART_X = (CARD_W - TILE_W * ART_SCALE) / 2;
const ART_Y = CARD_H - TILE_H * ART_SCALE - 4;
const CJK = '"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Noto Sans CJK SC", serif';

// The ink of each suit in style `c`.
export const suitInk = (c, suit) => ({ D: c.red, B: c.green, C: c.ink, F: c.purple }[suit] ?? c.ink);

// The palettes the drawings are made in: a suit's in its one ink, the
// Flower's in purple. Kept per style, as faceArt caches drawings per palette.
const palettes = new Map();
function paletteFor(c, suit) {
  if (!palettes.has(c)) {
    palettes.set(c, {
      D: { ...c, green: c.red, blue: c.red },
      B: { ...c, red: c.green, blue: c.green },
      F: { ...c, red: c.purple },
    });
  }
  return palettes.get(c)[suit] ?? c;
}

const text = (x, y, size, fill, content, family, weight = 700, anchor = "middle") => {
  const node = svgEl("text", { x, y, "font-size": size, fill, "text-anchor": anchor, "font-family": family, "font-weight": weight });
  node.textContent = content;
  return node;
};

// A small sign of a suit, a Dragon or the Flower, centered on (x, y), about
// `size` tall.
export function sign(card, x, y, size, c) {
  const g = svgEl("g", { transform: `translate(${x} ${y}) scale(${size / 20})` });
  const ink = suitInk(c, card.suit);
  const face = c.levels[2];
  if (card.suit === "D") {
    g.append(svgEl("circle", { r: 7, fill: ink }));
    g.append(svgEl("circle", { r: 4.3, fill: face }));
    g.append(svgEl("circle", { r: 2.1, fill: ink }));
  } else if (card.suit === "B") {
    g.append(svgEl("rect", { x: -3.5, y: -10, width: 7, height: 20, rx: 3.5, fill: ink }));
    g.append(svgEl("line", { x1: -3.5, y1: 0, x2: 3.5, y2: 0, stroke: face, "stroke-width": 1.6 }));
  } else if (card.suit === "C") {
    g.append(text(0, 7, 19, ink, "萬", CJK));
  } else if (card.suit === "R" && card.n === 1) {
    g.append(text(0, 7.5, 21, c.red, "中", CJK));
  } else if (card.suit === "R" && card.n === 2) {
    g.append(text(0, 7.5, 20, c.green, "發", CJK));
  } else if (card.suit === "R") {
    g.append(text(0, 7.5, 21, c.blue, "白", CJK));   // the White Dragon, named as its tile is
  } else {
    for (let k = 0; k < 5; k++) {
      const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
      g.append(svgEl("circle", { cx: 4.6 * Math.cos(a), cy: 4.6 * Math.sin(a), r: 4, fill: ink }));
    }
    g.append(svgEl("circle", { r: 2.6, fill: c.gold }));
  }
  return g;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin.
export function cardFace(card, styleKey = DEFAULT_TILE_STYLE) {
  const c = styleOf(styleKey);
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 0.5, y: 0.5, width: CARD_W - 1, height: CARD_H - 1, rx: RADIUS, fill: c.levels[2], stroke: c.faceEdge, "stroke-width": 1,
  }));
  if (card.suit === "D" || card.suit === "B" || card.suit === "C") {
    g.append(text(4, 21, 22, suitInk(c, card.suit), String(card.n), "Inter, system-ui, sans-serif", 800, "start"));
    g.append(sign(card, CARD_W - 12, 13, 17, c));
  } else {
    g.append(sign(card, 13, 13.5, 18, c));
  }
  const art = svgEl("g", { transform: `translate(${ART_X} ${ART_Y}) scale(${ART_SCALE})` });
  art.append(faceArt(card, false, paletteFor(c, card.suit)));
  g.append(art);
  return g;
}

// A face-down card: the back of collected Dragons.
export function cardBack(styleKey = DEFAULT_TILE_STYLE) {
  const c = styleOf(styleKey);
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 0.5, y: 0.5, width: CARD_W - 1, height: CARD_H - 1, rx: RADIUS, fill: c.body, stroke: c.bodyEdge, "stroke-width": 1,
  }));
  g.append(svgEl("rect", {
    x: 5, y: 5, width: CARD_W - 10, height: CARD_H - 10, rx: 3, fill: "none", stroke: c.bodyEdge, "stroke-width": 1.5, opacity: 0.6,
  }));
  const lattice = [];
  for (let k = -CARD_H; k < CARD_W + CARD_H; k += 10) lattice.push(`M${k} 9L${k + 82} 91M${k + 82} 9L${k} 91`);
  const clip = `sz-back-${Math.random().toString(36).slice(2, 8)}`;
  const defs = svgEl("defs");
  const clipPath = svgEl("clipPath", { id: clip });
  clipPath.append(svgEl("rect", { x: 9, y: 9, width: CARD_W - 18, height: CARD_H - 18, rx: 2 }));
  defs.append(clipPath);
  g.append(defs);
  g.append(svgEl("path", {
    d: lattice.join(""), stroke: c.bodyEdge, "stroke-width": 1, opacity: 0.35, fill: "none", "clip-path": `url(#${clip})`,
  }));
  return g;
}

// A whole <svg> for one card, face up (or face down for null), with class `cls`.
export function cardSvg(card, styleKey = DEFAULT_TILE_STYLE, cls = "sz-face") {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  svg.append(card ? cardFace(card, styleKey) : cardBack(styleKey));
  return svg;
}

// The button sign of Dragon `n` as a whole <svg>.
export function dragonSvg(n, styleKey = DEFAULT_TILE_STYLE, cls = "sz-sign") {
  const svg = svgEl("svg", { viewBox: "-10 -10 20 20", class: cls, "aria-hidden": "true" });
  svg.append(sign({ suit: "R", n }, 0, 0, 19, styleOf(styleKey)));
  return svg;
}

// The faint Flower drawn in its empty place, as a whole <svg>.
export function flowerMark(cls = "sz-mark") {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  const g = svgEl("g", { fill: "currentColor" });
  for (let k = 0; k < 5; k++) {
    const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
    g.append(svgEl("circle", { cx: 30 + 8 * Math.cos(a), cy: 46 + 8 * Math.sin(a), r: 6.5 }));
  }
  g.append(svgEl("path", { d: "M30 56Q31 66 30 74", stroke: "currentColor", "stroke-width": 2.5, fill: "none" }));
  svg.append(g);
  return svg;
}

// 深圳, "Shenzhen", written top to bottom in faint ink, as a whole <svg>:
// it stands in the Dragon buttons' place on a phone.
export function nameMark(cls = "sz-name") {
  const svg = svgEl("svg", { viewBox: "0 0 30 100", class: cls, "aria-hidden": "true" });
  svg.append(text(15, 42, 22, "currentColor", "深", CJK), text(15, 72, 22, "currentColor", "圳", CJK));
  return svg;
}

// The landing-page thumbnail: four columns of cards.
export function thumbnail(svg, style = DEFAULT_TILE_STYLE) {
  const card = (suit, n) => ({ suit, n });
  const columns = [
    [card("R", 2), card("C", 7), card("D", 6), card("B", 5)],
    [card("D", 9), card("B", 8), card("C", 7), card("D", 6), card("C", 5)],
    [card("B", 3), card("R", 3)],
    [card("R", 1), card("C", 4), card("B", 3)],
  ];
  const gap = 6;
  const up = CARD_H * INDEX_STRIP;
  const w = columns.length * CARD_W + (columns.length - 1) * gap;
  const h = Math.max(...columns.map((col) => (col.length - 1) * up + CARD_H));
  const side = Math.max(w, h) + 6;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  columns.forEach((col, i) => col.forEach((cd, j) => {
    const g = cardFace(cd, style);
    g.setAttribute("transform", `translate(${i * (CARD_W + gap)} ${j * up})`);
    svg.append(g);
  }));
}
