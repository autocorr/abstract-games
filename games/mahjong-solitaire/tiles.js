// Mahjong Solitaire: drawing the tiles as SVG. A tile is a face, TILE_W x
// TILE_H, over its body, which shows DEPTH below and to the right of it as the
// tile's thickness. Each level up is drawn DEPTH up and
// to the left, so stacked tiles show their height. The faces' drawings and
// the tile styles are common/mahjong/art.js.

import { svgEl } from "../../common/ui/dom.js";
import { DEFAULT_TILE_STYLE, TILE_H, TILE_W, faceArt, styleOf } from "../../common/mahjong/art.js";

export { DEFAULT_TILE_STYLE, TILE_H, TILE_STYLES, TILE_W } from "../../common/mahjong/art.js";
export const DEPTH = 8;

// The screen position of a tile at (x, y, z) in half-tile units.
export const tileX = (t) => (t.x * TILE_W) / 2 - t.z * DEPTH;
export const tileY = (t) => (t.y * TILE_H) / 2 - t.z * DEPTH;

// The outline of a tile's body: its rounded face swept DEPTH down and to the
// right, so the rounded top right and bottom left corners join the back
// corners along lines at 45 degrees, as on a real tile.
const EDGE = 0.5;
const RADIUS = 6;
const BODY_PATH = (() => {
  const [x0, y0, x1, y1, r, d] = [EDGE, EDGE, TILE_W - EDGE, TILE_H - EDGE, RADIUS, DEPTH];
  const k = r * (1 - Math.SQRT1_2);   // a corner's 45-degree point, in from the box's corner
  const f = (n) => +n.toFixed(2);
  return [
    `M${f(x0 + r)} ${f(y0)}H${f(x1 - r)}`,
    `A${r} ${r} 0 0 1 ${f(x1 - k)} ${f(y0 + k)}`,
    `L${f(x1 - k + d)} ${f(y0 + k + d)}`,
    `A${r} ${r} 0 0 1 ${f(x1 + d)} ${f(y0 + r + d)}`,
    `V${f(y1 - r + d)}`,
    `A${r} ${r} 0 0 1 ${f(x1 - r + d)} ${f(y1 + d)}`,
    `H${f(x0 + r + d)}`,
    `A${r} ${r} 0 0 1 ${f(x0 + k + d)} ${f(y1 - k + d)}`,
    `L${f(x0 + k)} ${f(y1 - k)}`,
    `A${r} ${r} 0 0 1 ${f(x0)} ${f(y1 - r)}`,
    `V${f(y0 + r)}`,
    `A${r} ${r} 0 0 1 ${f(x0 + r)} ${f(y0)}Z`,
  ].join("");
})();

// A whole tile as a <g> at its place: the body, the face and its drawing.
// `style` is a key of TILE_STYLES or a style object; a picked tile is drawn
// in the style's picked color, and a shaded one under a dark veil of the
// style's shade opacity, strong enough to dim the bright drawings of the
// dark styles.
export function tileNode(t, { indices = true, style = DEFAULT_TILE_STYLE, picked = false, shaded = false } = {}) {
  const c = styleOf(style);
  const face = picked ? c.picked : c.levels[Math.min(t.z, c.levels.length - 1)];
  const g = svgEl("g", { transform: `translate(${tileX(t)} ${tileY(t)})` });
  g.append(svgEl("path", { d: BODY_PATH, fill: c.body, stroke: c.bodyEdge, "stroke-width": 1 }));
  g.append(svgEl("rect", {
    x: EDGE, y: EDGE, width: TILE_W - 2 * EDGE, height: TILE_H - 2 * EDGE, rx: RADIUS,
    fill: face, stroke: c.faceEdge, "stroke-width": 1, class: "mj-face",
  }));
  g.append(faceArt(t, indices, c));
  if (shaded) {
    g.append(svgEl("path", { d: BODY_PATH, fill: "#000", "fill-opacity": c.shade, class: "mj-shade" }));
  }
  return g;
}

// Tiles in drawing order: lower levels first, then from the top left, so
// each tile's thickness is hidden under its neighbors to the right and below.
export const drawOrder = (tiles) => [...tiles].sort((a, b) => a.z - b.z || a.x + a.y - (b.x + b.y) || a.x - b.x);

// The box the tiles of a layout take up: [x, y, width, height].
export function extent(positions) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of positions) {
    x0 = Math.min(x0, tileX(p));
    y0 = Math.min(y0, tileY(p));
    x1 = Math.max(x1, tileX(p) + TILE_W + DEPTH);
    y1 = Math.max(y1, tileY(p) + TILE_H + DEPTH);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

// The landing-page thumbnail: a small stepped pile.
export function thumbnail(svg, style = DEFAULT_TILE_STYLE) {
  const tiles = [];
  const faces = [["D", 5], ["B", 3], ["R", 1], ["C", 8], ["D", 2], ["W", 1], ["B", 7], ["S", 2], ["D", 9], ["R", 2], ["C", 3], ["F", 1], ["B", 1], ["D", 6], ["W", 3]];
  let k = 0;
  const put = (x, y, z) => { const [suit, n] = faces[k++ % faces.length]; tiles.push({ suit, n, x, y, z }); };
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) put(2 * c, 2 * r, 0);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) put(2 + 2 * c, 1 + 2 * r, 1);
  put(3, 2, 2);
  const [x, y, w, h] = extent(tiles);
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${x + (w - side) / 2} ${y + (h - side) / 2} ${side} ${side}`);
  for (const t of drawOrder(tiles)) svg.append(tileNode(t, { indices: false, style }));
}
