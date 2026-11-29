// Backgammon AI: a hand-tuned evaluation, greedy rollouts and simple cube
// decisions. Pure: no DOM. The generic MCTS (common/ai/mcts.js) plays
// Backgammon badly: random rollouts of a long dice game say little, and the
// tree spends its time on chance plies. Instead:
//
//   - Checker play: every distinct way to play the roll is scored by
//     evaluate(); with time to spare, the best few are compared by rollouts
//     in which both sides play the evaluation's choice, with the same dice
//     for each candidate. The chosen play is remembered, so its later steps
//     need no new search.
//   - Equity: in a match, a result is worth the match-winning chances after
//     it (matchWinChance, a table built assuming even games with some
//     gammons); in a single game, a win is 1.
//   - The cube: from rollouts, double when winning at least DOUBLE_AT of
//     games and both a take and a drop are worth more than playing on (so
//     not when too good, playing for a gammon); take when taking is worth
//     at least dropping. Rollouts ignore later cube turns. Trailing against
//     a player who needs one point, double at once; never double a cube that
//     already wins the match.

import { BAR, OFF, CHECKERS, plays, pips, step, winKind, KIND_POINTS } from "./rules.js";
import { seededRng } from "../../common/rng.js";
import { now } from "../../common/ai/mcts.js";

const other = (p) => 3 - p;

// ---- evaluation --------------------------------------------------------------

// Ways out of 36 a lone checker is hit from `d` pips away (no blocking).
const SHOTS = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3];
// A made point's worth by its number: the home board, the bar point (7) and
// anchors in the opponent's home board (their 4 and 5: our 20 and 21).
const POINT = [0, 0, 1, 3, 5, 7, 7, 6, 3, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 4, 4, 2, 1, 1];

// Is any checker still to pass an opposing one?
function contact(me, opp) {
  let a = BAR, b = BAR;
  while (a > 0 && !me[a]) a--;
  while (b > 0 && !opp[b]) b--;
  return a + b > 25;
}

// How good `me`'s position is just after their move, `opp` to roll, in
// rough pips (higher is better for `me`).
export function evaluate(me, opp) {
  // The side to roll is worth about half a roll.
  let score = pips(opp) - pips(me) - 4;
  if (!contact(me, opp)) {
    // A race: also count checkers off and gaps in the home board as waste.
    return score + 2 * (me[OFF] - opp[OFF]);
  }
  let homePoints = 0, oppHome = 0;
  for (let i = 1; i <= 6; i++) {
    if (me[i] >= 2) homePoints++;
    if (opp[i] >= 2) oppHome++;
  }
  let run = 0, prime = 0;
  for (let i = 1; i <= 24; i++) {
    if (me[i] >= 2) {
      score += POINT[i];
      run++;
      prime = Math.max(prime, run);
      if (me[i] > 3) score -= 0.5 * (me[i] - 3);
    } else run = 0;
  }
  if (prime >= 3) score += 2 * (prime - 2) * (prime - 2);
  // Blots: the chance of being hit times what it costs.
  for (let i = 1; i <= 24; i++) {
    if (me[i] !== 1) continue;
    const at = 25 - i;   // the blot, in the opponent's numbering
    let shots = 0;
    for (let j = at + 1; j <= Math.min(BAR, at + 12); j++) if (opp[j]) shots += SHOTS[j - at];
    if (!shots) continue;
    score -= (Math.min(36, shots) / 36) * (25 - i + 4) * (1 + oppHome / 4);
  }
  // Opponents on the bar against a strong home board.
  score += opp[BAR] * (3 + 2 * homePoints);
  score -= me[BAR] * (3 + 2 * oppHome);
  return score;
}

// The play `evaluate` likes best among plays(me, opp, dice).
function greedy(me, opp, dice) {
  let best = null, bestScore = -Infinity;
  for (const p of plays(me, opp, dice)) {
    const v = evaluate(p.me, p.opp);
    if (v > bestScore) { bestScore = v; best = p; }
  }
  return best;
}

const MAX_TURNS = 400;

// Play the game out with greedy moves, `a` to roll: -> { aWins, kind }.
export function rollout(a, b, rng) {
  let me = a.slice(), opp = b.slice(), mover = true;
  for (let t = 0; t < MAX_TURNS; t++) {
    const x = 1 + Math.floor(rng() * 6), y = 1 + Math.floor(rng() * 6);
    const p = greedy(me, opp, x === y ? [x, x, x, x] : [x, y]);
    me = p.me; opp = p.opp;
    if (me[OFF] === CHECKERS) return { aWins: mover, kind: winKind(opp) };
    [me, opp] = [opp, me];
    mover = !mover;
  }
  return { aWins: mover === pips(me) < pips(opp), kind: "single" };
}

// ---- equity ------------------------------------------------------------------

const GAMMONS = 0.2;
const met = new Map();

// The chance of winning a match needing `a` points against `b`, with even
// games, a fifth of them gammons (no cube, no Crawford rule).
export function matchWinChance(a, b) {
  if (a <= 0) return 1;
  if (b <= 0) return 0;
  const key = a * 64 + b;
  if (!met.has(key)) {
    const g = GAMMONS;
    met.set(key, 0.5 * ((1 - g) * matchWinChance(a - 1, b) + g * matchWinChance(a - 2, b)) +
      0.5 * ((1 - g) * matchWinChance(a, b - 1) + g * matchWinChance(a, b - 2)));
  }
  return met.get(key);
}

// What a game won by `winner` for `points` is worth to `p`.
function equity(s, p, winner, points) {
  if (s.target === 1) return winner === p ? 1 : 0;
  const away = (q) => s.target - s.score[q] - (q === winner ? points : 0);
  return matchWinChance(away(p), away(other(p)));
}

// Rollouts with `roller` to roll, within the budget: [{ winner, kind }].
function results(s, roller, budget, max = Infinity) {
  const out = [];
  while (out.length < max && budget.more()) {
    const r = rollout(s.pos[roller], s.pos[other(roller)], budget.rng);
    out.push({ winner: r.aWins ? roller : other(roller), kind: r.kind });
  }
  return out;
}

const mean = (list, f) => list.reduce((a, x) => a + f(x), 0) / list.length;

function budgetOf({ timeMs = 1000, iterations = Infinity, rng = Math.random }) {
  const deadline = now() + Math.max(0, timeMs);
  let n = 0;
  return { rng, more: () => n++ < iterations && now() < deadline };
}

// ---- decisions ---------------------------------------------------------------

const DOUBLE_AT = 0.66;
const CANDIDATES = 4;
const plan = new Map();   // position key -> the remembered next step

const keyOf = (s) => `${s.turn}|${s.pos[1].join(",")}|${s.pos[2].join(",")}|${s.dice.join("")}|${s.score?.[1]}-${s.score?.[2]}`;

// The step to play now: [from, to] in the mover's numbering.
export function chooseStep(s, opts) {
  const key = keyOf(s);
  if (plan.has(key)) return plan.get(key);
  const p = s.turn, me = s.pos[p], opp = s.pos[other(p)];
  const all = plays(me, opp, s.dice).map((c) => ({ ...c, score: evaluate(c.me, c.opp), total: 0, runs: 0 }));
  all.sort((x, y) => y.score - x.score);
  const top = all.slice(0, CANDIDATES);
  const budget = budgetOf(opts);
  if (top.length > 1) {
    // Rounds of one rollout per candidate, with the same dice for each.
    let rounds = 0;
    while (budget.more()) {
      const seed = Math.floor(budget.rng() * 2 ** 31);
      for (const c of top) {
        const r = rollout(c.opp, c.me, seededRng(seed));
        c.total += equity(s, p, r.aWins ? other(p) : p, s.cube * KIND_POINTS[r.kind]);
      }
      rounds++;
    }
    if (rounds) top.sort((x, y) => y.total - x.total);
  }
  const best = top[0];
  // Remember the rest of the play for the next steps of this turn.
  if (plan.size > 1000) plan.clear();
  const t = { turn: p, pos: { 1: s.pos[1].slice(), 2: s.pos[2].slice() }, dice: s.dice.slice(), score: s.score };
  for (const st of best.steps) {
    plan.set(keyOf(t), [st.from, st.to]);
    step(t.pos[p], t.pos[other(p)], st.from, st.to);
    t.dice.splice(t.dice.indexOf(st.die), 1);
  }
  return [best.steps[0].from, best.steps[0].to];
}

// Should the player to roll double? (Only asked when they may.)
export function shouldDouble(s, opts) {
  const p = s.turn, q = other(p);
  const away = (x) => s.target - s.score[x];
  if (away(p) <= s.cube) return false;        // the cube already wins the match
  if (away(q) <= s.cube) return true;         // they win the match on any win anyway
  const list = results(s, p, budgetOf(opts), 600);
  if (list.length < 30) return false;
  const wins = mean(list, (r) => (r.winner === p ? 1 : 0));
  if (wins < DOUBLE_AT) return false;
  const value = (cube) => mean(list, (r) => equity(s, p, r.winner, cube * KIND_POINTS[r.kind]));
  const noDouble = value(s.cube), take = value(2 * s.cube), drop = equity(s, p, p, s.cube);
  return Math.min(take, drop) > noDouble;
}

// Should the player doubled take? The doubler is s.turn, to roll.
export function shouldTake(s, opts) {
  const d = s.turn, r = other(d);
  const drop = equity(s, r, d, s.cube);
  const list = results(s, d, budgetOf(opts), 600);
  if (list.length < 30) return true;
  const take = mean(list, (x) => equity(s, r, x.winner, 2 * s.cube * KIND_POINTS[x.kind]));
  return take >= drop;
}
