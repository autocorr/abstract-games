// Cribbage Solitaire: a solver, so that the page deals only games that can be
// won. solve() searches depth first for a line of play that reaches the goal,
// trying the plays that score most first. It skips a position (the column
// heights and what of the stack can still score) reached before with as many
// points or more, from which the goal was not reached.
//
// What of the stack can still score: its count, how many cards of the top
// card's rank lie on top, and the ranks of the top cards back to the first
// repeated rank, at most six (a run is at most seven cards, the next card
// included). Stacks that differ only below that score alike.

import { COLUMNS, DEALS, GOAL, LIMIT, newGame } from "./rules.js";

const MAX_RUN = 7;
export const SOLVE_LIMIT = 200000;

// The stack as it bears on scoring after a card of rank `r` goes on `st`
// ({ count, same, suffix }, an empty stack with same 0), and what the card
// scores, as rules.js scoreStack does.
function push(st, r) {
  const count = st.count + Math.min(r, 10);
  let pts = 0;
  if (st.same === 0 && r === 11) pts += 2;
  if (count === 15 || count === LIMIT) pts += 2;
  const same = st.same > 0 && st.suffix[st.suffix.length - 1] === r ? st.same + 1 : 1;
  let suffix;
  if (same >= 2) {
    pts += same * (same - 1);
    suffix = [r];
  } else {
    const i = st.suffix.indexOf(r);
    suffix = (i >= 0 ? st.suffix.slice(i + 1) : st.suffix).concat(r);
    let lo = r, hi = r, run = 0;
    for (let k = 1; k <= suffix.length; k++) {
      const q = suffix[suffix.length - k];
      if (q < lo) lo = q;
      if (q > hi) hi = q;
      if (k >= 3 && hi - lo + 1 === k) run = k;
    }
    pts += run;
    if (suffix.length > MAX_RUN - 1) suffix = suffix.slice(1);
  }
  return { count, same, suffix, pts };
}

const EMPTY = { count: 0, same: 0, suffix: [], pts: 0 };
const LIMIT_REACHED = new Error("solver limit reached");

// A line of play from the game `s` (a rules.js game) that reaches `target`
// points: a list of moves, each a column to play or "go" for a new stack.
// Returns null if there is none, or undefined if the search gave up after
// `limit` positions.
export function solve(s, { target = GOAL, limit = SOLVE_LIMIT } = {}) {
  const cols = s.columns.map((col) => col.map((c) => c.rank));
  const heights = cols.map((col) => col.length);
  const failed = new Map();    // position -> the most points with which it failed
  const line = [];
  let nodes = 0;

  const keyOf = (st) => `${heights.join(",")}|${st.count}|${Math.min(st.same, 3)}|${st.suffix.join(",")}`;

  // Whether `target` can be reached from the stack `st` with `score` points.
  function search(st, score) {
    if (score >= target) return true;
    if (++nodes > limit) throw LIMIT_REACHED;
    const key = keyOf(st);
    const f = failed.get(key);
    if (f !== undefined && f >= score) return false;
    const plays = [];
    let left = false;
    for (let c = 0; c < COLUMNS; c++) {
      if (!heights[c]) continue;
      left = true;
      const r = cols[c][heights[c] - 1];
      if (st.count + Math.min(r, 10) <= LIMIT) plays.push({ c, next: push(st, r) });
    }
    if (left && !plays.length) {
      line.push("go");
      if (search(EMPTY, score)) return true;
      line.pop();
    }
    // Most points first, counting the best play that would follow.
    for (const p of plays) {
      heights[p.c]--;
      let after = 0;
      for (let c = 0; c < COLUMNS; c++) {
        if (!heights[c]) continue;
        const r = cols[c][heights[c] - 1];
        if (p.next.count + Math.min(r, 10) <= LIMIT) after = Math.max(after, push(p.next, r).pts);
      }
      heights[p.c]++;
      p.rank = p.next.pts * 2 + after;
    }
    plays.sort((a, b) => b.rank - a.rank);
    for (const { c, next } of plays) {
      heights[c]--;
      line.push(c);
      const ok = search(next, score + next.pts);
      heights[c]++;
      if (ok) return true;
      line.pop();
    }
    failed.set(key, score);
    return false;
  }

  try {
    const st = s.stack.reduce((t, c) => push(t, c.rank), EMPTY);
    return search(st, s.score) ? line : null;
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
