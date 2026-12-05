// Cribbage Solitaire: a solver, so that the page deals only games that can be
// won. solve() searches depth first for a line of play that reaches the goal,
// trying first the plays that score most, weighed with the best play that
// would follow. It skips a position (the column heights and what of the stack
// can still score) reached before with as many points or more, from which the
// goal was not reached. For speed on phones, it keeps the stack in integers and
// the positions in a hash table of typed arrays, and allocates nothing per
// position.
//
// What of the stack can still score: its count, how many cards of the top
// card's rank lie on top, and the ranks of the top cards back to the first
// repeated rank, at most six (a run is at most seven cards, the next card
// included). Stacks that differ only below that score alike.

import { COLUMNS, DEALS, GOAL, LIMIT, newGame } from "./rules.js";

const MAX_RUN = 7;
export const SOLVE_LIMIT = 200000;
const MAX_DEPTH = 128;   // 52 plays and the new stacks between them

// The search keeps the stack as four integers, for speed: its count; how
// many cards of the top card's rank lie on top (0 for an empty stack); and
// its top ranks back to the first repeat, at most six, as their number and
// four bits each, the top card in the lowest bits. push() sets the next
// stack's in these after a card of rank `r` goes on, and returns what the
// card scores, as rules.js scoreStack does.
let nCount = 0, nSame = 0, nLen = 0, nSuf = 0;
function push(count, same, len, suf, r) {
  nCount = count + (r < 10 ? r : 10);
  let pts = 0;
  if (same === 0 && r === 11) pts += 2;
  if (nCount === 15 || nCount === LIMIT) pts += 2;
  if (same > 0 && (suf & 15) === r) {
    nSame = same + 1;
    pts += nSame * (nSame - 1);
    nLen = 1;
    nSuf = r;
    return pts;
  }
  nSame = 1;
  let i = 0;
  while (i < len && ((suf >> (4 * i)) & 15) !== r) i++;
  if (i < len) {
    nLen = i + 1;
    nSuf = ((suf & ((1 << (4 * i)) - 1)) << 4) | r;
  } else {
    nLen = len < MAX_RUN - 1 ? len + 1 : MAX_RUN - 1;
    nSuf = ((suf << 4) | r) & 0xffffff;
  }
  // The longest run of the top cards, the new one included (counting the
  // card that just dropped off a full suffix).
  const all = len === MAX_RUN - 1 && i === len ? len + 1 : nLen;
  const wide = len === MAX_RUN - 1 && i === len ? (suf << 4) | r : nSuf;   // 28 bits at most
  let lo = r, hi = r, run = 0;
  for (let k = 1; k < all; k++) {
    const q = (wide >>> (4 * k)) & 15;
    if (q < lo) lo = q;
    if (q > hi) hi = q;
    if (k >= 2 && hi - lo === k) run = k + 1;
  }
  return pts + run;
}

// What each card of a stack of ranks `ranks` (bottom first) scores as it is
// played, by push(): for tests against rules.js scoreStack.
export function pushScores(ranks) {
  let count = 0, same = 0, len = 0, suf = 0;
  return ranks.map((r) => {
    const pts = push(count, same, len, suf, r);
    count = nCount; same = nSame; len = nLen; suf = nSuf;
    return pts;
  });
}

const LIMIT_REACHED = new Error("solver limit reached");

// The positions from which the goal was not reached, and the most points
// with which each failed: a hash table with open addressing, kept between
// searches. An entry counts only if it carries the current search's stamp.
const table = { bits: 0, mask: 0, a: null, b: null, score: null, stamp: null, now: 0 };

function resetTable(entries) {
  let bits = 16;
  while (1 << bits < entries * 2) bits++;
  if (bits > table.bits) {
    const size = 1 << bits;
    Object.assign(table, {
      bits, mask: size - 1, a: new Int32Array(size), b: new Int32Array(size), score: new Int16Array(size),
      stamp: new Int32Array(size), now: 0,
    });
  }
  table.now++;
}

// The slot of the position (a, b): its entry, or the empty slot for it.
function slot(a, b) {
  const { mask, stamp, now } = table;
  let i = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77)) >>> (32 - table.bits);
  while (stamp[i] === now && (table.a[i] !== a || table.b[i] !== b)) i = (i + 1) & mask;
  return i;
}

// A line of play from the game `s` (a rules.js game) that reaches `target`
// points: a list of moves, each a column to play or "go" for a new stack.
// Returns null if there is none, or undefined if the search gave up after
// `limit` positions.
export function solve(s, { target = GOAL, limit = SOLVE_LIMIT } = {}) {
  const tops = s.columns.map((col) => col.map((c) => c.rank));
  const heights = tops.map((col) => col.length);
  let hp = heights.reduce((t, x, c) => t + x * 16 ** c, 0);   // the heights, four bits each
  resetTable(limit + 1);
  const { stamp, score: failedWith } = table;
  const now = table.now;
  const order = new Int32Array(MAX_DEPTH * COLUMNS);
  const rank = new Int32Array(COLUMNS);
  const line = [];
  let nodes = 0;

  // Whether `target` can be reached from this stack with `score` points.
  function search(count, same, len, suf, score, depth) {
    if (score >= target) return true;
    if (++nodes > limit) throw LIMIT_REACHED;
    const ka = suf | (len << 24) | ((same < 3 ? same : 3) << 27);
    const kb = (count << 16) | hp;
    const i = slot(ka, kb);
    if (stamp[i] === now && failedWith[i] >= score) return false;
    // The plays in order of their points and the best play that would follow
    // (weights found by trial over many deals).
    const base = depth * COLUMNS;
    let n = 0;
    let left = false;
    for (let c = 0; c < COLUMNS; c++) {
      const hc = heights[c];
      if (!hc) continue;
      left = true;
      const r = tops[c][hc - 1];
      if (count + (r < 10 ? r : 10) > LIMIT) continue;
      const pts = push(count, same, len, suf, r);
      const c1 = nCount, s1 = nSame, l1 = nLen, u1 = nSuf;
      let after = 0;
      for (let d = 0; d < COLUMNS; d++) {
        const hd = d === c ? hc - 1 : heights[d];
        if (!hd) continue;
        const q = tops[d][hd - 1];
        if (c1 + (q < 10 ? q : 10) > LIMIT) continue;
        const p2 = push(c1, s1, l1, u1, q);
        if (p2 > after) after = p2;
      }
      rank[c] = pts * 4 + after * 3;
      let k = n++;
      while (k > 0 && rank[order[base + k - 1]] < rank[c]) {
        order[base + k] = order[base + k - 1];
        k--;
      }
      order[base + k] = c;
    }
    if (left && !n) {
      line.push("go");
      if (search(0, 0, 0, 0, score, depth + 1)) return true;
      line.pop();
    }
    for (let k = 0; k < n; k++) {
      const c = order[base + k];
      const pts = push(count, same, len, suf, tops[c][heights[c] - 1]);
      heights[c]--;
      hp -= 1 << (4 * c);
      line.push(c);
      const ok = search(nCount, nSame, nLen, nSuf, score + pts, depth + 1);
      heights[c]++;
      hp += 1 << (4 * c);
      if (ok) return true;
      line.pop();
    }
    // Look again: the searches below may have filled the slot found above.
    const j = slot(ka, kb);
    stamp[j] = now;
    table.a[j] = ka;
    table.b[j] = kb;
    failedWith[j] = score;
    return false;
  }

  try {
    let count = 0, same = 0, len = 0, suf = 0;
    for (const c of s.stack) {
      push(count, same, len, suf, c.rank);
      count = nCount; same = nSame; len = nLen; suf = nSuf;
    }
    return search(count, same, len, suf, s.score, 0) ? line : null;
  } catch (e) {
    if (e === LIMIT_REACHED) return undefined;
    throw e;
  }
}

// A deal number at random whose deal the solver wins: from a random number,
// the first that it wins within its limit.
export function winnableDeal(rng = Math.random, { limit } = {}) {
  let n = 1 + Math.floor(rng() * DEALS);
  for (let k = 0; k < 100; k++, n = (n % DEALS) + 1) {
    if (solve(newGame(n), { limit })) return n;
  }
  return n;
}
