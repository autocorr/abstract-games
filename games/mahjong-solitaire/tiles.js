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

// Tile styles: the colors of the face (lighter with each level, so the
// levels tell apart), the body, and the inks of the drawings, with the
// opacity of the veil over blocked tiles when they are shaded.
export const TILE_STYLES = {
  ivory: {
    name: "Ivory",
    shade: 0.3,
    levels: ["#f2ecdc", "#f7f2e5", "#fbf8ef", "#fdfcf6", "#ffffff"],
    faceEdge: "#8d8168", body: "#cdbb8c", bodyEdge: "#7a6a45", picked: "#ffd966",
    ink: "#1d1d1f", red: "#c62828", green: "#2e7d32", blue: "#1f5fa8", leaf: "#5aa83a",
    purple: "#8e3fb0", orange: "#e08a00", sun: "#f4a300", gold: "#f4c430", autumn: "#b5541c", vein: "#6b2e0b",
  },
  // Styles for the dark theme.
  dusk: {
    name: "Dusk",
    shade: 0.45,
    levels: ["#a89f8a", "#b1a892", "#bab19b", "#c2b9a3", "#cac1ab"],
    faceEdge: "#6f6650", body: "#5d5238", bodyEdge: "#2e2817", picked: "#e0bd4f",
    ink: "#17171a", red: "#9e1c1c", green: "#1f5e26", blue: "#163f78", leaf: "#3d7a26",
    purple: "#6a2a86", orange: "#a35f00", sun: "#b87800", gold: "#c99a1a", autumn: "#8a3d12", vein: "#4a1f08",
  },
  obsidian: {
    name: "Obsidian",
    shade: 0.55,
    levels: ["#23262d", "#292d35", "#2f343d", "#363b45", "#3d434e"],
    faceEdge: "#4b515c", body: "#101216", bodyEdge: "#000000", picked: "#6b5512",
    ink: "#e8eaef", red: "#ff6f61", green: "#4fc98b", blue: "#5aaaff", leaf: "#86d36b",
    purple: "#c38bff", orange: "#ffa34d", sun: "#ffc24d", gold: "#ffd54f", autumn: "#e07a3f", vein: "#5a2208",
  },
  jade: {
    name: "Jade",
    shade: 0.55,
    levels: ["#103a30", "#134236", "#174a3d", "#1b5345", "#205c4d"],
    faceEdge: "#2f6f5e", body: "#0a221c", bodyEdge: "#03100c", picked: "#6b5a1a",
    ink: "#e9f3ea", red: "#ff8a73", green: "#a6f0c0", blue: "#8cc8ff", leaf: "#c9f29b",
    purple: "#d6a2ff", orange: "#ffb357", sun: "#ffd166", gold: "#ffd166", autumn: "#ff9a5c", vein: "#7a3412",
  },
  midnight: {
    name: "Midnight",
    shade: 0.55,
    levels: ["#1a2140", "#1e2648", "#232c51", "#28325a", "#2e3964"],
    faceEdge: "#3c4775", body: "#0b0f22", bodyEdge: "#000000", picked: "#5c4b16",
    ink: "#e3e8ff", red: "#ff7a8a", green: "#5fd8a0", blue: "#80b4ff", leaf: "#9be07a",
    purple: "#c9a0ff", orange: "#ffae5c", sun: "#ffd166", gold: "#ffd166", autumn: "#f08a4b", vein: "#4a1f08",
  },
  lacquer: {
    name: "Lacquer",
    shade: 0.55,
    levels: ["#1f1a19", "#241e1d", "#2a2321", "#302826", "#372e2b"],
    faceEdge: "#5a2a22", body: "#7a1f17", bodyEdge: "#3a0d09", picked: "#5e4a14",
    ink: "#f0d79a", red: "#ff6a55", green: "#6fd08f", blue: "#7ab7ff", leaf: "#a8de7a",
    purple: "#d19bff", orange: "#ffad5a", sun: "#ffcf5c", gold: "#ffd56b", autumn: "#e88848", vein: "#5a2208",
  },
};
export const DEFAULT_TILE_STYLE = "ivory";
const styleOf = (key) => (typeof key === "object" ? key : TILE_STYLES[key] ?? TILE_STYLES[DEFAULT_TILE_STYLE]);
// The face color drawings cut out of (the rings of the Dots, the joints of the Bamboo).
const cut = (c) => c.levels[2];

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

function dot(g, cx, cy, r, color, c) {
  g.append(svgEl("circle", { cx, cy, r, fill: color }));
  g.append(svgEl("circle", { cx, cy, r: r * 0.62, fill: cut(c) }));
  g.append(svgEl("circle", { cx, cy, r: r * 0.3, fill: color }));
}

const DOTS = {
  1: [[30, 40, 19, "red"]],
  2: [[30, 22, 12, "green"], [30, 58, 12, "blue"]],
  3: [[15, 17, 10, "blue"], [30, 40, 10, "red"], [45, 63, 10, "green"]],
  4: [[18, 22, 11, "blue"], [42, 22, 11, "green"], [18, 58, 11, "green"], [42, 58, 11, "blue"]],
  5: [[16, 19, 10, "blue"], [44, 19, 10, "green"], [30, 40, 10, "red"], [16, 61, 10, "green"], [44, 61, 10, "blue"]],
  6: [[19, 16, 9.5, "green"], [41, 16, 9.5, "green"], [19, 40, 9.5, "red"], [41, 40, 9.5, "red"], [19, 64, 9.5, "red"], [41, 64, 9.5, "red"]],
  7: [[14, 12, 7.5, "green"], [30, 21, 7.5, "green"], [46, 30, 7.5, "green"],
    [20, 50, 8.5, "red"], [40, 50, 8.5, "red"], [20, 68, 8.5, "red"], [40, 68, 8.5, "red"]],
  8: [13, 31, 49, 67].flatMap((y) => [[19, y, 8.5, "blue"], [41, y, 8.5, "blue"]]),
  9: [[16, "blue"], [40, "red"], [64, "green"]].flatMap(([y, c]) => [15, 30, 45].map((x) => [x, y, 7.5, c])),
};

// ---- Bamboo ----

function stick(g, cx, cy, len, color, w, c) {
  w ??= 7;
  g.append(svgEl("rect", { x: cx - w / 2, y: cy - len / 2, width: w, height: len, rx: w / 2, fill: color }));
  g.append(svgEl("line", { x1: cx - w / 2, y1: cy, x2: cx + w / 2, y2: cy, stroke: cut(c), "stroke-width": 1.6 }));
  g.append(svgEl("line", { x1: cx, y1: cy - len / 2 + 3, x2: cx, y2: cy + len / 2 - 3, stroke: cut(c), "stroke-width": 1, opacity: 0.6 }));
}

const BAMBOO = {
  2: [[30, 22, 26], [30, 58, 26]],
  3: [[30, 22, 26], [19, 58, 26], [41, 58, 26]],
  4: [[19, 22, 26], [41, 22, 26], [19, 58, 26], [41, 58, 26]],
  5: [[16, 22, 26], [44, 22, 26], [30, 40, 26, "red"], [16, 58, 26], [44, 58, 26]],
  6: [22, 58].flatMap((y) => [16, 30, 44].map((x) => [x, y, 26])),
  7: [[30, 15, 18, "red"], ...[40, 65].flatMap((y) => [16, 30, 44].map((x) => [x, y, 18]))],
  8: [22, 58].flatMap((y) => [12, 24, 36, 48].map((x) => [x, y, 26, "green", 6])),
  9: [15, 40, 65].flatMap((y) => [16, 30, 44].map((x) => [x, y, 18, x === 30 ? "red" : "green"])),
};

// The 1 of Bamboo: one tall stalk with red joints.
function bigStalk(g, c) {
  g.append(svgEl("rect", { x: 24, y: 10, width: 12, height: 60, rx: 6, fill: c.green }));
  for (const y of [25, 40, 55]) g.append(svgEl("rect", { x: 22, y: y - 2, width: 16, height: 4, rx: 2, fill: c.red }));
  g.append(svgEl("path", { d: "M36 30C44 26 48 20 50 14C44 16 38 22 36 30Z", fill: c.green }));
  g.append(svgEl("path", { d: "M24 50C16 46 12 40 10 34C16 36 22 42 24 50Z", fill: c.green }));
}

// ---- Flowers and Seasons ----

const FLOWER_COLORS = ["red", "purple", "orange", "blue"];

function flower(g, color, c) {
  g.append(svgEl("path", { d: "M30 50Q31 62 30 72", stroke: c.green, "stroke-width": 3, fill: "none" }));
  g.append(svgEl("path", { d: "M30 64C22 64 18 60 16 55C23 55 28 58 30 64Z", fill: c.green }));
  for (let k = 0; k < 5; k++) {
    const a = (k * 2 * Math.PI) / 5 - Math.PI / 2;
    g.append(svgEl("circle", { cx: 30 + 10 * Math.cos(a), cy: 38 + 10 * Math.sin(a), r: 8, fill: color }));
  }
  g.append(svgEl("circle", { cx: 30, cy: 38, r: 5, fill: c.gold }));
}

function season(g, n, c) {
  if (n === 1) {   // Spring: a sprout
    g.append(svgEl("path", { d: "M30 70V40", stroke: c.green, "stroke-width": 3.5, fill: "none", "stroke-linecap": "round" }));
    g.append(svgEl("path", { d: "M30 44C18 44 10 36 9 24C21 24 29 32 30 44Z", fill: c.green }));
    g.append(svgEl("path", { d: "M30 50C42 50 50 42 51 30C39 30 31 38 30 50Z", fill: c.leaf }));
  } else if (n === 2) {   // Summer: the sun
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      g.append(svgEl("line", {
        x1: 30 + 13 * Math.cos(a), y1: 42 + 13 * Math.sin(a), x2: 30 + 22 * Math.cos(a), y2: 42 + 22 * Math.sin(a),
        stroke: c.orange, "stroke-width": 3, "stroke-linecap": "round",
      }));
    }
    g.append(svgEl("circle", { cx: 30, cy: 42, r: 10, fill: c.sun }));
  } else if (n === 3) {   // Autumn: a falling leaf
    g.append(svgEl("path", { d: "M30 14C46 26 48 46 32 64C14 50 14 28 30 14Z", fill: c.autumn }));
    g.append(svgEl("path", { d: "M31 20Q31 46 32 72", stroke: c.vein, "stroke-width": 2, fill: "none" }));
    for (const y of [32, 42, 52]) {
      g.append(svgEl("path", { d: `M31 ${y}L22 ${y - 6}M31 ${y}L40 ${y - 6}`, stroke: c.vein, "stroke-width": 1.4, fill: "none" }));
    }
  } else {   // Winter: a snowflake
    const line = (x1, y1, x2, y2, w) => g.append(svgEl("line", { x1, y1, x2, y2, stroke: c.blue, "stroke-width": w, "stroke-linecap": "round" }));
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

function index(g, content, color) {
  const node = text(4, 12, 11, color, content, "Inter, system-ui, sans-serif", 700);
  node.setAttribute("text-anchor", "start");
  g.append(node);
}

// The drawing on the face of tile `t`, in a TILE_W x TILE_H box.
function faceArt(t, indices, c) {
  const g = svgEl("g");
  if (t.suit === "D") {
    for (const [x, y, r, ink] of DOTS[t.n]) dot(g, x, y, r, c[ink], c);
  } else if (t.suit === "B") {
    if (t.n === 1) bigStalk(g, c);
    else for (const [x, y, len, ink = "green", w] of BAMBOO[t.n]) stick(g, x, y, len, c[ink], w, c);
  } else if (t.suit === "C") {
    g.append(text(30, 34, 26, c.ink, NUMERALS[t.n - 1]));
    g.append(text(30, 70, 30, c.red, "萬"));
    if (indices) index(g, String(t.n), c.ink);
  } else if (t.suit === "W") {
    g.append(text(30, 55, 40, c.ink, WINDS[t.n - 1]));
    if (indices) index(g, WIND_LETTERS[t.n - 1], c.ink);
  } else if (t.suit === "R") {
    if (t.n === 1) g.append(text(30, 55, 42, c.red, "中"));
    else if (t.n === 2) g.append(text(30, 55, 40, c.green, "發"));
    else {
      g.append(svgEl("rect", { x: 12, y: 13, width: 36, height: 54, rx: 3, fill: "none", stroke: c.blue, "stroke-width": 3 }));
      g.append(svgEl("rect", { x: 18, y: 19, width: 24, height: 42, rx: 2, fill: "none", stroke: c.blue, "stroke-width": 1.5 }));
    }
  } else if (t.suit === "F") {
    flower(g, c[FLOWER_COLORS[t.n - 1]], c);
    if (indices) index(g, String(t.n), c[FLOWER_COLORS[t.n - 1]]);
  } else {
    season(g, t.n, c);
    if (indices) index(g, String(t.n), c.ink);
  }
  return g;
}

const artCache = new Map();
const art = (t, indices, c) => {
  const key = `${t.suit}${t.n}${indices ? "i" : ""}`;
  if (!artCache.has(c)) artCache.set(c, new Map());
  const cache = artCache.get(c);
  if (!cache.has(key)) cache.set(key, faceArt(t, indices, c));
  return cache.get(key).cloneNode(true);
};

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
  g.append(art(t, indices, c));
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
