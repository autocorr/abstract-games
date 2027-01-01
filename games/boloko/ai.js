// Boloko's AI: it plays the way to use a roll that its evaluation likes
// best, stopping early if that is better. Pure: no DOM.
//
// The evaluation is a small network (network.js) over both sides' pieces,
// trained by self-play. Random playouts, as in the generic MCTS, say little
// about a long dice game.

import { SPACES, HOME, DIR, JUMPS, other, distance, pips, plays, isDead } from "./rules.js";
import { decodeRows, output } from "../../common/ai/network.js";
import { ROWS, OUT, OUT_BIAS } from "./network.js";

// The inputs for one side: per space, by its distance to go, a lone piece,
// two or more, how many past two (a half each) and a pinned one; then the
// chance of being landed on, that chance times how far the piece has come,
// the gaps in the group (a tenth each) and the pips to go (in hundreds). The
// side that has just moved comes first, then the side to roll, then a bias.
const SINGLE = 0, STACK = 25, EXTRA = 50, PINNED = 75, DANGER = 100, COST = 101, GAPS = 102, PIPS = 103;
const SIDE_INPUTS = 104;

const HIDDEN = OUT.length;
const rows = decodeRows(ROWS);
const sums = new Float64Array(HIDDEN);

function add(input, value) {
  for (let h = 0, at = input * HIDDEN; h < HIDDEN; h++) sums[h] += rows[at + h] * value;
}

// Ways out of 36 to roll a given number on either die, or as a sum: a piece
// is in danger from an enemy that many spaces behind it.
const SHOTS = [0, 11, 12, 14, 15, 15, 17];

function addSide(pos, p, base) {
  const me = pos.n[p], foes = pos.n[other(p)];
  const loose = (i) => foes[i] && pos.pin[i] !== other(p);   // an enemy piece that can move
  let danger = 0, cost = 0, far = 0;
  for (let i = 0; i < SPACES; i++) {
    if (!me[i]) continue;
    const d = distance(p, i);
    far = Math.max(far, d);
    if (pos.pin[i] === p) { add(base + PINNED + d, 1); continue; }
    if (me[i] > 1) {
      add(base + STACK + d, 1);
      if (me[i] > 2) add(base + EXTRA + d, (me[i] - 2) / 2);
      continue;
    }
    add(base + SINGLE + d, 1);
    if (pos.pin[i]) continue;   // on top of an enemy piece: safe
    let ways = 0;
    for (let k = 1; k <= 6; k++) {
      const j = i + DIR[p] * k;
      if (j >= 0 && j < SPACES && loose(j)) ways += SHOTS[k];
    }
    for (const j of JUMPS[p][i]) if (loose(j)) ways += SHOTS[1];
    const chance = Math.min(36, ways) / 36;
    danger += chance;
    cost += (chance * (SPACES - 1 - d)) / (SPACES - 1);
  }
  let gaps = 0;
  for (let d = 0; d < far; d++) if (!me[HOME[p] - DIR[p] * d]) gaps++;
  add(base + DANGER, danger);
  add(base + COST, cost);
  add(base + GAPS, gaps / 10);
  add(base + PIPS, pips(pos, p) / 100);
}

// How good a position is for `p`, who has just moved: the log odds of a win.
export function evaluate(pos, p) {
  sums.fill(0);
  addSide(pos, p, 0);
  addSide(pos, other(p), SIDE_INPUTS);
  add(2 * SIDE_INPUTS, 1);
  return output(sums, OUT) + OUT_BIAS;
}

// The step to play now, { from, to }, or null to end the turn. `rolls` lists
// the dice left to play (more than one list if that is not settled), and with
// `canStop` the player may also stop where they are.
export function chooseStep(pos, p, rolls, canStop) {
  let best = null, bestScore = canStop ? evaluate(pos, p) : -Infinity;
  for (const dice of rolls) {
    for (const play of plays(pos, p, dice)) {
      if (play.won) return play.first;
      // A dead draw is worth half a win: even odds.
      const score = isDead(play.pos) ? 0 : evaluate(play.pos, p);
      if (score > bestScore) { bestScore = score; best = play.first; }
    }
  }
  return best;
}
