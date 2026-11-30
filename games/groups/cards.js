// Groups: drawing the cards as SVG, the color schemes, and the landing-page
// thumbnail. Shapes are a circle, a triangle and a square; fills are solid,
// hatched (or half filled) and open; colors come from the scheme, three of the Okabe-Ito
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
const STROKE = 2.5;      // outline width
const HATCH = 1.3;       // hatch line width
const HATCH_GAP = 4.6;   // distance between hatch lines
const TRI_W = R * 1.15;  // the triangle's half-base
const SQ = R * 0.88;     // the square's half-side

// Middle fills: diagonal hatching (the default) or the left half solid.
export const MIDDLE_FILLS = { hatch: "Hatched", half: "Half" };
export const DEFAULT_MIDDLE = "hatch";

// The triangle and square as polygons centred on 0.
const POLYGONS = {
  1: [[0, -R], [TRI_W, R], [-TRI_W, R]],
  2: [[-SQ, -SQ], [SQ, -SQ], [SQ, SQ], [-SQ, SQ]],
};

function outline(shape, attrs) {
  if (shape === 0) return svgEl("circle", { cx: 0, cy: 0, r: R, ...attrs });
  if (shape === 1) return svgEl("polygon", { points: POLYGONS[1].join(" "), "stroke-linejoin": "round", ...attrs });
  return svgEl("rect", { x: -SQ, y: -SQ, width: 2 * SQ, height: 2 * SQ, rx: 2, ...attrs });
}

// Hatch lines across a shape, running down to the right at 45 degrees. In
// coordinates u (along the lines) and v (across them), each line at v spans
// the shape's extent in u; the outline drawn over it hides the ends.
function hatchPath(shape) {
  const c = Math.SQRT1_2;
  const toUV = ([x, y]) => [c * (x + y), c * (y - x)];
  const fromUV = (u, v) => [c * (u - v), c * (u + v)];
  const pts = shape === 0 ? null : POLYGONS[shape].map(toUV);
  const span = (v) => {
    if (!pts) return Math.abs(v) < R ? [-Math.sqrt(R * R - v * v), Math.sqrt(R * R - v * v)] : null;
    const us = [];
    pts.forEach(([u0, v0], i) => {
      const [u1, v1] = pts[(i + 1) % pts.length];
      if ((v0 - v) * (v1 - v) <= 0 && v0 !== v1) us.push(u0 + ((v - v0) / (v1 - v0)) * (u1 - u0));
    });
    return us.length >= 2 ? [Math.min(...us), Math.max(...us)] : null;
  };
  const f = (n) => n.toFixed(2);
  let d = "";
  for (let v = -R * 1.5 + HATCH_GAP / 2; v < R * 1.5; v += HATCH_GAP) {
    const uu = span(v);
    if (!uu || uu[1] - uu[0] < 0.5) continue;
    const [x0, y0] = fromUV(uu[0], v);
    const [x1, y1] = fromUV(uu[1], v);
    d += `M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`;
  }
  return d;
}

// The left half of a shape, as a path.
function leftHalf(shape) {
  if (shape === 0) return `M0 ${-R}A${R} ${R} 0 0 0 0 ${R}Z`;
  if (shape === 1) return `M0 ${-R}L0 ${R}L${-TRI_W} ${R}Z`;
  return `M0 ${-SQ}H${-SQ}V${SQ}H0Z`;
}

// One symbol centred at (cx, cy): solid (fill 0), the middle fill (1) or
// open (2).
function symbol(shape, fill, color, cx, cy, middle) {
  const g = svgEl("g", { transform: `translate(${cx} ${cy})` });
  if (fill === 1 && middle === "half") g.append(svgEl("path", { d: leftHalf(shape), fill: color }));
  else if (fill === 1) g.append(svgEl("path", { d: hatchPath(shape), stroke: color, "stroke-width": HATCH }));
  g.append(outline(shape, { fill: fill === 0 ? color : "none", stroke: color, "stroke-width": STROKE }));
  return g;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin.
export function cardFace(card, scheme, middle = DEFAULT_MIDDLE) {
  const { count, shape, fill, color } = features(card);
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 10,
    fill: scheme.card, stroke: scheme.edge, "stroke-width": 2,
  }));
  const ink = scheme.colors[color];
  for (let i = 0; i < count; i++) {
    g.append(symbol(shape, fill, ink, CARD_W / 2 + (i - (count - 1) / 2) * STEP, CARD_H / 2, middle));
  }
  return g;
}

// A whole <svg> for one card.
export function cardSvg(card, scheme, middle = DEFAULT_MIDDLE) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: "g-face", "aria-hidden": "true" });
  svg.append(cardFace(card, scheme, middle));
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
