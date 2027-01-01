// Boloko's board: the 5x5 square whose walls fold it into one corridor, its
// color schemes and the pieces drawn as stacks of coins. Pure: no DOM.

import { makeBoard } from "../../common/board/graph.js";
import { COIN_COLORS, coinStack } from "../../common/pieces/coins.js";
import { WHITE, BLUE, SPACES, SIDE, TRACK, WALLS, other } from "./rules.js";

const mix = (a, b, t) => {
  const part = (hex, k) => parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16);
  return "#" + [0, 1, 2].map((k) => Math.round(part(a, k) + (part(b, k) - part(a, k)) * t).toString(16).padStart(2, "0")).join("");
};
// The spaces shade from White's end to Blue's.
const shades = (white, blue) => (cell) => mix(white, blue, cell.id / (SPACES - 1));

export const PLAYERS = {
  [WHITE]: { name: "White", fill: COIN_COLORS.white.face, mark: "#0e0f13" },
  [BLUE]: { name: "Blue", fill: COIN_COLORS.blue.face, mark: "#ffffff" },
};

export const colorSchemes = {
  cream: {
    name: "Cream & Sky", cellFill: shades("#fbf3e2", "#b0e1ff"), wall: "#b9bcc0", ink: "#33363b", number: "#6f7780",
    dark: { cellFill: shades("#8a7f6c", "#2f5f80"), wall: "#c9ccd1", ink: "#101216", number: "#d3d7dc" },
  },
};

// Cell i is the track's space i, named from White's end: "1" to "25".
export function buildBoard() {
  return makeBoard(TRACK.map(([x, y], i) => ({
    x, y,
    poly: [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]],
    coord: { col: x, row: y },
    tags: { name: String(i + 1) },
  })), {
    // Along the corridor only: the walls part the other cells side by side.
    neighbours: TRACK.map((_, i) => [i - 1, i + 1].filter((j) => j >= 0 && j < SPACES)),
  });
}

// The side shared by two cells next to each other.
function sharedSide(a, b) {
  const [ax, ay] = TRACK[a], [bx, by] = TRACK[b];
  const x = (ax + bx) / 2, y = (ay + by) / 2;
  return ax === bx ? [[x - 0.5, y], [x + 0.5, y]] : [[x, y - 0.5], [x, y + 0.5]];
}

// The walls: between cells, and round the board but for the corridor's ends.
const L = -0.5, R = SIDE - 0.5;
const SEGMENTS = [
  ...WALLS.map(([a, b]) => sharedSide(a, b)),
  [[L, R], [L, L]], [[L, L], [R - 1, L]], [[L + 1, R], [R, R]], [[R, R], [R, L]],
];

export function boardDecor(board, scheme) {
  const c = scheme || colorSchemes.cream;
  return [
    { segments: SEGMENTS, stroke: c.wall, halo: c.ink, width: 0.05 },
    { texts: board.cells.map(({ x, y, tags }) => ({ x: x - 0.33, y: y - 0.36, text: tags.name })), size: 0.13, fill: c.number, optional: true },
  ];
}

// A space's pieces as a stack of coins, a pinned piece at the bottom. Past
// three the coins are thinner, to fit the cell, and the top one shows how many
// pieces its owner has there.
const THICK = 14, TALLEST = 44;   // in hundredths of a cell
const LABEL_FROM = 4;
const COIN = { [WHITE]: "white", [BLUE]: "blue" };
const images = new Map();

export function pile(pos, id) {
  const under = pos.pin[id];
  const owner = under ? other(under) : pos.n[WHITE][id] ? WHITE : BLUE;
  const count = pos.n[owner][id];
  const coins = [...(under ? [under] : []), ...Array(count).fill(owner)];
  const thick = Math.min(THICK, TALLEST / coins.length);
  const key = coins.join("");
  if (!images.has(key)) images.set(key, coinStack(coins.map((p) => COIN[p]), { thick }));
  const out = [{ id, player: owner, image: images.get(key) }];
  if (count >= LABEL_FROM) {
    // The number on the top face: a plain patch in its color carries it.
    const y = -(coins.length * thick) / 200;
    out.push({ id, player: owner, label: String(count), shadow: false, stroke: 0.001, bar: { width: 0.3, height: 0.24, y, labelSize: 0.3 } });
  }
  return out;
}
