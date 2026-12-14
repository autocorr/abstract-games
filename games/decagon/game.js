// Decagon: a sandbox (see "Sandboxes" in ARCHITECTURE.md) on rhombus
// tilings of the regular decagon. Pure: no DOM until a page mounts it.
//
// The board is a 5-fold symmetric tiling of the decagon by thick (72
// degree) and thin (36 degree) rhombi, half of each: 40, 90 or 160 cells
// (sides 2, 3 and 4). boards.js lists every such tiling of the two smaller
// decagons (9 and 413, counting a turned or mirrored tiling once) and a
// sample of 500 of the largest; tiling.js builds one from its code. Thick
// and thin cells take two close shades of sand.

import { makeBoard } from "../../common/board/graph.js";
import { sandboxThumbnail } from "../../common/sandbox/thumbnail.js";
import { replayTiling, tilingCells } from "./tiling.js";
import { BOARDS } from "./boards.js";

const SIDES = { 40: 2, 90: 3, 160: 4 };
const SAND = { light: { thick: "#efd9a4", thin: "#e7cd93" }, dark: { thick: "#8e6e58", thin: "#84654f" } };

// The boards of a size, numbered from 1 and labelled with their symmetry.
const boardChoices = (size) => BOARDS[SIDES[size]].map(([, sym], i) => ({ value: i + 1, label: `${i + 1} · ${sym}` }));

const boards = new Map();
function createBoard({ size, board: n }) {
  const key = `${size}/${n}`;
  if (!boards.has(key)) {
    const [code, sym] = BOARDS[SIDES[size]][n - 1];
    const cells = tilingCells(replayTiling(SIDES[size], code)).map(({ poly, thick }) => ({
      poly, x: poly.reduce((a, p) => a + p[0], 0) / 4, y: poly.reduce((a, p) => a + p[1], 0) / 4, tags: { thick },
    }));
    const board = makeBoard(cells);
    board.symmetry = sym;
    boards.set(key, board);
  }
  return boards.get(key);
}

export const sandbox = {
  id: "decagon",
  title: "Decagon",
  options: {
    size: { label: "Board size", choices: [40, 90, 160], default: 90 },
    board: { label: "Board", choices: ({ size }) => boardChoices(size), default: 1 },
  },
  createBoard,
  cellFill: (cell, dark) => SAND[dark ? "dark" : "light"][cell.tags.thick ? "thick" : "thin"],
};

export const thumbnail = sandboxThumbnail({ ...sandbox, options: { ...sandbox.options, size: { ...sandbox.options.size, default: 40 } } });
