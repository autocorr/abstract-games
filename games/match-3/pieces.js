// Match-3: drawing the pieces as SVG, and the landing-page thumbnail. Each
// kind has its own shape and its own Okabe-Ito color (chosen to stay apart
// under the common color-vision deficiencies), so either tells them apart.
// With fewer kinds, the last ones are left out. Special pieces add a white
// mark: a stripe along the line a line piece clears, a ring around a bomb;
// an orb is a gray sphere with no shape.

import { svgEl } from "../../common/ui/dom.js";
import { SIZE, newGame } from "./rules.js";

export const PIECE = 100;   // a piece's box, centered on (50, 50)

export const KINDS = [
  { name: "circle", color: "#d55e00" },     // vermilion
  { name: "square", color: "#0072b2" },     // blue
  { name: "triangle", color: "#009e73" },   // green
  { name: "diamond", color: "#f0e442" },    // yellow
  { name: "star", color: "#cc79a7" },       // purple
  { name: "plus", color: "#56b4e9" },       // sky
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
  plus: () => svgEl("path", { d: "M38 14H62V38H86V62H62V86H38V62H14V38H38Z" }),
  crescent: () => svgEl("path", { d: crescentPath() }),
};

const EDGE = "rgba(0, 0, 0, 0.45)";

// A piece as a <g> in a PIECE x PIECE box at the origin.
export function pieceFace(p) {
  const g = svgEl("g");
  if (p.special === "orb") {
    g.append(
      svgEl("circle", { cx: 50, cy: 50, r: 36, fill: "#b8b8b8", stroke: EDGE, "stroke-width": 3 }),
      svgEl("circle", { cx: 50, cy: 50, r: 24, fill: "#dcdcdc" }),
      svgEl("circle", { cx: 50, cy: 50, r: 12, fill: "#ffffff" }),
      svgEl("circle", { cx: 39, cy: 37, r: 6, fill: "#ffffff", opacity: 0.9 }));
    return g;
  }
  const kind = KINDS[p.kind];
  if (p.special === "bomb") {
    g.append(svgEl("circle", { cx: 50, cy: 50, r: 46, fill: "none", stroke: EDGE, "stroke-width": 9 }),
      svgEl("circle", { cx: 50, cy: 50, r: 46, fill: "none", stroke: "#ffffff", "stroke-width": 5.5 }));
  }
  const shape = SHAPES[kind.name]();
  for (const [k, v] of Object.entries({ fill: kind.color, stroke: EDGE, "stroke-width": 3, "stroke-linejoin": "round" })) {
    shape.setAttribute(k, v);
  }
  g.append(shape);
  if (p.special === "row" || p.special === "col") {
    const bar = p.special === "row" ? { x: 12, y: 43, width: 76, height: 14 } : { x: 43, y: 12, width: 14, height: 76 };
    g.append(svgEl("rect", { ...bar, rx: 7, fill: "#ffffff", stroke: EDGE, "stroke-width": 2 }));
  }
  return g;
}

// A whole <svg> for one piece.
export function pieceSvg(p) {
  const svg = svgEl("svg", { viewBox: `0 0 ${PIECE} ${PIECE}`, class: "m3-face", "aria-hidden": "true" });
  svg.append(pieceFace(p));
  return svg;
}

// The landing-page thumbnail: a seeded board with a few special pieces.
export function thumbnail(svg) {
  const s = newGame({ seed: 11 });
  s.board[19] = { ...s.board[19], special: "row" };
  s.board[42] = { ...s.board[42], special: "bomb" };
  s.board[29] = { id: 0, kind: -1, special: "orb" };
  const side = SIZE * PIECE;
  svg.setAttribute("viewBox", `-10 -10 ${side + 20} ${side + 20}`);
  svg.append(svgEl("rect", { x: -6, y: -6, width: side + 12, height: side + 12, rx: 24, fill: "#3a3f4a" }));
  s.board.forEach((p, i) => {
    const g = pieceFace(p);
    g.setAttribute("transform", `translate(${(i % SIZE) * PIECE} ${Math.floor(i / SIZE) * PIECE})`);
    svg.append(g);
  });
}
