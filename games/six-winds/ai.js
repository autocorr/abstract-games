// The AI of Six Winds: an alpha-beta search on a board of its own that it
// plays moves on and takes them back from. Pure: no DOM.
//
// A side that can unite its pieces at once has won, which winningMove() tells
// without trying the moves, so the search sees that one move further. Other
// positions are judged by the evaluation (evaluate.js).
//
// The arrows left are bits, by the index of their direction. A move
// is packed as from | to << 8 | direction << 16.

import { seededRng } from "../../common/rng.js";
import { SWAP } from "../../common/swap.js";
import { evaluator } from "./evaluate.js";
import { OPENINGS } from "./openings.js";

const MATE = 1000000, MATED = MATE - 1000;   // beyond MATED: won or lost
const MAX_PLY = 60, MAX_MOVES = 768;         // moves at a ply, on the largest board
const EXACT = 1, LOWER = 2, UPPER = 3;
const TT_BITS = 17, TT_MASK = (1 << TT_BITS) - 1;   // 16 bytes an entry: 2 MB
const ALL = 63;

// Where moves come in the order they are tried; below, by their history.
const FIRST = 1 << 30, KILLER = 1 << 28, SECOND_KILLER = 1 << 27, CAPTURE = 1 << 20, MAX_HISTORY = 1 << 19;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

class Timeout extends Error {}

// A board's Zobrist keys, as two 32-bit halves.
const cache = new WeakMap();
function keysOf(board) {
  let t = cache.get(board);
  if (t) return t;
  const n = board.size, rng = seededRng(1);
  const keys = (k) => Int32Array.from({ length: k }, () => rng() * 4294967296);
  t = { z1: keys(2 * n), z2: keys(2 * n), zs1: keys(128), zs2: keys(128) };
  cache.set(board, t);
  return t;
}

// Emptied for each search, in which a position hardly ever comes up with two
// counts of turns without a capture (never within ten plies), so the keys leave
// the count out.
const TT = { check: null, move: null, score: null, info: null };
function clearTable() {
  for (const k of Object.keys(TT)) TT[k] = TT[k] ? TT[k].fill(0) : new Int32Array(1 << TT_BITS);
}

// A position to search from, with the moves to play and take back.
export function searchBoard(s) {
  const { lines, neighbours, size: n } = s.board, { z1, z2, zs1, zs2 } = keysOf(s.board);
  const cells = new Uint8Array(n);
  let side = s.turn - 1, left = 0, quiet = s.quiet, h1 = 0, h2 = 0;
  s.board.arrows.forEach((key, i) => { if (!s.taken.includes(key)) left |= 1 << i; });
  // Each side's pieces, as a list whose order changes; where[] finds them.
  const list = [new Uint8Array(32), new Uint8Array(32)], count = [0, 0], where = new Uint8Array(n);
  const judge = evaluator(s.board, list, count);
  const add = (p, id) => {
    list[p][count[p]] = id; where[id] = count[p]++; cells[id] = p + 1;
    h1 ^= z1[p * n + id]; h2 ^= z2[p * n + id];
    judge.add(p, id);
  };
  const remove = (p, id) => {
    const end = list[p][--count[p]];
    list[p][where[id]] = end; where[end] = where[id];
    cells[id] = 0; h1 ^= z1[p * n + id]; h2 ^= z2[p * n + id];
    judge.remove(p, id);
  };
  s.cells.forEach((v, id) => { if (v) add(v - 1, id); });

  const undo = [];
  function play(m) {
    const from = m & 255, to = m >> 8 & 255, captured = cells[to];
    undo.push(quiet, left, captured);
    quiet = captured ? 0 : quiet + 1;
    if (captured) remove(side ^ 1, to);
    remove(side, from);
    add(side, to);
    left &= ~(1 << (m >> 16));
    if (!(left & left - 1)) left = ALL;   // one left
    side ^= 1;
  }
  function unplay(m) {
    const captured = undo.pop();
    left = undo.pop();
    quiet = undo.pop();
    side ^= 1;
    remove(side, m >> 8 & 255);
    add(side, m & 255);
    if (captured) add(side ^ 1, m >> 8 & 255);
  }

  // Writes the moves into `out` from `at` on; returns where they end.
  function generate(out, at) {
    const own = side + 1;
    for (let i = 0; i < count[side]; i++) {
      const from = list[side][i];
      for (let d = 0; d < 6; d++) {
        if (!(left >> d & 1)) continue;
        const line = lines[from][d];
        for (let k = 0; k < line.length; k++) {
          const to = line[k], x = cells[to];
          if (x === own) break;
          out[at++] = from | to << 8 | d << 16;
          if (x) break;
        }
      }
    }
    return at;
  }

  // Fills `queue` with the group of the piece at `start`; returns its size.
  const queue = new Uint8Array(32), seen = new Int32Array(n);
  let stamp = 0;
  function groupOf(start) {
    const own = cells[start];
    let size = 0;
    seen[start] = ++stamp;
    queue[size++] = start;
    for (let i = 0; i < size; i++) {
      const near = neighbours[queue[i]];
      for (let j = 0; j < near.length; j++) {
        const id = near[j];
        if (cells[id] === own && seen[id] !== stamp) { seen[id] = stamp; queue[size++] = id; }
      }
    }
    return size;
  }
  const united = (p) => groupOf(list[p][0]) === count[p];

  // A move that unites the pieces of the side to move, or 0 if there is none.
  // The cell it ends on must touch every group but the moving piece's own, so
  // with more than four groups there is none.
  const label = new Uint8Array(n);      // each piece's group, as a bit
  const touches = new Uint8Array(n);    // the groups beside each cell
  const reached = new Uint8Array(n);
  function winningMove() {
    const own = side + 1, ids = list[side], k = count[side];
    let every = 0, cellsReached = 0, found = 0;
    for (let i = 0; i < k; i++) label[ids[i]] = 0;
    for (let i = 0; i < k; i++) {
      if (label[ids[i]]) continue;
      if (every === 15) return 0;
      const bit = every + 1;
      every |= bit;
      for (let j = groupOf(ids[i]) - 1; j >= 0; j--) label[queue[j]] = bit;
    }
    for (let i = 0; i < k; i++) {
      const near = neighbours[ids[i]];
      for (let j = 0; j < near.length; j++) {
        const id = near[j];
        if (cells[id] === own) continue;
        if (!touches[id]) reached[cellsReached++] = id;
        touches[id] |= label[ids[i]];
      }
    }
    for (let i = 0; i < cellsReached; i++) {
      const to = reached[i], missing = every & ~touches[to];
      touches[to] = 0;
      if (found || missing & missing - 1) continue;
      for (let d = 0; d < 6 && !found; d++) {
        if (!(left >> d & 1)) continue;
        // The first piece met going back from the cell is the one that could come.
        const back = lines[to][(d + 3) % 6];
        let j = 0;
        while (j < back.length && !cells[back[j]]) j++;
        if (j === back.length || cells[back[j]] !== own) continue;
        const from = back[j], captured = cells[to];
        if (missing && missing !== label[from]) continue;
        cells[from] = 0; cells[to] = own;
        if (groupOf(to) === k) found = from | to << 8 | d << 16;   // its own group may fall apart without it
        cells[from] = own; cells[to] = captured;
      }
    }
    return found;
  }

  return {
    cells, play, unplay, generate, united, winningMove,
    side: () => side,
    drawn: () => quiet >= s.board.quietLimit,
    score: () => judge.score(side, left),
    key1: () => h1 ^ zs1[side | left << 1],
    key2: () => h2 ^ zs2[side | left << 1],
  };
}

// The best move found from `s` as [from, to], or null if there is none.
// `stats`, if given, gets the depth finished, the score and the nodes. With
// `reduce` off, no move is searched less deeply than the others.
export function searchMove(s, { timeMs = 1000, maxNodes = Infinity, maxDepth = MAX_PLY - 1, reduce = true, rng = Math.random, stats = null } = {}) {
  if (s.winner !== null) return null;
  const { cells, play, unplay, generate, united, winningMove, drawn, side, score, key1, key2 } = searchBoard(s);
  const deadline = now() + Math.max(0, timeMs);
  let nodes = 0, limited = false;

  const win = winningMove();
  if (win) {
    if (stats) Object.assign(stats, { depth: 1, score: MATE - 1, nodes });
    return [win & 255, win >> 8 & 255];
  }

  const killers = new Int32Array(2 * (MAX_PLY + 1)), history = new Int32Array(2 * 8 * 256);
  const slot = (m) => side() << 11 | m >> 8;   // by side, direction and target
  // Every ply's moves, one after another, with the order to try them in.
  const moves = new Int32Array((MAX_PLY + 1) * MAX_MOVES), rank = new Int32Array(moves.length);
  const toTT = (v, ply) => (v > MATED ? v + ply : v < -MATED ? v - ply : v);
  const fromTT = (v, ply) => (v > MATED ? v - ply : v < -MATED ? v + ply : v);

  // What the move just played is worth to the player now to move. Uniting
  // one's own pieces was ruled out before, but a capture may unite the enemy's.
  const reply = (captured, depth, alpha, beta, ply) =>
    (captured && united(side()) ? MATE - ply : search(depth, alpha, beta, ply));

  // `from` is where this ply's moves go in `moves`.
  let from = 0;
  function search(depth, alpha, beta, ply) {
    nodes++;
    if (limited && ((nodes & 255) === 0 && now() > deadline || nodes > maxNodes)) throw new Timeout();
    if (drawn()) return 0;
    if (winningMove()) return MATE - ply - 1;
    if (depth <= 0 || ply >= MAX_PLY) return score();
    const at = key1() & TT_MASK, check = key2(), alpha0 = alpha;
    let first = 0;
    if (TT.info[at] && TT.check[at] === check) {
      first = TT.move[at];
      const v = fromTT(TT.score[at], ply), flag = TT.info[at] & 3;
      if (TT.info[at] >> 2 >= depth || Math.abs(TT.score[at]) > MATED) {
        if (flag === EXACT || flag === LOWER && v >= beta || flag === UPPER && v <= alpha) return v;
      }
    }
    const start = from, end = generate(moves, start), s0 = side() << 11;
    if (end === start) return -(MATE - ply);
    for (let i = start; i < end; i++) {
      const m = moves[i];
      rank[i] = m === first ? FIRST : m === killers[2 * ply] ? KILLER : m === killers[2 * ply + 1] ? SECOND_KILLER
        : history[s0 | m >> 8] + (cells[m >> 8 & 255] ? CAPTURE : 0);
    }
    from = end;
    let best = -Infinity, bestMove = 0;
    for (let i = start; i < end; i++) {
      let top = i;
      for (let j = i + 1; j < end; j++) if (rank[j] > rank[top]) top = j;
      const m = moves[top], h = s0 | m >> 8, captured = cells[m >> 8 & 255], tried = i - start;
      moves[top] = moves[i]; rank[top] = rank[i];
      play(m);
      let v;
      if (!tried) v = -reply(captured, depth - 1, -beta, -alpha, ply + 1);
      else {
        // Moves far down the order are tried less deeply first.
        const cut = reduce && depth >= 3 && tried >= 6 ? (depth >= 4 && tried >= 24 ? 2 : 1) : 0;
        v = -reply(captured, depth - 1 - cut, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && (cut || v < beta)) v = -reply(captured, depth - 1, -beta, -alpha, ply + 1);
      }
      unplay(m);
      if (v > best) { best = v; bestMove = m; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (!captured && killers[2 * ply] !== m) { killers[2 * ply + 1] = killers[2 * ply]; killers[2 * ply] = m; }
        history[h] = Math.min(MAX_HISTORY, history[h] + depth * depth);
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
  let root = Array.from(moves.subarray(0, generate(moves, 0)));
  if (!root.length) return null;
  for (let i = root.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [root[i], root[j]] = [root[j], root[i]];
  }
  let best = root[0], value = 0, done = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    limited = depth > 1;
    let alpha = -Infinity, top = 0;
    try {
      for (const m of root) {
        const captured = cells[m >> 8 & 255];
        play(m);
        let v;
        if (!top) v = -reply(captured, depth - 1, -Infinity, Infinity, 1);
        else {
          v = -reply(captured, depth - 1, -alpha - 1, -alpha, 1);
          if (v > alpha) v = -reply(captured, depth - 1, -Infinity, -alpha, 1);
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
  if (stats) Object.assign(stats, { depth: done, score: value, nodes });
  return [best & 255, best >> 8 & 255];
}

// The AI's move. White opens with one of the even first moves (openings.js),
// since Black may swap; Black swaps (`canSwap`) if the search favors White.
export function chooseMove(s, { canSwap = false, rng = Math.random, ...limits } = {}) {
  if (s.turn === 1 && s.board.starts[1].every((id) => s.cells[id] === 1) && s.board.starts[2].every((id) => s.cells[id] === 2)) {
    const even = OPENINGS[s.board.side].trim().split(/\s+/), [from, to] = even[Math.floor(rng() * even.length)].split("-");
    const move = s.moves.find((m) => s.board.cells[m[0]].tags.name === from && s.board.cells[m[1]].tags.name === to);
    if (move) return move;
  }
  const stats = {}, move = searchMove(s, { ...limits, rng, stats });
  return canSwap && stats.score < 0 ? SWAP : move;
}
