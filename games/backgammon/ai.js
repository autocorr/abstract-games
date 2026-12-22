// Backgammon AI: a hand-tuned evaluation, greedy rollouts and simple cube
// decisions. Pure: no DOM. The generic MCTS (common/ai/mcts.js) plays
// Backgammon badly: random rollouts of a long dice game say little, and the
// tree spends its time on chance plies. Instead:
//
//   - Checker play: every distinct way to play the roll is scored by
//     evaluate(), and the best is played at once. (Comparing the best few
//     by greedy rollouts gained nothing measurable.) The chosen play is
//     remembered, so its later steps need no new search.
//   - The cube: from rollouts, judged by the match-winning chances after
//     each result (common/match-play.js), with a fifth of games gammons.

import { BAR, OFF, CHECKERS, plays, pips, step, winKind, KIND_POINTS } from "./rules.js";
import { now } from "../../common/ai/mcts.js";
import { obviousDouble, worthDoubling, worthTaking } from "../../common/match-play.js";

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

// ---- the cube ----------------------------------------------------------------

export const GAMMONS = 0.2;

// Rollouts with `roller` to roll, within the budget:
// [{ winner, times, p }].
function results(s, roller, budget, max = Infinity) {
  const out = [];
  while (out.length < max && budget.more()) {
    const r = rollout(s.pos[roller], s.pos[other(roller)], budget.rng);
    out.push({ winner: r.aWins ? roller : other(roller), times: KIND_POINTS[r.kind] });
  }
  return out.map((r) => ({ ...r, p: 1 / out.length }));
}

function budgetOf({ timeMs = 1000, iterations = Infinity, rng = Math.random }) {
  const deadline = now() + Math.max(0, timeMs);
  let n = 0;
  return { rng, more: () => n++ < iterations && now() < deadline };
}

// ---- decisions ---------------------------------------------------------------

const plan = new Map();   // position key -> the remembered next step

const keyOf = (s) => `${s.turn}|${s.pos[1].join(",")}|${s.pos[2].join(",")}|${s.dice.join("")}`;

// The step to play now: [from, to] in the mover's numbering.
export function chooseStep(s) {
  const key = keyOf(s);
  if (plan.has(key)) return plan.get(key);
  const p = s.turn;
  const best = greedy(s.pos[p], s.pos[other(p)], s.dice);
  // Remember the rest of the play for the next steps of this turn.
  if (plan.size > 1000) plan.clear();
  const me = s.pos[p].slice(), opp = s.pos[other(p)].slice(), dice = s.dice.slice();
  for (const st of best.steps) {
    plan.set(keyOf({ turn: p, pos: { [p]: me, [other(p)]: opp }, dice }), [st.from, st.to]);
    step(me, opp, st.from, st.to);
    dice.splice(dice.indexOf(st.die), 1);
  }
  return [best.steps[0].from, best.steps[0].to];
}

// Should the player to roll double? (Only asked when they may.)
export function shouldDouble(s, opts) {
  const obvious = obviousDouble(s);
  if (obvious !== null) return obvious;
  const list = results(s, s.turn, budgetOf(opts), 600);
  return list.length >= 30 && worthDoubling(s, list, GAMMONS);
}

// Should the player doubled take? The doubler is s.turn, to roll.
export function shouldTake(s, opts) {
  const list = results(s, s.turn, budgetOf(opts), 600);
  return list.length < 30 || worthTaking(s, list, GAMMONS);
}
