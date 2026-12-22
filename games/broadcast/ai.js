// The AI's doubling cube decisions in a Broadcast match. Pure: no DOM.
//
// The cube needs the chance of winning the game. Random playouts, good enough for
// the search to compare moves, say little about it: a corner held late in the
// game is easily lost to a player who aims for it, and among positions won in
// 90% of random playouts the AI went on to win only 56%. So the rollouts here
// are greedy: both sides sow for the scoring corners. Against games the AI
// played with itself, their win rate was close to its own, a little too far
// from even (hence TRUST).

import { now } from "../../common/ai/mcts.js";
import { obviousDouble, worthDoubling, worthTaking } from "../../common/match-play.js";
import { DIE, turnOptions, sowPaths, freeSowable, cornersOf, gameResult, put, sow } from "./rules.js";

const other = (p) => 3 - p;

// ---- greedy rollouts ---------------------------------------------------------

// The sowing paths of h steps from `id` that end on a scoring corner, kept
// per board.
const cornerPaths = new WeakMap();
function pathsToCorners(board, id, h) {
  if (!cornerPaths.has(board)) cornerPaths.set(board, new Map());
  const cache = cornerPaths.get(board);
  const key = id * DIE + h;
  if (!cache.has(key)) cache.set(key, sowPaths(board, id, h).filter((p) => board.corners.includes(p[h])));
  return cache.get(key);
}

// Corners the mover would cap after sowing `path`, less the opponent's.
function leadAfter(s, path) {
  const { board, stacks, tops, turn } = s;
  const lifted = stacks[path[0]];
  let lead = 0;
  for (const c of board.corners) {
    const step = path.lastIndexOf(c);   // the last checker dropped there is on top
    const top = step > 0 ? lifted[step - 1] : step === 0 ? turn : tops[c];
    if (top) lead += top === turn ? 1 : -1;
  }
  return lead;
}

const AIMED = 6, STRAY = 3;   // paths tried a sow: to a corner (per stack), and at random

// Play the game out from the start of a turn: returns gameResult's { winner,
// times }. Both sides place on vacant corners first, sow for the best corner
// lead among a few paths, and spend a free sow when it takes the lead and the roll cannot.
export function rollout(state, rng) {
  const s = {
    board: state.board, stacks: state.stacks.map((st) => st.slice()), tops: state.tops.slice(),
    turn: state.turn, free: state.free.slice(), dice: [0, 0],
  };
  const { board, stacks } = s;
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const die = () => 1 + Math.floor(rng() * DIE);

  function strayPath(id) {
    const path = [id];
    while (path.length <= stacks[id].length) {
      const n = pick(board.neighbours[path[path.length - 1]]);
      if (n !== path[path.length - 2]) path.push(n);
    }
    return path;
  }
  function bestSow(ids) {
    const best = { path: null, lead: -Infinity };
    let bestScore = -Infinity;
    const consider = (path) => {
      const lead = leadAfter(s, path), score = lead + rng() * 0.5;   // ties broken at random
      if (score > bestScore) { bestScore = score; best.path = path; best.lead = lead; }
    };
    for (const id of ids) {
      const paths = pathsToCorners(board, id, stacks[id].length);
      if (paths.length) for (let i = 0; i < AIMED; i++) consider(pick(paths));
    }
    for (let i = 0; i < STRAY; i++) consider(strayPath(pick(ids)));
    return best;
  }

  for (;;) {
    s.dice = [die(), die()];
    const { kind, ids } = turnOptions(s);
    if (!ids.length) return gameResult(s);
    let path = null, lead = cornersOf(s, s.turn) - cornersOf(s, other(s.turn));
    if (kind === "sow") ({ path, lead } = bestSow(ids));
    if (s.free[s.turn] && lead < 1) {
      const sowable = freeSowable(s);
      const free = sowable.length ? bestSow(sowable) : null;
      if (free && free.lead >= 1) {
        path = free.path;
        s.free[s.turn]--;
      }
    }
    if (path) {
      sow(s, path);
    } else {
      const corners = kind === "place" ? ids.filter((id) => board.corners.includes(id)) : [];
      put(s, pick(corners.length ? corners : ids));
    }
    s.turn = other(s.turn);
  }
}

// ---- the cube ------------------------------------------------------------------

const ROLLOUTS = 1000, ENOUGH = 30;
const TRUST = 0.8;   // how far to trust a win rate's distance from even
const SWEEPS = 0.1;  // the share of games won by a sweep: 3% on the default board, 14% on size 5

// How the game may end, from rollouts within the budget, for
// common/match-play.js; null if there was no time for enough of them.
function results(s, { timeMs = 1000, iterations = Infinity, rng = Math.random }) {
  const deadline = now() + Math.max(0, timeMs);
  const most = Math.min(ROLLOUTS, iterations);
  const wins = { 1: 0, 2: 0 }, sweeps = { 1: 0, 2: 0 };
  let n = 0;
  while (n < most && now() < deadline) {
    const { winner, times } = rollout(s, rng);
    wins[winner]++;
    if (times === 2) sweeps[winner]++;
    n++;
  }
  if (n < ENOUGH) return null;
  return [1, 2].flatMap((winner) => {
    const p = 0.5 + TRUST * (wins[winner] / n - 0.5);
    const swept = wins[winner] ? sweeps[winner] / wins[winner] : 0;
    return [{ winner, times: 1, p: p * (1 - swept) }, { winner, times: 2, p: p * swept }];
  });
}

// Should the player to roll double? (Only asked when they may.)
export function shouldDouble(s, opts) {
  const obvious = obviousDouble(s);
  if (obvious !== null) return obvious;
  const list = results(s, opts);
  return !!list && worthDoubling(s, list, SWEEPS);
}

// Should the player doubled take? The doubler is s.turn, to roll.
export function shouldTake(s, opts) {
  const list = results(s, opts);
  return !list || worthTaking(s, list, SWEEPS);
}
