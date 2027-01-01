// The rules of Margo on a stack of points (common/board/ball-stack.js). Pure:
// no DOM.
//
// A group is a set of connected balls of one color; a buried ball is a group
// of its own. Its freedoms are the empty holes beside its balls in holes:
// points above the board give none.
//
// A placed ball first takes away the enemy's groups without freedom, except
// for the balls that something left on the board rests on (zombies). If any
// went, groups of the mover's own may be revealed to have no freedom, and go
// the same way, then the enemy's again, and so on (Margo Basics, appendix A).

import { spread, supported, spaceOf } from "../../common/board/ball-stack.js";
import { randomKeys } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";

// Is there an empty hole beside this one?
function hasFreeSide(g, balls, p) {
  const { side, NONE } = g, a = 4 * p;
  for (let k = 0; k < 4; k++) if (!balls[side[a + k]] && side[a + k] !== NONE) return true;
  return false;
}

// Marks (with g.stamp) the player's balls whose groups have a freedom.
function markFree(g, balls, player) {
  const { mark, queue, holes } = g, stamp = ++g.stamp;
  let count = 0;
  for (let p = 0; p < holes; p++) if (balls[p] === player && hasFreeSide(g, balls, p)) { mark[p] = stamp; queue[count++] = p; }
  spread(g, balls, player, count);
}

// Takes away the player's groups without freedom, adding their points to
// `removed`; returns whether any ball went.
function capture(g, balls, player, removed) {
  markFree(g, balls, player);
  const { up, mark, stamp, size } = g, before = removed.length;
  // From the top down, so that a ball goes only once all over it have.
  for (let p = size - 1; p >= 0; p--) {
    if (balls[p] !== player || mark[p] === stamp) continue;
    const a = 4 * p;
    if (balls[up[a]] || balls[up[a + 1]] || balls[up[a + 2]] || balls[up[a + 3]]) continue;
    balls[p] = 0;
    removed.push(p);
  }
  return removed.length > before;
}

// Does the group of the ball at `p` have a freedom?
export function hasFreedom(g, balls, p) {
  if (p < g.holes && hasFreeSide(g, balls, p)) return true;
  const { mark, queue, holes } = g;
  mark[p] = ++g.stamp;
  queue[0] = p;
  const count = spread(g, balls, balls[p], 1);
  for (let i = 0; i < count; i++) if (queue[i] < holes && hasFreeSide(g, balls, queue[i])) return true;
  return false;
}

// Puts a ball at the point `p` and makes the captures. Returns the points
// taken away, [enemy's, own, enemy's, ...] in turn, or null, with `balls` as it
// was, if the ball would have no freedom.
export function place(g, balls, p, player) {
  const waves = [];
  balls[p] = player;
  for (let who = 3 - player; ; who = 3 - who) {
    const removed = [];
    if (!capture(g, balls, who, removed)) break;
    waves.push(removed);
  }
  if (balls[p] && hasFreedom(g, balls, p)) return waves;
  takeBack(balls, p, player, waves);
  return null;
}
export function takeBack(balls, p, player, waves) {
  for (let i = waves.length - 1; i >= 0; i--) for (const q of waves[i]) balls[q] = i % 2 ? player : 3 - player;
  balls[p] = 0;
}

const keyTables = new Map();
function keysOf(g) {
  if (!keyTables.has(g.n)) {
    const rng = seededRng(1), k = 2 * (g.size + 1);
    keyTables.set(g.n, [randomKeys(k, rng), randomKeys(k, rng)]);
  }
  return keyTables.get(g.n);
}

// A number (53 bits) for a position with `turn` to move, to spot repeats.
export function positionKey(g, balls, turn) {
  const [z1, z2] = keysOf(g);
  let h1 = 0, h2 = turn === 1 ? 0 : 0x5bd1e995;
  for (let p = 0; p < g.size; p++) if (balls[p]) { const i = 2 * p + balls[p] - 1; h1 ^= z1[i]; h2 ^= z2[i]; }
  return (h1 >>> 0) * 0x200000 + ((h2 >>> 0) & 0x1fffff);
}

// May the player put a ball on top of this column? `history` lists the keys
// of the positions so far.
export function isLegal(g, balls, column, player, history) {
  const p = spaceOf(g, balls, column);
  if (!supported(g, balls, p)) return false;
  const waves = place(g, balls, p, player);
  if (!waves) return false;
  // An earlier position can only come back once a ball has gone.
  const repeats = history.length > 0 && history.includes(positionKey(g, balls, 3 - player));
  takeBack(balls, p, player, waves);
  return !repeats;
}

export function count(g, balls) {
  const n = [0, 0, 0];
  for (let p = 0; p < g.size; p++) n[balls[p]]++;
  return n;
}
