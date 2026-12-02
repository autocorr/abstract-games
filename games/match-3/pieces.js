// Match-3: drawing the pieces as SVG, and the landing-page thumbnail. Each
// kind has its own shape and its own Okabe-Ito color (chosen to stay apart
// under the common color-vision deficiencies), so either tells them apart.
// With fewer kinds, the last ones are left out. Special pieces add marks
// in the margin around the shape, so they never cover it: chevrons at both
// ends of the line a line piece clears, corner brackets around the 3x3 a
// bomb clears. The marks take the color --m3-mark (black on a light board,
// white on a dark one). An orb is a gray sphere with a white sparkle.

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

// The marks: drawn for a row piece (turned for a column piece) and for a
// bomb, in the margin outside the shape's 10..90 extent.
const MARK = "var(--m3-mark, #000)";
const CHEVRONS = ["5,42 -2,50 5,58", "11,42 4,50 11,58", "95,42 102,50 95,58", "89,42 96,50 89,58"];
const CORNERS = "M-2 16V-2H16M84 -2H102V16M102 84V102H84M16 102H-2V84";
const markAttrs = (width, color) => ({
  fill: "none", "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", style: `stroke: ${color}`,
});

// A piece as a <g> in a PIECE x PIECE box at the origin; `markColor`
// overrides the marks' color.
export function pieceFace(p, markColor = MARK) {
  const g = svgEl("g");
  if (p.special === "orb") {
    g.append(
      svgEl("circle", { cx: 50, cy: 50, r: 38, fill: "#9aa0a8", stroke: EDGE, "stroke-width": 3 }),
      svgEl("path", { d: "M50 18Q55 45 82 50Q55 55 50 82Q45 55 18 50Q45 45 50 18Z", fill: "#ffffff" }));
    return g;
  }
  const kind = KINDS[p.kind];
  const shape = SHAPES[kind.name]();
  for (const [k, v] of Object.entries({ fill: kind.color, stroke: EDGE, "stroke-width": 3, "stroke-linejoin": "round" })) {
    shape.setAttribute(k, v);
  }
  g.append(shape);
  if (p.special === "row" || p.special === "col") {
    const marks = svgEl("g", { class: "m3-mark", ...(p.special === "col" ? { transform: "rotate(90 50 50)" } : {}) });
    for (const points of CHEVRONS) marks.append(svgEl("polyline", { points, ...markAttrs(3.5, markColor) }));
    g.append(marks);
  }
  if (p.special === "bomb") g.append(svgEl("path", { d: CORNERS, class: "m3-mark", ...markAttrs(4, markColor) }));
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
  // Pieces sit inside their cells with the game's 7% margin.
  s.board.forEach((p, i) => {
    const g = pieceFace(p, "#000000");
    g.setAttribute("transform", `translate(${(i % SIZE) * PIECE + 7} ${Math.floor(i / SIZE) * PIECE + 7}) scale(0.86)`);
    svg.append(g);
  });
}
