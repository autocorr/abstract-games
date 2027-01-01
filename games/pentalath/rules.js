// The rules of Pentalath on a grid with line tables (lineTable() in
// common/four-not-three.js). Pure: no DOM.
//
// `cells` holds player numbers, 0 for empty. A group is a set of connected
// stones of one color, and its freedoms are the empty cells beside it.

import { longest } from "../../common/four-not-three.js";
import { randomKeys } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";

export const ROW = 5;

// Work space for the floods, shared by all positions.
const MAX = 256;
const mark = new Uint32Array(MAX), queue = new Int16Array(MAX);
let stamp = 0, count = 0;

// Does the group of the stone at `id` have a freedom? If not, `queue` holds
// its `count` stones.
export function hasFreedom(board, cells, id) {
  const { nbr } = board, player = cells[id], seen = ++stamp;
  mark[id] = seen;
  queue[0] = id;
  count = 1;
  for (let i = 0; i < count; i++) {
    for (let a = 6 * queue[i], e = a + 6; a < e; a++) {
      const n = nbr[a];
      if (n < 0) continue;
      const v = cells[n];
      if (!v) return true;
      if (v === player && mark[n] !== seen) { mark[n] = seen; queue[count++] = n; }
    }
  }
  return false;
}

const NONE = Object.freeze([]);

// Puts a stone on the empty cell `id` and takes away the enemy's groups left
// without freedom. Returns the cells they stood on, or null, with `cells` as it
// was, if the stone would have no freedom.
export function place(board, cells, id, player) {
  const { nbr } = board, enemy = 3 - player;
  cells[id] = player;
  let removed = NONE, free = false;
  for (let a = 6 * id, e = a + 6; a < e; a++) {
    const n = nbr[a];
    if (n < 0) continue;
    if (!cells[n]) free = true;
    else if (cells[n] === enemy && !hasFreedom(board, cells, n)) {
      if (removed === NONE) removed = [];
      for (let i = 0; i < count; i++) { cells[queue[i]] = 0; removed.push(queue[i]); }
      free = true;
    }
  }
  if (free || hasFreedom(board, cells, id)) return removed;
  cells[id] = 0;
  return null;
}
export function takeBack(cells, id, player, removed) {
  for (const n of removed) cells[n] = 3 - player;
  cells[id] = 0;
}

const rng = seededRng(1);
const Z1 = randomKeys(2 * MAX, rng), Z2 = randomKeys(2 * MAX, rng);

// A number (53 bits) for a position with `turn` to move, to spot repeats.
export function positionKey(cells, turn) {
  let h1 = 0, h2 = turn === 1 ? 0 : 0x5bd1e995;
  for (let id = 0; id < cells.length; id++) if (cells[id]) { const i = 2 * id + cells[id] - 1; h1 ^= Z1[i]; h2 ^= Z2[i]; }
  return (h1 >>> 0) * 0x200000 + ((h2 >>> 0) & 0x1fffff);
}

// May the player to move put a stone on `id`? A position can only come back
// once stones have been captured, so until then there is no need to look.
export function isLegal(s, id) {
  const { board, cells, turn } = s;
  if (cells[id]) return false;
  const removed = place(board, cells, id, turn);
  if (!removed) return false;
  const repeats = (s.captures > 0 || removed.length > 0) && s.history.includes(positionKey(cells, 3 - turn));
  takeBack(cells, id, turn, removed);
  return !repeats;
}

// Would a stone of `player` on the empty cell `id` make five or more in a row
// (if it may go there)?
export const makesRow = (board, cells, id, player) => longest(board, cells, id, player) >= ROW;

export function hasMove(s) {
  for (let id = 0; id < s.cells.length; id++) if (isLegal(s, id)) return true;
  return false;
}
