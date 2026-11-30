// Mahjong Solitaire: drawing the tiles as SVG. A tile is a face, TILE_W x
// TILE_H, over its body, which shows DEPTH below and to the right of it as the
// tile's thickness. Each level up is drawn DEPTH up and
// to the left, so stacked tiles show their height.
//
// Dots and Bamboo are drawn as shapes. Characters, Winds and the Red and
// Green Dragons are Chinese characters in the page's CJK font; with indices
// on, those tiles (and the Flowers and Seasons) also show a small Arabic
// numeral or the Wind's initial in the top left corner.

import { svgEl } from "../../common/ui/dom.js";

export const TILE_W = 60;
export const TILE_H = 80;
export const DEPTH = 8;

const FACE = "#fbf8ef";
// Faces lighten a little with each level, so the levels tell apart.
const LEVEL_FACES = ["#f2ecdc", "#f7f2e5", "#fbf8ef", "#fdfcf6", "#ffffff"];
const FACE_EDGE = "#8d8168";
const BODY = "#cdbb8c";
const BODY_EDGE = "#7a6a45";
const INK = "#1d1d1f";
const RED = "#c62828";
const GREEN = "#2e7d32";
const BLUE = "#1f5fa8";
const CJK = '"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "Noto Sans CJK SC", serif';

// The screen position of a tile at (x, y, z) in half-tile units.
export const tileX = (t) => (t.x * TILE_W) / 2 - t.z * DEPTH;
export const tileY = (t) => (t.y * TILE_H) / 2 - t.z * DEPTH;

const text = (x, y, size, fill, content, family = CJK, weight = 700) => {
  const node = svgEl("text", {
    x, y, "font-size": size, fill, "text-anchor": "middle", "font-family": family, "font-weight": weight,
  });
  node.textContent = content;
  return node;
};

// ---- Dots ----

function dot(g, cx, cy, r, color) {
  g.append(svgEl("circle", { cx, cy, r, fill: color }));
  g.append(svgEl("circle", { cx, cy, r: r * 0.62, fill: FACE }));
  g.append(svgEl("circle", { cx, cy, r: r * 0.3, fill: color }));
}

const DOTS = {
  1: [[30, 40, 19, RED]],
  2: [[30, 22, 12, GREEN], [30, 58, 12, BLUE]],
  3: [[15, 17, 10, BLUE], [30, 40, 10, RED], [45, 63, 10, GREEN]],
  4: [[18, 22, 11, BLUE], [42, 22, 11, GREEN], [18, 58, 11, GREEN], [42, 58, 11, BLUE]],
  5: [[16, 19, 10, BLUE], [44, 19, 10, GREEN], [30, 40, 10, RED], [16, 61, 10, GREEN], [44, 61, 10, BLUE]],
  6: [[19, 16, 9.5, GREEN], [41, 16, 9.5, GREEN], [19, 40, 9.5, RED], [41, 40, 9.5, RED], [19, 64, 9.5, RED], [41, 64, 9.5, RED]],
  7: [[14, 12, 7.5, GREEN], [30, 21, 7.5, GREEN], [46, 30, 7.5, GREEN],
    [20, 50, 8.5, RED], [40, 50, 8.5, RED], [20, 68, 8.5, RED], [40, 68, 8.5, RED]],
  8: [13, 31, 49, 67].flatMap((y) => [[19, y, 8.5, BLUE], [41, y, 8.5, BLUE]]),
  9: [[16, BLUE], [40, RED], [64, GREEN]].flatMap(([y, c]) => [15, 30, 45].map((x) => [x, y, 7.5, c])),
};

// ---- Bamboo ----

function stick(g, cx, cy, len, color, w = 7) {
  g.append(svgEl("rect", { x: cx - w / 2, y: cy - len / 2, width: w, height: len, rx: w / 2, fill: color }));
  g.append(svgEl("line", { x1: cx - w / 2, y1: cy, x2: cx + w / 2, y2: cy, stroke: FACE, "stroke-width": 1.6 }));
  g.append(svgEl("line", { x1: cx, y1: cy - len / 2 + 3, x2: cx, y2: cy + len / 2 - 3, stroke: FACE, "stroke-width": 1, opacity: 0.6 }));
}

const BAMBOO = {
  2: [[30, 22, 26], [30, 58, 26]],
  3: [[30, 22, 26], [19, 58, 26], [41, 58, 26]],
  4: [[19, 22, 26], [41, 22, 26], [19, 58, 26], [41, 58, 26]],
  5: [[16, 22, 26], [44, 22, 26], [30, 40, 26, RED], [16, 58, 26], [44, 58, 26]],
  6: [22, 58].flatMap((y) => [16, 30, 44].map((x) => [x, y, 26])),
  7: [[30, 15, 18, RED], ...[40, 65].flatMap((y) => [16, 30, 44].map((x) => [x, y, 18]))],
  8: [22, 58].flatMap((y) => [12, 24, 36, 48].map((x) => [x, y, 26, GREEN, 6])),
  9: [15, 40, 65].flatMap((y) => [16, 30, 44].map((x) => [x, y, 18, x === 30 ? RED : GREEN])),
};

// The 1 of Bamboo: one tall stalk with red joints.
function bigStalk(g) {
  g.append(svgEl("rect", { x: 24, y: 10, width: 12, height: 60, rx: 6, fill: GREEN }));
  for (const y of [25, 40, 55]) g.append(svgEl("rect", { x: 22, y: y - 2, width: 16, height: 4, rx: 2, fill: RED }));
  g.append(svgEl("path", { d: "M36 30C44 26 48 20 50 14C44 16 38 22 36 30Z", fill: GREEN }));
  g.append(svgEl("path", { d: "M24 50C16 46 12 40 10 34C16 36 22 42 24 50Z", fill: GREEN }));
}

// ---- Flowers and Seasons ----

const FLOWER_COLORS = [RED, "#8e3fb0", "#e08a00", BLUE];

function flower(g, color) {
  g.append(svgEl("path", { d: "M30 50Q31 62 30 72", stroke: GREEN, "stroke-width": 3, fill: "none" }));
  g.append(svgEl("path", { d: "M30 64C22 64 18 60 16 55C23 55 28 58 30 64Z", fill: GREEN }));
  for (let k = 0; k < 5; k++) {
    const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
    g.append(svgEl("circle", { cx: 30 + 10 * Math.cos(a), cy: 38 + 10 * Math.sin(a), r: 8, fill: color }));
  }
  g.append(svgEl("circle", { cx: 30, cy: 38, r: 5, fill: "#f4c430" }));
}

function season(g, n) {
  if (n === 1) {   // Spring: a sprout
    g.append(svgEl("path", { d: "M30 70V40", stroke: GREEN, "stroke-width": 3.5, fill: "none", "stroke-linecap": "round" }));
    g.append(svgEl("path", { d: "M30 44C18 44 10 36 9 24C21 24 29 32 30 44Z", fill: GREEN }));
    g.append(svgEl("path", { d: "M30 50C42 50 50 42 51 30C39 30 31 38 30 50Z", fill: "#5aa83a" }));
  } else if (n === 2) {   // Summer: the sun
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      g.append(svgEl("line", {
        x1: 30 + 13 * Math.cos(a), y1: 42 + 13 * Math.sin(a), x2: 30 + 22 * Math.cos(a), y2: 42 + 22 * Math.sin(a),
        stroke: "#e08a00", "stroke-width": 3, "stroke-linecap": "round",
      }));
    }
    g.append(svgEl("circle", { cx: 30, cy: 42, r: 10, fill: "#f4a300" }));
  } else if (n === 3) {   // Autumn: a falling leaf
    g.append(svgEl("path", { d: "M30 14C46 26 48 46 32 64C14 50 14 28 30 14Z", fill: "#b5541c" }));
    g.append(svgEl("path", { d: "M31 20Q31 46 32 72", stroke: "#6b2e0b", "stroke-width": 2, fill: "none" }));
    for (const y of [32, 42, 52]) {
      g.append(svgEl("path", { d: `M31 ${y}L22 ${y - 6}M31 ${y}L40 ${y - 6}`, stroke: "#6b2e0b", "stroke-width": 1.4, fill: "none" }));
    }
  } else {   // Winter: a snowflake
    const line = (x1, y1, x2, y2, w) => g.append(svgEl("line", { x1, y1, x2, y2, stroke: BLUE, "stroke-width": w, "stroke-linecap": "round" }));
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 2;
      line(30, 42, 30 + 22 * Math.cos(a), 42 + 22 * Math.sin(a), 3);
      const [ex, ey] = [30 + 13 * Math.cos(a), 42 + 13 * Math.sin(a)];
      for (const b of [0.75, -0.75]) line(ex, ey, ex + 8 * Math.cos(a + b), ey + 8 * Math.sin(a + b), 2);
    }
  }
}

// ---- faces ----

const NUMERALS = "一二三四五六七八九";
const WINDS = "東南西北";
const WIND_LETTERS = "ESWN";

function index(g, content, color = INK) {
  const node = text(4, 12, 11, color, content, "Inter, system-ui, sans-serif", 700);
  node.setAttribute("text-anchor", "start");
  g.append(node);
}

// The drawing on the face of tile `t`, in a TILE_W x TILE_H box.
function faceArt(t, indices) {
  const g = svgEl("g");
  if (t.suit === "D") {
    for (const [x, y, r, c] of DOTS[t.n]) dot(g, x, y, r, c);
  } else if (t.suit === "B") {
    if (t.n === 1) bigStalk(g);
    else for (const [x, y, len, c = GREEN, w] of BAMBOO[t.n]) stick(g, x, y, len, c, w);
  } else if (t.suit === "C") {
    g.append(text(30, 34, 26, INK, NUMERALS[t.n - 1]));
    g.append(text(30, 70, 30, RED, "萬"));
    if (indices) index(g, String(t.n));
  } else if (t.suit === "W") {
    g.append(text(30, 55, 40, INK, WINDS[t.n - 1]));
    if (indices) index(g, WIND_LETTERS[t.n - 1]);
  } else if (t.suit === "R") {
    if (t.n === 1) g.append(text(30, 55, 42, RED, "中"));
    else if (t.n === 2) g.append(text(30, 55, 40, GREEN, "發"));
    else {
      g.append(svgEl("rect", { x: 12, y: 13, width: 36, height: 54, rx: 3, fill: "none", stroke: BLUE, "stroke-width": 3 }));
      g.append(svgEl("rect", { x: 18, y: 19, width: 24, height: 42, rx: 2, fill: "none", stroke: BLUE, "stroke-width": 1.5 }));
    }
  } else if (t.suit === "F") {
    flower(g, FLOWER_COLORS[t.n - 1]);
    if (indices) index(g, String(t.n), FLOWER_COLORS[t.n - 1]);
  } else {
    season(g, t.n);
    if (indices) index(g, String(t.n));
  }
  return g;
}

const artCache = new Map();
const art = (t, indices) => {
  const key = `${t.suit}${t.n}${indices ? "i" : ""}`;
  if (!artCache.has(key)) artCache.set(key, faceArt(t, indices));
  return artCache.get(key).cloneNode(true);
};

// A whole tile as a <g> at its place: the body, the face and its drawing.
// `face` overrides the face color (a picked tile).
export function tileNode(t, { indices = true, face = LEVEL_FACES[t.z] ?? FACE } = {}) {
  const g = svgEl("g", { transform: `translate(${tileX(t)} ${tileY(t)})` });
  const [w, h, d] = [TILE_W - 0.5, TILE_H - 0.5, DEPTH];
  g.append(svgEl("path", {
    d: `M3 0.5H${w - 3}L${w + d} ${d + 3}V${h + d}H${d + 3}L0.5 ${h - 3}Z`,
    fill: BODY, stroke: BODY_EDGE, "stroke-width": 1, "stroke-linejoin": "round",
  }));
  g.append(svgEl("rect", { x: 0.5, y: 0.5, width: TILE_W - 1, height: TILE_H - 1, rx: 6, fill: face, stroke: FACE_EDGE, "stroke-width": 1, class: "mj-face" }));
  g.append(art(t, indices));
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
export function thumbnail(svg) {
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
  for (const t of drawOrder(tiles)) svg.append(tileNode(t, { indices: false }));
}
