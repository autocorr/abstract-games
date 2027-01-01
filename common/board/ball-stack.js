// Balls stacked on a square board: the points, how balls connect, and the
// board's cells (Akron, Margo). Pure: no DOM.
//
// A point is a place for a ball: the n x n holes of the board are level 0, and
// each level above has a point over every four touching points below it, so
// level L is (n - L) x (n - L). `geometry(n)` numbers them level by level, a
// row at a time, and lists each point's neighbours in flat tables of four (or
// eight) entries a point. NONE, one past the last point, stands for "off the
// board"; `balls[NONE]` is always 0, so the tables need no checks.
//
// Seen from above, points lie over one another two levels apart. A *column* is
// such a pile: over a hole (levels 0, 2, ...) or over the gap between four
// holes (levels 1, 3, ...). Only the top ball of a column can be seen from
// straight above, and a ball can only be put on top of one, so the columns are
// the board's cells.
//
// Connection (the over/under rule): balls of one color connect if they touch,
// unless a connection crosses over them:
//   - two balls side by side on a level are cut by two balls side by side over
//     the join. (Where those are not both the enemy's, one of them connects
//     the two below anyway.)
//   - a ball with another two levels above it is buried under it, and
//     connects to nothing: balls across the upper one's support cross over it.

import { makeBoard, gridName } from "./graph.js";

const cache = new Map();

export function geometry(n) {
  if (cache.has(n)) return cache.get(n);
  const offset = [];
  let size = 0;
  for (let L = 0; L < n; L++) { offset.push(size); size += (n - L) ** 2; }
  const NONE = size;
  const at = (L, c, r) => (L < 0 || L >= n || c < 0 || r < 0 || c >= n - L || r >= n - L ? NONE : offset[L] + r * (n - L) + c);
  const table = (k) => new Int16Array(k * (size + 1)).fill(NONE);
  const g = {
    n, size, NONE, at,
    holes: n * n,
    columns: n * n + (n - 1) ** 2,
    level: new Uint8Array(size + 1), col: new Uint8Array(size + 1), row: new Uint8Array(size + 1),
    side: table(4),       // the neighbours E, N, W, S on the same level
    flank: table(8),      // the two points over the join with each of those
    up: table(4),         // the points a ball here helps to hold up
    down: table(4),       // the points that hold one up here (level 1 and up)
    over: table(1),       // the point two levels above, the next in the column
    column: new Int16Array(size + 1).fill(-1),
    first: null,          // each column's lowest point
  };
  const first = new Int16Array(g.columns);
  for (let L = 0; L < n; L++) for (let r = 0; r < n - L; r++) for (let c = 0; c < n - L; c++) {
    const p = at(L, c, r), k = L >> 1;
    g.level[p] = L; g.col[p] = c; g.row[p] = r;
    g.side.set([at(L, c + 1, r), at(L, c, r + 1), at(L, c - 1, r), at(L, c, r - 1)], 4 * p);
    g.up.set([at(L + 1, c, r), at(L + 1, c - 1, r), at(L + 1, c - 1, r - 1), at(L + 1, c, r - 1)], 4 * p);
    const [ne, nw, sw, se] = g.up.subarray(4 * p, 4 * p + 4);
    g.flank.set([ne, se, ne, nw, nw, sw, sw, se], 8 * p);
    if (L) g.down.set([at(L - 1, c, r), at(L - 1, c + 1, r), at(L - 1, c, r + 1), at(L - 1, c + 1, r + 1)], 4 * p);
    g.over[p] = at(L + 2, c - 1, r - 1);
    g.column[p] = L % 2 ? n * n + (r + k) * (n - 1) + c + k : (r + k) * n + c + k;
    if (L < 2) first[g.column[p]] = p;
  }
  g.first = first;
  // Scratch space for the searches below.
  g.mark = new Int32Array(size + 1);
  g.stamp = 0;
  g.queue = new Int16Array(size + 1);
  cache.set(n, g);
  return g;
}

// The highest ball of a column, or NONE; and the lowest empty point over it.
export function topOf(g, balls, column) {
  let top = g.NONE;
  for (let p = g.first[column]; balls[p]; p = g.over[p]) top = p;
  return top;
}
export function spaceOf(g, balls, column) {
  let p = g.first[column];
  while (balls[p]) p = g.over[p];
  return p;
}

// Is `p` a point where a ball would rest (the board, or four balls)?
export function supported(g, balls, p) {
  if (p === g.NONE) return false;
  const d = g.down, i = 4 * p;
  return p < g.holes || !!(balls[d[i]] && balls[d[i + 1]] && balls[d[i + 2]] && balls[d[i + 3]]);
}

export const buried = (g, balls, p) => balls[g.over[p]] !== 0;

// Spread from the `count` balls in g.queue (marked with g.stamp) over the
// balls connected to them; returns how many there are in g.queue then.
// `goal`: stop at a ball on it, returning -1 - its place in the queue.
export function spread(g, balls, player, count, goal = null, from = null) {
  const { side, flank, up, down, over, mark, queue, stamp } = g;
  for (let i = 0; i < count; i++) {
    const p = queue[i];
    if (balls[over[p]]) continue;
    if (goal && goal[p]) return -1 - i;
    const a = 4 * p, b = 8 * p;
    for (let k = 0; k < 12; k++) {
      let q;
      if (k < 4) {
        q = side[a + k];
        if (balls[q] !== player || balls[flank[b + 2 * k]] && balls[flank[b + 2 * k + 1]]) continue;
      } else q = k < 8 ? up[a + k - 4] : down[a + k - 8];
      if (balls[q] !== player || mark[q] === stamp || balls[over[q]]) continue;
      mark[q] = stamp;
      if (from) from[q] = p;
      queue[count++] = q;
    }
  }
  return count;
}

// A gap's cell is a diamond this far from centre to corner; the holes' cells
// lose their corners to them.
const GAP = 0.36;

// The board of a geometry: a cell for each column, the holes (ids r * n + c)
// before the gaps.
export function ballBoard(g) {
  const n = g.n, specs = [];
  // Rank 1 is at the bottom, so y runs the other way.
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = c, y = -r, poly = [];
    // The corners in turn, each cut off where there is a gap's diamond.
    for (const [dx, dy, flip] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 0], [1, -1, 1]]) {
      const cx = x + dx / 2, cy = y + dy / 2;
      const gap = c + dx >= 0 && c + dx < n && r - dy >= 0 && r - dy < n;
      if (!gap) { poly.push([cx, cy]); continue; }
      const cut = [[cx, cy - dy * GAP], [cx - dx * GAP, cy]];
      poly.push(...(flip ? cut.reverse() : cut));
    }
    specs.push({ x, y, poly, coord: { col: c, row: r }, tags: { name: gridName(c, r) } });
  }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const x = c + 0.5, y = -r - 0.5;
    specs.push({
      x, y, poly: [[x + GAP, y], [x, y + GAP], [x - GAP, y], [x, y - GAP]],
      coord: { col: c + 0.5, row: r + 0.5 },
      tags: { name: gridName(c, r).replace(/\d+/, "") + gridName(c + 1, r).replace(/\d+/, "") + (r + 1) + (r + 2), gap: true },
    });
  }
  const neighbours = specs.map((_, id) => {
    const p = g.first[id], out = [];
    for (let k = 0; k < 4; k++) { const q = g.side[4 * p + k]; if (q !== g.NONE) out.push(g.column[q]); }
    return out.sort((a, b) => a - b);
  });
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  board.n = n;
  board.style = "points";
  board.geometry = g;
  return board;
}

export const levelNote = (level) => (level > 1 ? ` (level ${level + 1})` : "");
