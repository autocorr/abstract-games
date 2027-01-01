// The rules of Akron on a stack of points. Pure: no DOM.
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
// holes (levels 1, 3, ...). A ball with another in its column rests under four
// balls and cannot move, and a ball can only be put on top of a column, so a
// move is given by columns alone: [to] adds a ball, [from, to] moves one. The
// columns are the board's cells.
//
// Connection (the over/under rule): balls of one color connect if they touch,
// unless a connection crosses over them:
//   - two balls side by side on a level are cut by two balls side by side over
//     the join. (Where those are not both the enemy's, one of them connects
//     the two below anyway.)
//   - a ball with another two levels above it is buried under it, and
//     connects to nothing: balls across the upper one's support cross over it.
//
// Moving a ball: it may go to a point that touches a ball it is connected to,
// both before it leaves and once the balls it held up have dropped. The point
// must be held up by balls that do not move or drop.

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
  // The sides a player connects: 1 (Black) W and E, 2 (White) S and N.
  g.start = [null, [], []];
  g.goal = [null, new Uint8Array(size + 1), new Uint8Array(size + 1)];
  for (let i = 0; i < n; i++) {
    g.start[1].push(at(0, 0, i)); g.goal[1][at(0, n - 1, i)] = 1;
    g.start[2].push(at(0, i, 0)); g.goal[2][at(0, i, n - 1)] = 1;
  }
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
function spread(g, balls, player, count, goal = null, from = null) {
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

// Has the player joined their two sides?
export function connected(g, balls, player) {
  g.stamp++;
  let count = 0;
  for (const p of g.start[player]) if (balls[p] === player) { g.mark[p] = g.stamp; g.queue[count++] = p; }
  return count > 0 && spread(g, balls, player, count, g.goal[player]) < 0;
}

// The balls of a shortest chain that joins the player's sides, or null.
export function winningChain(g, balls, player) {
  g.stamp++;
  let count = 0;
  const from = new Int16Array(g.size + 1).fill(-1);
  for (const p of g.start[player]) if (balls[p] === player) { g.mark[p] = g.stamp; g.queue[count++] = p; }
  const end = spread(g, balls, player, count, g.goal[player], from);
  if (end >= 0) return null;
  const chain = [];
  for (let p = g.queue[-1 - end]; p >= 0; p = from[p]) chain.push(p);
  return chain;
}

// The balls that drop if the one at `p` is taken away, lowest first: each falls
// into the place of the one before. Null if the ball cannot be taken, as it
// holds up two or more.
export function dropsFrom(g, balls, p) {
  const u = g.up, i = 4 * p;
  let k = -1;
  for (let j = 0; j < 4; j++) if (balls[u[i + j]]) { if (k >= 0) return null; k = j; }
  const out = [];
  if (k < 0) return out;
  // A ball over the next one in another direction would have to rest on two
  // that `p` holds up, so the rest follow in a line.
  for (let q = u[i + k]; balls[q]; q = u[4 * q + k]) out.push(q);
  return out;
}

// Take the ball at `p` away and let the balls over it drop, and put it back.
export function lift(balls, p, drops) {
  let hole = p;
  for (let i = 0; i < drops.length; i++) { balls[hole] = balls[drops[i]]; hole = drops[i]; }
  balls[hole] = 0;
}
export function unlift(balls, p, drops, player) {
  for (let i = drops.length - 1; i >= 0; i--) balls[drops[i]] = balls[i ? drops[i - 1] : p];
  balls[p] = player;
}

// Call `each(from, to)` with every move of a ball of `player`'s, as points.
export function eachMove(g, balls, player, each) {
  const { size, holes, side, up, down, flank, over, mark, queue, NONE } = g;
  for (let p = 0; p < size; p++) {
    if (balls[p] !== player || balls[over[p]]) continue;
    const drops = dropsFrom(g, balls, p);
    if (!drops) continue;
    // The balls it is connected to.
    let stamp = ++g.stamp, count = 1;
    mark[p] = stamp;
    queue[0] = p;
    count = spread(g, balls, player, 1);
    if (count === 1) continue;
    let group = queue.slice(1, count);
    if (drops.length) {
      // Those of them still connected, once the balls have dropped, to one
      // it touched. (Without a drop, all are.)
      const touched = [];
      const a = 4 * p, b = 8 * p;
      for (let k = 0; k < 4; k++) {
        const q = side[a + k];
        if (balls[q] === player && mark[q] === stamp && !(balls[flank[b + 2 * k]] && balls[flank[b + 2 * k + 1]])) touched.push(q);
      }
      for (let k = 0; k < 4; k++) if (balls[down[a + k]] === player && mark[down[a + k]] === stamp) touched.push(down[a + k]);
      if (balls[drops[0]] === player && mark[drops[0]] === stamp) touched.push(p);   // it drops to p
      lift(balls, p, drops);
      g.stamp++;
      count = 0;
      for (const q of touched) { mark[q] = g.stamp; queue[count++] = q; }
      count = spread(g, balls, player, count);
      const after = g.stamp;
      group = group.filter((q) => mark[q] === after && balls[q] === player && !balls[over[q]]);
      unlift(balls, p, drops, player);
    }
    const done = ++g.stamp;
    for (let i = 0; i < group.length; i++) {
      const a = 4 * group[i];
      for (let k = 0; k < 8; k++) {
        const q = k < 4 ? side[a + k] : up[a + k - 4];
        if (q === NONE || balls[q] || mark[q] === done) continue;
        mark[q] = done;
        if (q >= holes) {
          const d = 4 * q;
          let ok = true;
          for (let j = 0; j < 4 && ok; j++) {
            const s = down[d + j];
            ok = balls[s] !== 0 && s !== p && !drops.includes(s);
          }
          if (!ok) continue;
        }
        each(p, q);
      }
    }
  }
}
