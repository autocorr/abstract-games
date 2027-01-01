// Alpha-beta search on a board of the game's own, which plays moves and takes
// them back: many times faster than alphabeta.js, which plays through the Game
// contract, but the game has to write that board. For two players who
// alternate, without chance. Pure: no DOM.
//
// A move is a positive integer of 20 bits, equal for equal moves of a position:
//   bits 0-7    from
//   bits 8-15   to
//   bits 16-18  the game's own (a direction, a kind of piece); with the target
//               they tell moves apart in the history of moves that did well
//   bit 19      CAPTURES, on moves that capture: they are tried early
//
// The board, from the view of the side to move:
//   side()             0 or 1
//   play(m), unplay(m)
//   generate(out, at)  writes the moves into `out` from `at` on (at most
//                      MAX_MOVES) and returns where they end; a side with no
//                      move has lost
//   verdict(ply)       the position's score if it is settled, else null:
//                      won(ply) or lost(ply) if the game is over, 0 for a
//                      draw. Never asked of the root.
//   winningMove()      a move that wins at once, or 0 if there is none (or
//                      none that is quick to tell)
//   score()            the evaluation, an integer within LIMIT either way
//   key1(), key2()     two independent 32-bit keys of the position
//   forced()           optional: the only move worth a thought, if there is just
//                      one, else 0. It costs no depth.
//   pass(), unpass()   optional: hands the turn over and back, in a game where
//                      having to move is hardly ever a burden. A side that
//                      would do well enough even so is searched no further.

import { now } from "./mcts.js";
import { shuffle } from "../rng.js";

export const CAPTURES = 1 << 19;
export const LIMIT = 300000;
export const MATE = 1000000, MATED = MATE - 1000;   // beyond MATED: won or lost
const MAX_PLY = 60, MAX_MOVES = 768;

// The score of a game that ends `ply` plies from the root.
export const won = (ply) => MATE - ply;
export const lost = (ply) => ply - MATE;

export const clampScore = (v) => Math.max(-LIMIT, Math.min(LIMIT, Math.round(v)));

export const fromOf = (m) => m & 255;
export const toOf = (m) => m >> 8 & 255;

// `n` random 32-bit numbers, to make keys of (Zobrist hashing).
export const randomKeys = (n, rng) => Int32Array.from({ length: n }, () => rng() * 4294967296);

// Where moves come in the order they are tried; below, by their history.
const FIRST = 1 << 30, KILLER = 1 << 28, SECOND_KILLER = 1 << 27, CAPTURE = 1 << 20, MAX_HISTORY = 1 << 19;

const EXACT = 1, LOWER = 2, UPPER = 3;
const TT_BITS = 17, TT_MASK = (1 << TT_BITS) - 1;   // 16 bytes an entry: 2 MB

// The transposition table, emptied for each search.
const TT = { check: null, move: null, score: null, info: null };
function clearTable() {
  for (const k of Object.keys(TT)) TT[k] = TT[k] ? TT[k].fill(0) : new Int32Array(1 << TT_BITS);
}

class Timeout extends Error {}

// The best move found on `board` as [from, to], or null if there is none.
// `stats`, if given, gets the depth finished (depth 1 always is), the score and
// the nodes. Where `depth` more plies are to be searched, 1 or 2, and only
// whether the position beats another is asked, no more than the first
// `lateMoves` * depth moves (from 3 up) and the captures are tried,
// unless all those lose. With `reduce` off, all moves are, none less deeply
// than the others. The board is left as it stands when time runs out, and is
// not to be used again.
export function boardSearch(board, { timeMs = 1000, maxNodes = Infinity, maxDepth = MAX_PLY - 1, lateMoves = Infinity, reduce = true, rng = Math.random, stats = {} } = {}) {
  const { side, play, unplay, generate, verdict, winningMove, score, key1, key2, forced, pass, unpass } = board;
  const report = (move, more) => { Object.assign(stats, more); return [fromOf(move), toOf(move)]; };
  const win = winningMove();
  if (win) return report(win, { depth: 1, score: won(1), nodes: 0 });

  const deadline = now() + Math.max(0, timeMs);
  let nodes = 0, limited = false;

  const killers = new Int32Array(2 * (MAX_PLY + 1)), history = new Int32Array(2 << 11);
  // Every ply's moves, one after another, with the order to try them in.
  const moves = new Int32Array((MAX_PLY + 1) * MAX_MOVES), rank = new Int32Array(moves.length);
  const toTT = (v, ply) => (v > MATED ? v + ply : v < -MATED ? v - ply : v);
  const fromTT = (v, ply) => (v > MATED ? v - ply : v < -MATED ? v + ply : v);

  // `from` is where this ply's moves go in `moves`.
  let from = 0;
  function search(depth, alpha, beta, ply, passed = false) {
    nodes++;
    if (limited && ((nodes & 255) === 0 && now() > deadline || nodes > maxNodes)) throw new Timeout();
    const known = verdict(ply);
    if (known !== null) return known;
    if (winningMove()) return won(ply + 1);
    if (ply >= MAX_PLY) return score();
    const only = forced ? forced() : 0;
    if (only) {
      play(only);
      const v = -search(depth, -beta, -alpha, ply + 1, passed);
      unplay(only);
      return v;
    }
    if (depth <= 0) return score();
    const at = key1() & TT_MASK, check = key2(), alpha0 = alpha;
    let first = 0;
    if (TT.info[at] && TT.check[at] === check) {
      first = TT.move[at];
      const v = fromTT(TT.score[at], ply), flag = TT.info[at] & 3;
      if (TT.info[at] >> 2 >= depth || Math.abs(TT.score[at]) > MATED) {
        if (flag === EXACT || flag === LOWER && v >= beta || flag === UPPER && v <= alpha) return v;
      }
    }
    const narrow = reduce && beta - alpha === 1;   // only asked whether it beats alpha
    if (pass && narrow && !passed && depth >= 2 && Math.abs(beta) <= LIMIT && score() >= beta) {
      pass();
      const v = -search(depth - 3, -beta, 1 - beta, ply + 1, true);
      unpass();
      if (v >= beta && v <= LIMIT) return v;
    }
    const start = from, end = generate(moves, start);
    if (end === start) return lost(ply);
    const enough = narrow && depth <= 2 ? lateMoves * depth : Infinity;
    const s0 = side() << 11;   // this side's part of the history
    for (let i = start; i < end; i++) {
      const m = moves[i], bare = m & ~CAPTURES;   // a killer may capture here
      rank[i] = m === first ? FIRST : bare === killers[2 * ply] ? KILLER : bare === killers[2 * ply + 1] ? SECOND_KILLER
        : history[s0 | m >> 8 & 2047] + (m & CAPTURES ? CAPTURE : 0);
    }
    from = end;
    let best = -Infinity, bestMove = 0;
    for (let i = start; i < end; i++) {
      let top = i;
      for (let j = i + 1; j < end; j++) if (rank[j] > rank[top]) top = j;
      const m = moves[top], tried = i - start;
      moves[top] = moves[i]; rank[top] = rank[i];
      if (tried >= enough && !(m & CAPTURES) && best >= -LIMIT) break;   // captures come before
      play(m);
      let v;
      if (!tried) v = -search(depth - 1, -beta, -alpha, ply + 1);
      else {
        // Moves far down the order are tried less deeply first.
        const cut = reduce && depth >= 3 && tried >= 6 ? (depth >= 4 && tried >= 24 ? 2 : 1) : 0;
        v = -search(depth - 1 - cut, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && (cut || v < beta)) v = -search(depth - 1, -beta, -alpha, ply + 1);
      }
      unplay(m);
      if (v > best) { best = v; bestMove = m; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (!(m & CAPTURES) && killers[2 * ply] !== m) { killers[2 * ply + 1] = killers[2 * ply]; killers[2 * ply] = m; }
        const slot = s0 | m >> 8 & 2047;
        history[slot] = Math.min(MAX_HISTORY, history[slot] + depth * depth);
        break;
      }
    }
    from = start;
    TT.check[at] = check;
    TT.move[at] = bestMove;
    TT.score[at] = toTT(best, ply);
    TT.info[at] = depth << 2 | (best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT);
    return best;
  }

  clearTable();
  let root = shuffle(Array.from(moves.subarray(0, generate(moves, 0))), rng);
  if (!root.length) return null;
  let best = root[0], value = 0, done = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    limited = depth > 1;
    let alpha = -Infinity, top = 0;
    try {
      for (const m of root) {
        play(m);
        let v;
        if (!top) v = -search(depth - 1, -Infinity, Infinity, 1);
        else {
          v = -search(depth - 1, -alpha - 1, -alpha, 1);
          if (v > alpha) v = -search(depth - 1, -Infinity, -alpha, 1);
        }
        unplay(m);
        if (v > alpha) { alpha = v; top = m; }
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // The previous best was searched first, so anything better is real.
      if (top) { best = top; value = alpha; }
      break;
    }
    best = top;
    value = alpha;
    done = depth;
    root = [top, ...root.filter((m) => m !== top)];
    if (Math.abs(value) > MATED || root.length === 1 || now() > deadline) break;
  }
  return report(best, { depth: done, score: value, nodes });
}
