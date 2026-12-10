// Alpha-beta search over the Game contract, for deterministic two-player
// games with a static evaluation (the chess variants). Pure: no DOM.
//
// A game opts in with `alphaBeta` hooks; mcts() hands such positions here:
//   enabled(s)       -> whether to search `s` this way (default: always)
//   evaluate(s, p)   -> the position's score for player p, in centipawns
//                       (a Pawn about 100)
//   key(s)           -> a string naming the position, for the
//                       transposition table
//   noisy(s, move)   -> whether quiescence search follows the move
//                       (captures, promotions)
//   order(s, move)   -> a number ranking moves, higher searched first
//
// Iterative deepening negamax with a transposition table, killer moves and
// a quiescence search of noisy moves. A ply after which the same player is
// to move again (a chess promotion choice) continues the turn: it costs no
// depth and its value is not negated. The search needs no chance plies: a
// position with one ahead is scored by its evaluation.
//
// Plies are played with game.clone and game.applyMove, so any game can be
// searched; each node costs a full move generation.

import { moveKey, CHANCE } from "../engine.js";
import { shuffle } from "../rng.js";

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const MATE = 1000000;
const MAX_PLY = 128;
// Past this many entries the transposition table starts again: about 213
// bytes an entry (a chess key of 80 characters), so about 21 MB.
const TT_MAX = 100000;
const EXACT = 0, LOWER = 1, UPPER = 2;

class Timeout extends Error {}

// Whether two moves are the same: moveKey(a) === moveKey(b), without
// building the keys.
function same(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return a != null && b != null && moveKey(a) === moveKey(b);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Search `state` and return the best move found (null if the game is over
// or no decision is due). Completes depth 1 whatever the budget; deeper
// iterations stop at `timeMs` or after `maxNodes` nodes.
export function alphaBeta(game, state, { timeMs = 1000, maxNodes = Infinity, maxDepth = 64, rng = Math.random, stats = null } = {}) {
  const hooks = game.alphaBeta;
  if (game.outcome(state)) return null;
  const me = game.toMove(state);
  if (me === CHANCE) return null;
  const rootMoves = shuffle(game.legalMoves(state).slice(), rng);
  if (rootMoves.length <= 1) return rootMoves[0] ?? null;

  const deadline = now() + Math.max(0, timeMs);
  const tt = new Map();
  const killers = Array.from({ length: MAX_PLY }, () => [null, null]);
  let nodes = 0, limited = false;

  function tick() {
    nodes++;
    if (limited && ((nodes & 255) === 0 && now() > deadline || nodes > maxNodes)) throw new Timeout();
  }

  // The score of the finished game `s` for `pov`, preferring quick wins
  // and slow losses.
  function terminal(s, pov, ply) {
    const { winner } = game.outcome(s);
    return winner === 0 ? 0 : winner === pov ? MATE - ply : -(MATE - ply);
  }

  // Play `move` from `s` (whose mover is `pov`) and score the result for
  // pov: by `inner(child, sameSide)`, or as a finished game.
  function child(s, move, pov, ply, inner) {
    const c = game.clone(s);
    game.applyMove(c, move);
    if (game.outcome(c)) return terminal(c, pov, ply + 1);
    const next = game.toMove(c);
    if (next === CHANCE) return hooks.evaluate(c, pov);
    return inner(c, next === pov);
  }

  // Moves in search order: the table's move, then by the game's order with
  // killers just after noisy moves.
  function ordered(s, moves, best, ply) {
    const [k1, k2] = killers[ply] || [];
    const scored = moves.map((m) => {
      let score = hooks.order ? hooks.order(s, m) : 0;
      if (best && same(m, best)) score += 1e9;
      else if (k1 && same(m, k1)) score += 0.5;
      else if (k2 && same(m, k2)) score += 0.4;
      return { m, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  function quiesce(s, alpha, beta, ply) {
    tick();
    const pov = game.toMove(s);
    const stand = hooks.evaluate(s, pov);
    if (stand >= beta || ply >= MAX_PLY - 1) return stand;
    if (stand > alpha) alpha = stand;
    const noisy = game.legalMoves(s).filter((m) => hooks.noisy(s, m));
    for (const { m } of ordered(s, noisy, null, ply)) {
      const v = child(s, m, pov, ply, (c, same) => (same ? quiesce(c, alpha, beta, ply + 1) : -quiesce(c, -beta, -alpha, ply + 1)));
      if (v > alpha) {
        alpha = v;
        if (alpha >= beta) break;
      }
    }
    return alpha;
  }

  // Mate scores are stored relative to the node, so they move with it.
  const toTT = (v, ply) => (v > MATE - MAX_PLY ? v + ply : v < -(MATE - MAX_PLY) ? v - ply : v);
  const fromTT = (v, ply) => (v > MATE - MAX_PLY ? v - ply : v < -(MATE - MAX_PLY) ? v + ply : v);

  function search(s, depth, alpha, beta, ply) {
    if (depth <= 0 || ply >= MAX_PLY - 1) return quiesce(s, alpha, beta, ply);
    tick();
    const pov = game.toMove(s);
    const key = hooks.key(s);
    const entry = tt.get(key);
    if (entry && entry.depth >= depth) {
      const v = fromTT(entry.value, ply);
      if (entry.flag === EXACT || (entry.flag === LOWER && v >= beta) || (entry.flag === UPPER && v <= alpha)) return v;
    }
    const alpha0 = alpha;
    let best = -Infinity, bestMove = null;
    for (const { m } of ordered(s, game.legalMoves(s), entry && entry.move, ply)) {
      const v = child(s, m, pov, ply, (c, sameSide) =>
        (sameSide ? search(c, depth, alpha, beta, ply + 1) : -search(c, depth - 1, -beta, -alpha, ply + 1)));
      if (v > best) { best = v; bestMove = m; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (!hooks.noisy(s, m) && !same(killers[ply][0], m)) killers[ply] = [m, killers[ply][0]];
        break;
      }
    }
    if (tt.size >= TT_MAX) tt.clear();
    tt.set(key, { depth, value: toTT(best, ply), flag: best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT, move: bestMove });
    return best;
  }

  // The root: every move with a full window ordering by the last
  // iteration's scores, so the best so far is searched first.
  let order = rootMoves.map((m) => ({ m, score: hooks.order ? hooks.order(state, m) : 0 }));
  order.sort((a, b) => b.score - a.score);
  let bestMove = order[0].m, bestScore = -Infinity, depthDone = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    limited = depth > 1;
    let alpha = -Infinity;
    const scores = new Map();
    try {
      for (const entry of order) {
        const v = child(state, entry.m, me, 0, (c, same) =>
          (same ? search(c, depth, alpha, Infinity, 1) : -search(c, depth - 1, -Infinity, -alpha, 1)));
        scores.set(entry, v);
        if (v > alpha) alpha = v;
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // A partial iteration still counts if its first (previous best) move
      // was searched: any move found better has been searched in full.
      const [first] = order;
      if (scores.has(first)) {
        let top = first;
        for (const [entry, v] of scores) if (v > scores.get(top)) top = entry;
        bestMove = top.m;
        bestScore = scores.get(top);
      }
      break;
    }
    // Moves after the first are searched with a window: their scores are
    // bounds, which still rank them against the best.
    order = [...order].sort((a, b) => scores.get(b) - scores.get(a));
    bestMove = order[0].m;
    bestScore = scores.get(order[0]);
    depthDone = depth;
    if (Math.abs(bestScore) > MATE - MAX_PLY) break;   // a forced mate either way
    if (now() > deadline || nodes > maxNodes) break;
  }
  if (stats) Object.assign(stats, { depth: depthDone, nodes, score: bestScore });
  return bestMove;
}
