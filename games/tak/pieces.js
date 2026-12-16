// Tak's pieces as square stones seen from a low angle, in the manner of the
// coins of common/pieces/coins.js: a flat stone is a square slab lying
// square to the board, a standing stone the same slab stood on edge and
// turned diagonally, a capstone a round piece taller than a slab. Pure: no
// DOM.
//
// stackImage(owners, top, { lift, halo }) -> an image (a data: URL) a cell
// wide and STACK_H cells tall, centered on the cell: the pieces listed
// bottom to top by owner (1 white, 2 black), the topmost of kind `top`
// ("flat", "wall" or "cap"), standing on the level a single slab would
// centered in the cell. Slabs thin as the stack grows, so that tall stacks
// stay within the image, which reaches 0.7 of a cell into the square behind. `lift` raises the pile
// (in units of a cell's hundredth) over its shadow, as when carried, and
// `halo` outlines it in that color.
// pieceImage(owner, kind) -> a single piece, a cell square, for the hands.

import { svgImage } from "../../common/pieces/svg-image.js";

export const STACK_H = 2.4;

const COLORS = {
  1: { face: "#f2f2f0", side: "#d9d4c4", shade: "#c4bea9" },
  2: { face: "#202329", side: "#5c5a55", shade: "#4a4844" },
};
const INK = "#0e0f13";

// Depth is foreshortened by K; heights are not.
const K = 0.55;
const S = 66, T = 12;            // a slab's side and thickness
const WALL_L = 50, WALL_T = 15;  // a standing stone's length (and height) and thickness
const CAP_R = 27, CAP_H = 30;    // a capstone's radius and height
const MIN_T = 3;                 // the thinnest a slab is drawn in a tall stack

const pts = (list) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

// A slab square to the board, its plan centered at screen (50, g) on the
// ground, `t` thick.
function slab(g, t, c) {
  const x0 = 50 - S / 2, x1 = 50 + S / 2, d = (S * K) / 2;
  // Thin slabs in a tall stack get thinner outlines.
  const w = t < T ? ` stroke-width="${Math.max(1, t * 0.3).toFixed(2)}"` : "";
  return `<g${w}><path d="M${x0} ${g - t + d}V${g + d - 3}Q${x0} ${g + d} ${x0 + 3} ${g + d}H${x1 - 3}Q${x1} ${g + d} ${x1} ${g + d - 3}V${g - t + d}Z" fill="${c.side}"/>` +
    `<rect x="${x0}" y="${g - t - d}" width="${S}" height="${2 * d}" rx="3" fill="${c.face}"/></g>`;
}

// A standing stone's footprint, WALL_L x WALL_T turned 45 degrees: plan
// corners (x right, z away), counter-clockwise from the front.
const WALL_PLAN = (() => {
  const r = Math.SQRT1_2;
  const u = [r * WALL_L / 2, r * WALL_L / 2], v = [-r * WALL_T / 2, r * WALL_T / 2];
  return [[-u[0] - v[0], -u[1] - v[1]], [u[0] - v[0], u[1] - v[1]], [u[0] + v[0], u[1] + v[1]], [-u[0] + v[0], -u[1] + v[1]]];
})();

// A standing stone, WALL_L tall: its two faces toward the viewer and its top.
function wall(g, c) {
  const plan = WALL_PLAN;
  const at = ([x, z], h) => [50 + x, g - z * K - h];
  const faces = [];
  for (let i = 0; i < 4; i++) {
    const a = plan[i], b = plan[(i + 1) % 4];
    // Outward normal of edge a->b for a counter-clockwise outline: (dz, -dx).
    const nz = -(b[0] - a[0]);
    if (nz >= 0) continue;   // faces away
    const nx = b[1] - a[1];
    faces.push(`<polygon points="${pts([at(a, 0), at(b, 0), at(b, WALL_L), at(a, WALL_L)])}" fill="${nx > 0 ? c.shade : c.side}"/>`);
  }
  return faces.join("") + `<polygon points="${pts(plan.map((p) => at(p, WALL_L)))}" fill="${c.face}"/>`;
}

// A capstone: a short cylinder with a slightly domed top.
function cap(g, c) {
  const ry = CAP_R * K, x0 = 50 - CAP_R, x1 = 50 + CAP_R, top = g - CAP_H;
  return `<path d="M${x0} ${top}V${g}A${CAP_R} ${ry} 0 0 0 ${x1} ${g}V${top}" fill="${c.side}"/>` +
    `<ellipse cx="50" cy="${top}" rx="${CAP_R}" ry="${ry}" fill="${c.face}"/>` +
    `<ellipse cx="50" cy="${top - 1}" rx="${CAP_R * 0.55}" ry="${ry * 0.55}" fill="none" stroke="${c.side}" stroke-width="2.5"/>`;
}

// How far a piece of kind `top` rises above its ground (from the ground at
// its plan center to its highest point).
const RISE = {
  flat: () => (T + (S * K) / 2),
  wall: () => WALL_L + ((WALL_L + WALL_T) * Math.SQRT1_2 / 2) * K,
  cap: () => CAP_H + CAP_R * K,
};

// The soft shadow of a piece of kind `kind` standing on the ground at
// screen y `g`: its footprint, cast toward the viewer and to the right.
function shadow(kind, g, opacity) {
  const dx = 5, dy = 10, attrs = `fill="#000" opacity="${opacity}" filter="url(#b)"`;
  if (kind === "cap") return `<ellipse cx="${50 + dx}" cy="${g + dy}" rx="${CAP_R + 1}" ry="${CAP_R * K + 1}" ${attrs}/>`;
  if (kind === "wall") return `<polygon points="${pts(WALL_PLAN.map(([x, z]) => [50 + dx + x * 1.08, g + dy - z * K * 1.08]))}" ${attrs}/>`;
  const d = (S * K) / 2;
  return `<rect x="${50 - S / 2 + dx}" y="${g - d + dy}" width="${S}" height="${2 * d}" rx="5" ${attrs}/>`;
}

function stackSvg(owners, top, height, { lift = 0, halo = null } = {}) {
  const n = owners.length;
  const mid = 50 * height;
  // The ground of a lone slab centered in the cell.
  const g0 = mid + T / 2 - lift;
  const below = n - 1;
  // The pile may rise to the image's top, less a margin (and any lift).
  const room = g0 - 3;
  const t = below ? Math.max(MIN_T, Math.min(T, (room - RISE[top]()) / below)) : T;
  const d = (S * K) / 2;
  let body = "";
  for (let i = 0; i < n - 1; i++) body += slab(g0 - i * t, t, COLORS[owners[i]]);
  const g = g0 - (n - 1) * t, c = COLORS[owners[n - 1]];
  body += top === "wall" ? wall(g, c) : top === "cap" ? cap(g, c) : slab(g, T, c);
  let outline = "";
  if (halo) {
    // The pile's silhouette, widened.
    const w = 7, highest = g - RISE[top]();
    outline = `<rect x="${50 - S / 2 - w}" y="${highest - w}" width="${S + 2 * w}" height="${g0 + d - highest + 2 * w}" rx="${8 + w}" fill="${halo}"/>`;
  }
  // The shadow of the bottom piece, on the ground under any lift.
  const cast = shadow(n === 1 ? top : "flat", mid + T / 2, lift ? 0.18 : 0.3);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${100 * height}">` +
    `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.5"/></filter>` +
    cast + outline +
    `<g stroke="${INK}" stroke-width="2.6" stroke-linejoin="round">${body}</g></svg>`;
}

const cache = new Map();
export function stackImage(owners, top, opts = {}) {
  const key = `${owners}|${top}|${opts.lift || 0}|${opts.halo || ""}`;
  if (!cache.has(key)) cache.set(key, svgImage(stackSvg([...owners].map(Number), top, STACK_H, opts)));
  return cache.get(key);
}

// One piece in a square image, for the hands; a standing stone or a
// capstone is set a little lower, so that it fits.
export function pieceImage(owner, kind) {
  const key = `hand|${owner}|${kind}`;
  if (!cache.has(key)) {
    const svg = stackSvg([owner], kind, 1);
    const shift = kind === "wall" ? 18 : kind === "cap" ? 8 : 0;
    cache.set(key, svgImage(svg.replace(/<svg ([^>]*)viewBox="0 0 100 100">/, `<svg $1viewBox="0 ${-shift} 100 100">`)));
  }
  return cache.get(key);
}
