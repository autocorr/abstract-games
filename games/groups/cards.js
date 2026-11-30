// Groups: drawing the cards as SVG, the color schemes, and the landing-page
// thumbnail. Shapes are a circle, a triangle and a square; fills are solid,
// striped and open; colors come from the scheme, three of the Okabe-Ito
// colors (chosen to stay apart under the common color-vision deficiencies).

import { svgEl } from "../../common/ui/dom.js";
import { features, newGame } from "./rules.js";
import { seededRng } from "../../common/rng.js";

export const CARD_W = 150;
export const CARD_H = 100;

const OI = {
  black: "#000000", orange: "#e69f00", sky: "#56b4e9", green: "#009e73",
  yellow: "#f0e442", blue: "#0072b2", vermilion: "#d55e00", purple: "#cc79a7",
};

const LIGHT = { card: "#fffdf8", edge: "#d8d2c4" };
const DARK = { card: "#2c313b", edge: "#4a505c" };

// The first scheme is the default; Night has dark cards. colorNames name
// the colors in the cards' accessible labels.
const scheme = (name, names, card) => ({ name, colors: names.map((n) => OI[n]), colorNames: names, ...card });
export const SCHEMES = {
  vbk: scheme("Vermilion, Blue & Black", ["vermilion", "blue", "black"], LIGHT),
  osk: scheme("Orange, Sky & Black", ["orange", "sky", "black"], LIGHT),
  vbg: scheme("Vermilion, Blue & Green", ["vermilion", "blue", "green"], LIGHT),
  obp: scheme("Orange, Blue & Purple", ["orange", "blue", "purple"], LIGHT),
  night: scheme("Night", ["yellow", "sky", "vermilion"], DARK),
};
export const DEFAULT_SCHEME = Object.keys(SCHEMES)[0];

const R = 17;            // a symbol's half-size
const STEP = 44;         // centre-to-centre spacing of symbols
const STROKE = 3.5;
const STRIPE_GAP = 4.5;  // distance between stripes

// Half the width of shape `shape` (centred at 0) at height y, or -1 outside it.
function halfWidth(shape, y) {
  if (shape === 0) return Math.abs(y) < R ? Math.sqrt(R * R - y * y) : -1;
  if (shape === 1) {
    // An equilateral-ish triangle pointing up, apex at -R, base at +R.
    if (y < -R || y > R) return -1;
    return ((y + R) / (2 * R)) * R * 1.15;
  }
  return Math.abs(y) <= R * 0.88 ? R * 0.88 : -1;
}

function outline(shape, cx, cy, attrs) {
  if (shape === 0) return svgEl("circle", { cx, cy, r: R, ...attrs });
  if (shape === 1) {
    const w = R * 1.15;
    return svgEl("polygon", { points: `${cx},${cy - R} ${cx + w},${cy + R} ${cx - w},${cy + R}`, "stroke-linejoin": "round", ...attrs });
  }
  const s = R * 0.88;
  return svgEl("rect", { x: cx - s, y: cy - s, width: 2 * s, height: 2 * s, rx: 2, ...attrs });
}

// One symbol: solid (fill 0), striped (1, horizontal stripes inside the
// outline) or open (2).
function symbol(shape, fill, color, cx, cy) {
  const g = svgEl("g");
  if (fill === 1) {
    const lines = [];
    for (let y = -R + STRIPE_GAP / 2; y < R; y += STRIPE_GAP) {
      const w = halfWidth(shape, y) - STROKE / 2;
      if (w > 0) lines.push(`M${(cx - w).toFixed(2)} ${(cy + y).toFixed(2)}h${(2 * w).toFixed(2)}`);
    }
    g.append(svgEl("path", { d: lines.join(""), stroke: color, "stroke-width": 1.6 }));
  }
  g.append(outline(shape, cx, cy, {
    fill: fill === 0 ? color : "none", stroke: color, "stroke-width": STROKE,
  }));
  return g;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin.
export function cardFace(card, scheme) {
  const { count, shape, fill, color } = features(card);
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 10,
    fill: scheme.card, stroke: scheme.edge, "stroke-width": 2,
  }));
  const ink = scheme.colors[color];
  for (let i = 0; i < count; i++) {
    g.append(symbol(shape, fill, ink, CARD_W / 2 + (i - (count - 1) / 2) * STEP, CARD_H / 2));
  }
  return g;
}

// A whole <svg> for one card.
export function cardSvg(card, scheme) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: "g-face", "aria-hidden": "true" });
  svg.append(cardFace(card, scheme));
  return svg;
}

// The landing-page thumbnail: the opening twelve cards of a seeded deal,
// four rows of three in a square.
export function thumbnail(svg) {
  const s = newGame("full", seededRng(7));
  const gap = 10;
  const cols = 3;
  const rows = 4;
  const w = cols * CARD_W + (cols - 1) * gap;
  const h = rows * CARD_H + (rows - 1) * gap;
  const side = Math.max(w, h);
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  s.table.slice(0, cols * rows).forEach((card, i) => {
    const face = cardFace(card, SCHEMES[DEFAULT_SCHEME]);
    face.setAttribute("transform", `translate(${(i % cols) * (CARD_W + gap)} ${Math.floor(i / cols) * (CARD_H + gap)})`);
    svg.append(face);
  });
}
