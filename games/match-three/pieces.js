// Match Three: drawing the pieces as SVG, and the landing-page thumbnail. Each
// kind has its own shape and its own Okabe-Ito color (chosen to stay apart
// under the common color-vision deficiencies), so either tells them apart.
// With fewer kinds, the last ones are left out. Special pieces sit on a
// diagonally hatched area behind the shape, so it is never covered: a band
// across the cell along the line a line piece clears, a diamond for a bomb.
// The hatching takes the color --m3-mark (black on a light board, white on
// a dark one). An orb is a gray sphere with a white sparkle.

import { svgEl } from "../../common/ui/dom.js";
import { SIZE, newGame } from "./rules.js";

export const PIECE = 100;   // a piece's box, centered on (50, 50)

export const KINDS = [
  { name: "circle", color: "#d55e00" },     // vermilion
  { name: "square", color: "#0072b2" },     // blue
  { name: "leaf", color: "#009e73" },       // green
  { name: "star", color: "#f0e442" },       // yellow
  { name: "diamond", color: "#cc79a7" },    // purple
  { name: "triangle", color: "#56b4e9" },   // sky
  { name: "crescent", color: "#e69f00" },   // orange
];

const SPECIAL_NAMES = { row: "row", col: "column", bomb: "bomb" };

// The piece's name for its accessible label.
export function pieceName(p) {
  if (!p) return "empty";
  if (p.special === "orb") return "orb";
  const name = KINDS[p.kind].name;
  return p.special ? `${name} ${SPECIAL_NAMES[p.special]} piece` : name;
}

const f = (n) => Number(n.toFixed(2));

function starPoints(outer, inner) {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? inner : outer;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    pts.push(`${f(50 + r * Math.cos(a))},${f(54 + r * Math.sin(a))}`);
  }
  return pts.join(" ");
}

// A crescent: a disc less an offset disc, opening to the upper right.
function crescentPath() {
  const R = 37;
  const r = 30;
  const [ox, oy] = [50, 50];
  const [ix, iy] = [ox + 17, oy - 12];
  // The two circles' crossing points.
  const dx = ix - ox;
  const dy = iy - oy;
  const d = Math.hypot(dx, dy);
  const a = (R * R - r * r + d * d) / (2 * d);
  const hh = Math.sqrt(R * R - a * a);
  const mx = ox + (a * dx) / d;
  const my = oy + (a * dy) / d;
  const p1 = [mx + (hh * dy) / d, my - (hh * dx) / d];
  const p2 = [mx - (hh * dy) / d, my + (hh * dx) / d];
  return `M${f(p1[0])} ${f(p1[1])}A${R} ${R} 0 1 0 ${f(p2[0])} ${f(p2[1])}A${r} ${r} 0 0 1 ${f(p1[0])} ${f(p1[1])}Z`;
}

const SHAPES = {
  circle: () => svgEl("circle", { cx: 50, cy: 50, r: 34 }),
  square: () => svgEl("rect", { x: 19, y: 19, width: 62, height: 62, rx: 6 }),
  triangle: () => svgEl("polygon", { points: "50,13 89,80 11,80" }),
  diamond: () => svgEl("polygon", { points: "50,10 82,50 50,90 18,50" }),
  star: () => svgEl("polygon", { points: starPoints(42, 18) }),
  leaf: () => svgEl("path", { d: "M16 84C16 40 40 16 84 16C84 60 60 84 16 84Z" }),
  crescent: () => svgEl("path", { d: crescentPath() }),
};

const EDGE = "rgba(0, 0, 0, 0.45)";

// The hatching behind special pieces, drawn in the whole cell's box (the
// piece itself is inset 7% in it). Its lines x - y = c, c a multiple of
// HATCH, which divides 100, lie on one diagonal grid across the board, so
// neighboring marks join up.
const MARK = "var(--m3-mark, #000)";
const INSET = 7;
const HATCH = 12.5;
const BAND = 44;   // the line piece's band, as a share of the cell
const CELL_TO_FACE = `scale(${PIECE / (PIECE - 2 * INSET)}) translate(${-INSET} ${-INSET})`;
const AREAS = {
  row: () => svgEl("rect", { x: 0, y: 50 - BAND / 2, width: 100, height: BAND }),
  col: () => svgEl("rect", { x: 50 - BAND / 2, y: 0, width: BAND, height: 100 }),
  bomb: () => svgEl("polygon", { points: "50,0 100,50 50,100 0,50" }),
};
let clips = 0;

function hatching(special, markColor) {
  const id = `m3-hatch-${++clips}`;
  const clip = svgEl("clipPath", { id });
  clip.append(AREAS[special]());
  const lines = svgEl("g", {
    "clip-path": `url(#${id})`, "stroke-width": 2.5, "stroke-opacity": 0.6, style: `stroke: ${markColor}`,
  });
  for (let c = -100; c <= 100; c += HATCH) lines.append(svgEl("line", { x1: c - 5, y1: -5, x2: c + 105, y2: 105 }));
  const g = svgEl("g", { class: "m3-mark", transform: CELL_TO_FACE });
  const defs = svgEl("defs");
  defs.append(clip);
  g.append(defs, lines);
  return g;
}

// A piece as a <g> in a PIECE x PIECE box at the origin; `markColor`
// overrides the hatching's color.
export function pieceFace(p, markColor = MARK) {
  const g = svgEl("g");
  if (p.special === "orb") {
    g.append(
      svgEl("circle", { cx: 50, cy: 50, r: 38, fill: "#9aa0a8", stroke: EDGE, "stroke-width": 3 }),
      svgEl("path", { d: "M50 18Q55 45 82 50Q55 55 50 82Q45 55 18 50Q45 45 50 18Z", fill: "#ffffff" }));
    return g;
  }
  if (p.special) g.append(hatching(p.special, markColor));
  const kind = KINDS[p.kind];
  const shape = SHAPES[kind.name]();
  for (const [k, v] of Object.entries({ fill: kind.color, stroke: EDGE, "stroke-width": 3, "stroke-linejoin": "round" })) {
    shape.setAttribute(k, v);
  }
  g.append(shape);
  return g;
}

// A whole <svg> for one piece.
export function pieceSvg(p) {
  const svg = svgEl("svg", { viewBox: `0 0 ${PIECE} ${PIECE}`, class: "m3-face", "aria-hidden": "true" });
  svg.append(pieceFace(p));
  return svg;
}

// The landing-page thumbnail: a seeded board with a few special pieces, on
// the light board (thumbnails keep their colors in either theme).
export function thumbnail(svg) {
  const s = newGame({ seed: 11 });
  s.board[19] = { ...s.board[19], special: "row" };
  s.board[42] = { ...s.board[42], special: "bomb" };
  s.board[29] = { id: 0, kind: -1, special: "orb" };
  const side = SIZE * PIECE;
  svg.setAttribute("viewBox", `-4 -4 ${side + 8} ${side + 8}`);
  svg.append(svgEl("rect", { x: -2, y: -2, width: side + 4, height: side + 4, rx: 20, fill: "#f5f1e8", stroke: "#d8d2c4", "stroke-width": 4 }));
  s.board.forEach((p, i) => {
    const x = (i % SIZE) * PIECE;
    const y = Math.floor(i / SIZE) * PIECE;
    if ((i % SIZE + Math.floor(i / SIZE)) % 2) svg.append(svgEl("rect", { x, y, width: PIECE, height: PIECE, fill: "#ebe5d7" }));
  });
  // Pieces sit inside their cells with the game's margin.
  s.board.forEach((p, i) => {
    const g = pieceFace(p, "#000000");
    g.setAttribute("transform", `translate(${(i % SIZE) * PIECE + INSET} ${Math.floor(i / SIZE) * PIECE + INSET}) scale(${(PIECE - 2 * INSET) / PIECE})`);
    svg.append(g);
  });
}
