import { test } from "node:test";
import assert from "node:assert/strict";
import { boardSearch, won, lost, CAPTURES } from "../common/ai/board-search.js";
import { seededRng } from "../common/rng.js";

// Small games made up for the search. The boards of Six Winds and Sea Battle Tafl
// are tested with those games.

const search = (board, limits) => {
  const stats = {}, move = boardSearch(board, { timeMs: Infinity, rng: seededRng(1), stats, ...limits });
  return { move: move && move[0], ...stats };
};

// Take 1 to 3 from a pile; who cannot has lost. The same pile comes up after
// different numbers of moves.
function pile(n) {
  let side = 0;
  return {
    side: () => side,
    play(m) { n -= m; side ^= 1; },
    unplay(m) { n += m; side ^= 1; },
    generate(out, at) { for (let m = 1; m <= Math.min(3, n); m++) out[at++] = m; return at; },
    verdict: () => null, winningMove: () => 0, score: () => 0,
    key1: () => Math.imul(n, 0x9e3779b1), key2: () => Math.imul(n + 1, 0x85ebca6b),
  };
}

test("wins and losses come with the exact number of plies", () => {
  const plies = [0];   // to the end, won if odd
  for (let n = 1; n < 24; n++) {
    const next = plies.slice(-3), wins = next.filter((k) => k % 2 === 0);
    plies.push(1 + (wins.length ? Math.min(...wins) : Math.max(...next)));
  }
  for (let n = 2; n < 24; n++) assert.equal(search(pile(n)).score, plies[n] % 2 ? won(plies[n]) : lost(plies[n]));
  assert.equal(boardSearch(pile(0)), null);
});

// Each turn adds one of `gains` to a side's total, and a move may cost the
// side its next ones: `after(m)` is taken off when the enemy has answered.
function race({ gains, after = () => 0, captures = false, pass = true, lead = 0 }) {
  const totals = [lead, 0], line = [];
  let side = 0;
  const change = (m, sign) => {
    const i = (m & 255) - 1;
    totals[side] += sign * gains[i];
    if (line.length) totals[side ^ 1] -= sign * after(line.at(-1));
  };
  const board = {
    passes: 0,
    side: () => side,
    play(m) { change(m, 1); line.push((m & 255) - 1); side ^= 1; },
    unplay(m) { side ^= 1; line.pop(); change(m, -1); },
    generate(out, at) { gains.forEach((_, i) => { out[at++] = i + 1 | (i + 1) << 8 | (captures ? CAPTURES : 0); }); return at; },
    verdict: () => null, winningMove: () => 0,
    score: () => totals[side] - totals[side ^ 1],
    key1: () => Math.imul(totals[0] * 1009 + totals[1] * 7 + side + 31 * (line.at(-1) ?? -1), 0x9e3779b1),
    key2: () => Math.imul(totals[0] * 503 + totals[1] * 13 + side + 57 * (line.at(-1) ?? -1), 0x85ebca6b),
  };
  if (pass) {
    board.pass = () => { board.passes++; line.push(-1); side ^= 1; };
    board.unpass = () => { side ^= 1; line.pop(); };
  }
  return board;
}

test("passing does not change the result where moving always helps", () => {
  // The greater the gain, the more is lost a turn later, so the best move changes with the depth.
  const gains = [1, 2, 3, 4, 5], after = (i) => (i < 0 ? 0 : 3 * i);
  for (const lead of [0, 1000, -1000]) for (const maxDepth of [6, 7]) {
    const [plain, passing] = [false, true].map((pass) => { const b = race({ gains, after, pass, lead }); return { b, ...search(b, { maxDepth }) }; });
    assert.deepEqual([passing.score, passing.move], [plain.score, plain.move]);
    assert.ok(passing.b.passes > 0);
  }
});

test("late moves are left out, but not captures", () => {
  const gains = Array.from({ length: 30 }, (_, i) => i + 1);
  const nodes = (more, lateMoves) => search(race({ gains, pass: false, ...more }), { maxDepth: 3, lateMoves }).nodes;
  assert.ok(nodes({}, 3) < nodes({}, Infinity));
  assert.equal(nodes({ captures: true }, 3), nodes({ captures: true }, Infinity));
});

test("a move that does well in a shallower search is searched again in full", () => {
  const rng = seededRng(2);
  for (let g = 0; g < 40; g++) {
    // Moves look best just before what they cost shows.
    const gains = Array.from({ length: 12 }, () => Math.floor(rng() * 50)), costs = gains.map((x) => Math.floor(x * 3 * rng())), after = (i) => (i < 0 ? 0 : costs[i]);
    const [full, reduced] = [false, true].map((reduce) => search(race({ gains, after, pass: false }), { maxDepth: 5, reduce }));
    assert.equal(reduced.score, full.score);
  }
});

test("when the search runs out of nodes, a better move it has found at the new depth counts", () => {
  // The greater the gain, the more is lost a turn later.
  const gains = [1, 2, 3, 4, 5, 6, 7, 8], after = (i) => (i < 0 ? 0 : 3 * i);
  const make = () => race({ gains, after, pass: false });
  const [one, two] = [1, 2].map((maxDepth) => search(make(), { maxDepth }));
  assert.notEqual(one.move, two.move);
  let better = 0;
  for (let maxNodes = one.nodes; maxNodes < two.nodes; maxNodes++) {
    const { move, depth, nodes } = search(make(), { maxNodes });
    assert.ok(nodes <= maxNodes + 1);
    if (depth === 1 && move !== one.move) better++;
  }
  assert.ok(better > 0);
});

test("a forced move costs no depth", () => {
  // A pile of 12 where the only move worth a thought is to take 1, until it is gone.
  const make = (forced) => {
    let left = 12;
    const b = pile(12), { play, unplay } = b;
    return {
      ...b, ...(forced && { forced: () => 1 }),
      play(m) { left -= m; play(m); },
      unplay(m) { left += m; unplay(m); },
      verdict: (ply) => (left ? null : lost(ply)),
    };
  };
  assert.ok(search(make(false), { maxDepth: 1 }).score === 0);   // the end is not in sight
  assert.equal(search(make(true), { maxDepth: 1 }).score, won(11));   // takes 2 first: 11 plies in all
});
