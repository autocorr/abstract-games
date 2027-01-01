// The AI of Margo: the generic search (common/ai/mcts.js) with RAVE, and these
// playouts and opening choices. Pure: no DOM.
//
// A playout is random, but a player fills a hole surrounded by their own balls
// only when they have no other move: in self-play that counted for far more
// than anything else tried (looking for captures, or keeping out of atari,
// made the search weaker for the time they take).

import { spaceOf, supported } from "../../common/board/ball-stack.js";
import { SWAP } from "../../common/swap.js";
import { randInt } from "../../common/rng.js";
import { place, takeBack, count } from "./rules.js";

// Is `p` a hole with the player's balls on every side?
function isEye(g, balls, p, player) {
  if (p >= g.holes) return false;
  for (let a = 4 * p, k = 0; k < 4; k++) { const q = g.side[a + k]; if (q !== g.NONE && balls[q] !== player) return false; }
  return true;
}

// Plays `s` out and returns the winner. Of earlier positions, only the one
// before the last move may not come back (ko); should balls go round in longer
// circles, the playout stops and the balls are counted as they lie.
// `s.placed` is left with the player who first put a ball on each column.
export function playout(s, rng) {
  const g = s.board.geometry, { balls } = s, { columns } = g;
  const order = Int16Array.from({ length: columns }, (_, i) => i), eyes = [];
  const placed = s.placed = new Uint8Array(columns);
  let turn = s.turn, last = -1, took = -1;   // the last ball, and the ball it took if just one

  const attempt = (p) => {
    const waves = place(g, balls, p, turn);
    if (!waves) return false;
    const one = waves.length === 1 && waves[0].length === 1 ? waves[0][0] : -1;
    if (one >= 0 && one === last && took === p) { takeBack(balls, p, turn, waves); return false; }
    last = p; took = one;
    const c = g.column[p];
    if (!placed[c]) placed[c] = turn;
    return true;
  };

  for (let ply = 0; ply < 3 * g.size; ply++) {
    let done = false;
    eyes.length = 0;
    for (let i = 0; i < columns && !done; i++) {
      const j = i + randInt(rng, columns - i), c = order[j];
      order[j] = order[i]; order[i] = c;
      const p = spaceOf(g, balls, c);
      if (!supported(g, balls, p)) continue;
      if (isEye(g, balls, p, turn)) eyes.push(p);
      else done = attempt(p);
    }
    for (let i = 0; i < eyes.length && !done; i++) done = attempt(eyes[i]);
    if (!done) break;
    turn = 3 - turn;
  }
  const n = count(g, balls);
  s.turn = turn;
  s.winner = n[1] > n[2] ? 1 : n[2] > n[1] ? 2 : 0;
  return s.winner;
}

// White's first move and Black's answer to the swap offer, by the advice of
// Margo Basics: an opening in the middle is worth taking over, one on the
// edge is too weak, and the line between them is about even. Null for any
// other move.
export function openingMove(s, rng) {
  const g = s.board.geometry, { n } = g;
  const inward = (p) => Math.min(g.col[p], g.row[p], n - 1 - g.col[p], n - 1 - g.row[p]);
  const first = s.balls.findIndex((v) => v);
  if (first < 0) {
    const even = [];
    for (let p = 0; p < g.holes; p++) if (inward(p) === 1) even.push([p]);
    return even[randInt(rng, even.length)];
  }
  return s.swapClosed === false && s.turn === 2 && inward(first) > 1 ? SWAP : null;
}
