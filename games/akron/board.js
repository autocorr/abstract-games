// How Akron looks: glass balls seen from straight above, stacked in the holes
// of a wooden board whose frame shows each player's sides. Pure: no DOM.

import { svgImage } from "../../common/pieces/svg-image.js";

const FRAME = 0.5;             // the frame's width, in cells
const FRAME_STROKE = "#0e0f13";
const HALO = "#ffd54f";

const circle = (x, y, r, k = 28) => Array.from({ length: k }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / k), y + r * Math.sin((2 * Math.PI * i) / k)]);

export function boardDecor(board) {
  const n = board.n, a = -0.5, b = n - 0.5, o = a - FRAME, e = b + FRAME;
  const quad = (...pts) => pts.map(([x, y]) => [x, -y]);
  const holes = board.cells.filter((c) => !c.tags.gap);
  const mid = FRAME / 2 + 0.5, files = [], ranks = [];
  for (let i = 0; i < n; i++) {
    const file = "abcdefghijklmnopqrstuvwxyz"[i];
    files.push({ x: i, y: mid, text: file }, { x: i, y: -(n - 1 + mid), text: file });
    ranks.push({ x: -mid, y: -i, text: `${i + 1}` }, { x: n - 1 + mid, y: -i, text: `${i + 1}` });
  }
  return [
    { polygons: [quad([o, o], [a, a], [a, b], [o, e]), quad([e, o], [b, a], [b, b], [e, e])], fill: "#202329", stroke: FRAME_STROKE, width: 0.03 },
    { polygons: [quad([o, o], [a, a], [b, a], [e, o]), quad([o, e], [a, b], [b, b], [e, e])], fill: "#f2f2f0", stroke: FRAME_STROKE, width: 0.03 },
    { polygons: holes.map((c) => circle(c.x, c.y, 0.17)), fill: "rgba(70, 45, 10, 0.32)", tiles: true },
    { polygons: holes.map((c) => circle(c.x + 0.012, c.y + 0.03, 0.135)), fill: "rgba(70, 45, 10, 0.25)", tiles: true },
    { texts: files, size: 0.26, fill: "#3a3f4a" },
    { texts: ranks, size: 0.26, fill: "#d5d7dc" },
  ];
}

// A ball, a little lighter at each level up (k: 0 on the board, 1 at the top).
function ball(player, k) {
  const mix = (a, b) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;
  const [light, body, rim, edge] = player === 1
    ? [mix([118, 124, 138], [176, 184, 200]), mix([40, 44, 52], [74, 82, 98]), mix([14, 15, 19], [34, 38, 48]), "#08090b"]
    : ["#ffffff", mix([232, 232, 228], [252, 252, 250]), mix([176, 176, 170], [214, 214, 210]), "#4b4e55"];
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<radialGradient id="g" cx="0.36" cy="0.3" r="0.75"><stop offset="0" stop-color="${light}"/><stop offset="0.42" stop-color="${body}"/><stop offset="1" stop-color="${rim}"/></radialGradient>
<circle cx="50" cy="50" r="48.5" fill="url(#g)" stroke="${edge}" stroke-width="2.5"/></svg>`);
}

// The shadow a raised ball casts on those under it.
const SHADOW = svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<radialGradient id="s"><stop offset="0.6" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<circle cx="50" cy="50" r="50" fill="url(#s)"/></svg>`);

const SHADES = 4;   // levels above this look alike
const BALLS = [1, 2].map((p) => Array.from({ length: SHADES }, (_, i) => ball(p, i / (SHADES - 1))));

// The balls in the order to draw them, a level at a time from the bottom;
// `chosen` is the point of a ball to outline.
export function piecesAt(s, chosen = -1) {
  const g = s.board.geometry, out = [];
  let level = -1, shadows = [], balls = [];
  for (let p = 0; p <= g.size; p++) {
    if (p === g.size || g.level[p] !== level) {
      out.push(...shadows, ...balls);
      shadows = []; balls = [];
      level = g.level[p];
      if (p === g.size) break;
    }
    const player = s.balls[p];
    if (!player) continue;
    const id = g.column[p];
    if (level) shadows.push({ id, player, image: SHADOW, imageSize: [1.3, 1.3], offset: [0.03, 0.07] });
    balls.push({ id, player, image: BALLS[player - 1][Math.min(level, SHADES - 1)], ...(p === chosen ? { halo: HALO } : {}) });
  }
  return out;
}
