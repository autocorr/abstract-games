// Santorini's pieces as the plain solids of the 2007 set, seen from a low
// angle in the manner of Tak's (common/pieces/slabs.js): square tiles that
// stack up to three levels, a dome on top, and the workers, cubes for White
// and cylinders for Black. Pure: no DOM.
//
// Each image (a data: URL) is a cell square, centered on its cell, and every
// tower stays within its own cell, so that a click always lands on the
// square it seems to:
// towerImage(level) -> 1 to 3 tiles, or for 4 three tiles and a dome.
// workerImage(owner, { shadow }) -> a worker standing on the bare board;
//   raise it by RISE of a cell for each level it stands on.

import { svgImage } from "../../common/pieces/svg-image.js";

const INK = "#0e0f13";
const TILE = { face: "#f4f1e8", side: "#cbc4b3" };
const DOME = { face: "#a9b4bf", side: "#8793a0", shine: "#d3dbe2" };
const COLORS = {
  1: { face: "#ffffff", side: "#e2ddd0", shade: "#bdb6a4" },
  2: { face: "#33373f", side: "#202329" },
};

// Depth is foreshortened by K; heights are not.
const K = 0.62;
const S = 82, T = 12;          // a tile's side and thickness
const G = 68;                  // screen y of the ground at the cell's center
const DOME_R = 27;
const CUBE = 33, CUBE_H = 27;  // a cube's side and its height on screen
const CUBE_TURN = 0.42;        // the angle it is turned by, to show two sides
const CYL_R = 18, CYL_H = 29;  // a cylinder's radius and height

export const RISE = T / 100;

const svg = (shadow, body) => svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
  `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2"/></filter>` +
  `${shadow}<g stroke="${INK}" stroke-width="2.2" stroke-linejoin="round">${body}</g></svg>`);

// A box `w` wide and `h` high, square to the board, its base centered at
// (50, g): its front, then its top.
function box(g, w, h, c, rx) {
  const x = 50 - w / 2, d = (w * K) / 2;
  return `<rect x="${x}" y="${g - h}" width="${w}" height="${h + d}" rx="${rx}" fill="${c.side}"/>` +
    `<rect x="${x}" y="${g - h - d}" width="${w}" height="${2 * d}" rx="${rx}" fill="${c.face}"/>`;
}

// A cube, turned a little: its two sides toward the viewer, then its top.
function cube(g, c) {
  const at = (i, h) => {
    const a = CUBE_TURN + (Math.PI / 2) * i + Math.PI / 4, r = CUBE * Math.SQRT1_2;
    return `${(50 + r * Math.cos(a)).toFixed(1)},${(g - h + r * Math.sin(a) * K).toFixed(1)}`;
  };
  // Corner 0 is the nearest, 1 the left and 3 the right.
  const side = (i, j, fill) => `<polygon points="${at(i, 0)} ${at(j, 0)} ${at(j, CUBE_H)} ${at(i, CUBE_H)}" fill="${fill}"/>`;
  return side(1, 0, c.side) + side(0, 3, c.shade) +
    `<polygon points="${[0, 1, 2, 3].map((i) => at(i, CUBE_H)).join(" ")}" fill="${c.face}"/>`;
}

function dome(g) {
  const r = DOME_R, x0 = 50 - r, x1 = 50 + r;
  return `<path d="M${x0} ${g}A${r} ${r} 0 0 1 ${x1} ${g}A${r} ${r * K} 0 0 1 ${x0} ${g}Z" fill="${DOME.side}"/>` +
    `<ellipse cx="47" cy="${g - 6}" rx="${r * 0.72}" ry="${r * 0.64}" fill="${DOME.face}" stroke="none"/>` +
    `<ellipse cx="42" cy="${g - 13}" rx="${r * 0.3}" ry="${r * 0.2}" fill="${DOME.shine}" stroke="none"/>`;
}

function towerSvg(level) {
  const tiles = Math.min(level, 3), d = (S * K) / 2;
  let body = "";
  for (let i = 0; i < tiles; i++) body += box(G - i * T, S, T, TILE, 2);
  if (level === 4) body += dome(G - 3 * T);
  const cast = `<rect x="${50 - S / 2 + 4}" y="${G - d + 6}" width="${S}" height="${2 * d}" rx="4" fill="#000" opacity="0.3" filter="url(#b)"/>`;
  return svg(cast, body);
}

function workerSvg(owner, shadow) {
  const c = COLORS[owner];
  const x0 = 50 - CYL_R, x1 = 50 + CYL_R, ry = CYL_R * K, top = G - CYL_H;
  const body = owner === 1 ? cube(G, c)
    : `<path d="M${x0} ${top}V${G}A${CYL_R} ${ry} 0 0 0 ${x1} ${G}V${top}" fill="${c.side}"/>` +
      `<ellipse cx="50" cy="${top}" rx="${CYL_R}" ry="${ry}" fill="${c.face}"/>`;
  const cast = `<ellipse cx="55" cy="${G + 5}" rx="${CYL_R + 2}" ry="${ry + 1}" fill="#000" opacity="0.3" filter="url(#b)"/>`;
  return svg(shadow ? cast : "", body);
}

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

export const towerImage = (level) => cached(`t${level}`, () => towerSvg(level));
export const workerImage = (owner, { shadow = true } = {}) => cached(`w${owner}${shadow}`, () => workerSvg(owner, shadow));
