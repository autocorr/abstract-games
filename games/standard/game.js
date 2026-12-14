// Standard: a sandbox (see "Sandboxes" in ARCHITECTURE.md) on the usual
// boards: squares, hexagons (a hex-hex board, a rhombus or a triangle) and
// Cairo pentagons, each in a range of sizes. Pure: no DOM until a page
// mounts it.
//
// Cells take close shades of sand along each board's own coloring: a
// checkerboard of squares, the 3-coloring of hexagons, the two orientations
// of Cairo pentagons.

import { squareBoard } from "../../common/board/square.js";
import { hexHexBoard, rhombusBoard, triangleBoard } from "../../common/board/hex.js";
import { cairoBoard, cairoCentres } from "../../common/board/cairo.js";
import { sandboxThumbnail } from "../../common/sandbox/thumbnail.js";

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// Cairo patches: the pentagons within a square (turned to sit square on the
// screen) around a square of the tiling, at the sizes where the cut leaves a
// clean square patch: 2(k + 1)(k + 2) pentagons.
const CAIRO_TURN = -30;
const CAIRO_SIZES = range(2, 9).map((k) => 2 * (k + 1) * (k + 2));
const cairoCuts = (() => {
  const c = Math.cos((CAIRO_TURN * Math.PI) / 180), s = Math.sin((CAIRO_TURN * Math.PI) / 180);
  const reach = ([x, y]) => Math.max(Math.abs(x * c - y * s), Math.abs(x * s + y * c));
  const centres = cairoCentres(12).sort((a, b) => reach(a) - reach(b));
  const cuts = new Map();
  for (const n of CAIRO_SIZES) cuts.set(n, centres.slice(0, n));
  return cuts;
})();

const SHAPES = {
  square: {
    label: "Square", sizes: range(5, 19), default: 9, sizeLabel: (n) => `${n} × ${n}`,
    build: (n) => squareBoard({ cols: n }), shade: (cell) => (cell.tags.dark ? 1 : 0),
  },
  hexhex: {
    label: "Hex-hex", sizes: range(3, 10), default: 6, sizeLabel: (n) => `Side ${n} · ${3 * n * (n - 1) + 1}`,
    build: (n) => hexHexBoard(n), shade: (cell) => cell.tags.tri,
  },
  rhombus: {
    label: "Rhombus", sizes: range(5, 19), default: 11, sizeLabel: (n) => `${n} × ${n}`,
    build: (n) => rhombusBoard(n, { rotate: -30 }), shade: (cell) => cell.tags.tri,
  },
  triangle: {
    label: "Triangle", sizes: range(5, 19), default: 11, sizeLabel: (n) => `Side ${n} · ${(n * (n + 1)) / 2}`,
    build: (n) => triangleBoard(n), shade: (cell) => cell.tags.tri,
  },
  cairo: {
    label: "Cairo", sizes: CAIRO_SIZES, default: 84, sizeLabel: (n) => `${n}`,
    build: (n) => cairoBoard(cairoCuts.get(n), { rotate: CAIRO_TURN }), shade: (cell) => cell.tags.tone,
  },
};

const SAND = {
  light: ["#efd9a4", "#e7cd93", "#ebd39c"],
  dark: ["#8e6e58", "#84654f", "#896a54"],
};

const boards = new Map();
function createBoard({ shape, size }) {
  const key = `${shape}/${size}`;
  if (!boards.has(key)) {
    const board = SHAPES[shape].build(size);
    for (const cell of board.cells) cell.tags.shade = SHAPES[shape].shade(cell);
    boards.set(key, board);
  }
  return boards.get(key);
}

export const sandbox = {
  id: "standard",
  title: "Standard",
  options: {
    shape: { label: "Board", choices: Object.entries(SHAPES).map(([value, s]) => ({ value, label: s.label })), default: "square" },
    size: {
      label: "Board size",
      choices: ({ shape }) => SHAPES[shape].sizes.map((n) => ({ value: n, label: SHAPES[shape].sizeLabel(n) })),
      default: ({ shape }) => SHAPES[shape].default,
    },
  },
  createBoard,
  cellFill: (cell, dark) => SAND[dark ? "dark" : "light"][cell.tags.shade],
};

export const thumbnail = sandboxThumbnail(sandbox);
