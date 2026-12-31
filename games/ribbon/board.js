// Ribbon's board: Filament's Cairo patches, with the ribbons the pawn moves
// along. Pure: no DOM.
//
// Every pentagon of the Cairo tiling has one short edge and four long ones.
// Leaving the short edges out, each cell has four neighbors, in two opposite
// pairs, and the tiling is a square grid: a ribbon goes on through a cell by
// the long edge opposite the one it came in by. Each cell is on one
// horizontal and one vertical ribbon: the boards are drawn turned by 45
// degrees from Filament's, where the ribbons run diagonally.
//
// Adds to the board:
//   links[id]  the cells across the four long edges, [E, S, W, N], -1 off
//              the board
//   rays[id]   the pawn's paths: the cells outward along the ribbons, one
//              list per direction with any, nearest first, and then the
//              cell across the short edge, if any, as a list of its own
// and to each cell's tags: row and col, the ribbons it is on, numbered from
// the top and the left.

import { cairoBoard } from "../../common/board/cairo.js";
import { BOARDS, ROTATION } from "../filament/boards.js";

const EPS = 1e-3;
const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // E, S, W, N as [col, row]

// The four long edges of a cell in cyclic order, as the cells across them.
// Neighboring centers are mirror images in the edge between them.
function longEdges(board, id) {
  const { x, y, poly } = board.cells[id];
  const n = poly.length;
  const length = (i) => Math.hypot(poly[i][0] - poly[(i + 1) % n][0], poly[i][1] - poly[(i + 1) % n][1]);
  let short = 0;
  for (let i = 1; i < n; i++) if (length(i) < length(short)) short = i;
  return [1, 2, 3, 4].map((k) => {
    const [a, b] = [poly[(short + k) % n], poly[(short + k + 1) % n]];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const t = ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey);
    const [px, py] = [2 * (a[0] + t * ex) - x, 2 * (a[1] + t * ey) - y];
    const to = board.neighbours[id].find((nb) => Math.hypot(board.cells[nb].x - px, board.cells[nb].y - py) < EPS);
    return { to: to ?? -1, angle: Math.atan2(py - y, px - x) };
  });
}

export function ribbonBoard(size) {
  const board = cairoBoard(BOARDS[size], { rotate: ROTATION[size] + 45 });
  const edges = board.cells.map((c) => longEdges(board, c.id));
  // Turn each cell's list to start at E: the order is that of the polygon's
  // corners (clockwise on screen, y down), and E is the start that turns the
  // four edges least from east, south, west and north.
  board.links = edges.map((list) => {
    let best = 0, bestFit = -Infinity;
    for (let start = 0; start < 4; start++) {
      let fit = 0;
      for (let d = 0; d < 4; d++) fit += Math.cos(list[(start + d) % 4].angle - (d * Math.PI) / 2);
      if (fit > bestFit) { bestFit = fit; best = start; }
    }
    return [0, 1, 2, 3].map((d) => list[(best + d) % 4].to);
  });
  board.rays = board.links.map((_, id) => [0, 1, 2, 3].map((d) => {
    const ray = [];
    for (let to = board.links[id][d]; to >= 0; to = board.links[to][d]) ray.push(to);
    return ray;
  }).concat([board.neighbours[id].filter((to) => !board.links[id].includes(to))]).filter((ray) => ray.length));
  // Grid coordinates, spread from cell 0.
  const at = [];
  at[0] = [0, 0];
  const queue = [0];
  for (const id of queue) {
    board.links[id].forEach((to, d) => {
      if (to < 0 || at[to]) return;
      at[to] = [at[id][0] + STEP[d][0], at[id][1] + STEP[d][1]];
      queue.push(to);
    });
  }
  const minCol = Math.min(...at.map((p) => p[0])), minRow = Math.min(...at.map((p) => p[1]));
  board.cells.forEach((c, id) => { c.tags.col = at[id][0] - minCol; c.tags.row = at[id][1] - minRow; });
  // One shared array per move, which keeps the AI's tree small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}
