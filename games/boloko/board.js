// Boloko's board: the 5x5 square whose walls fold it into one corridor, its
// color schemes and the pieces drawn as piles of discs. Pure: no DOM.

import { makeBoard } from "../../common/board/graph.js";
import { WHITE, BLUE, SPACES, SIDE, TRACK, WALLS, other } from "./rules.js";

const mix = (a, b, t) => {
  const part = (hex, k) => parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16);
  return "#" + [0, 1, 2].map((k) => Math.round(part(a, k) + (part(b, k) - part(a, k)) * t).toString(16).padStart(2, "0")).join("");
};
// The spaces shade from White's end to Blue's.
const shades = (white, blue) => (cell) => mix(white, blue, cell.id / (SPACES - 1));

export const PLAYERS = {
  [WHITE]: { name: "White", fill: "#fffff2", mark: "#0e0f13" },
  [BLUE]: { name: "Blue", fill: "#0a7cf5", mark: "#ffffff" },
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

// A space's pieces as a pile of discs, each a little further up than the one
// below, closer together as the pile grows; a tall pile is labelled with the
// number of pieces its owner has on it.
const DISC = 0.68, GAP = 0.11, SPREAD = 0.26;
const LABEL_FROM = 3;

export function pile(pos, id) {
  const under = pos.pin[id];
  const owner = under ? other(under) : pos.n[WHITE][id] ? WHITE : BLUE;
  const count = pos.n[owner][id];
  const discs = under ? [under] : [];
  for (let k = 0; k < count; k++) discs.push(owner);
  const gap = Math.min(GAP, SPREAD / (discs.length - 1));
  const out = discs.map((player, k) => ({
    id, player, size: DISC, shadow: false, offset: [0, ((discs.length - 1) / 2 - k) * gap],
  }));
  if (count >= LABEL_FROM) out[out.length - 1].label = String(count);
  return out;
}
