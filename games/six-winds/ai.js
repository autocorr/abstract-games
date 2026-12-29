// The AI of Six Winds: alpha-beta (common/ai/board-search.js) on a board made
// for it. Pure: no DOM.
//
// A side that can unite its pieces at once has won, which winningMove() tells
// without trying the moves, so the search sees that one move further. Other
// positions are judged by the evaluation (evaluate.js).
//
// The arrows left are bits, by the index of their direction, which is also a
// move's own part (bits 16-18).

import { boardSearch, fromOf, toOf, CAPTURES, MATE, won, randomKeys } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";
import { SWAP } from "../../common/swap.js";
import { evaluator } from "./evaluate.js";
import { OPENINGS } from "./openings.js";

const ALL = 63;

// A board's Zobrist keys, as two 32-bit halves.
const cache = new WeakMap();
function keysOf(board) {
  let t = cache.get(board);
  if (t) return t;
  const n = board.size, rng = seededRng(1);
  const keys = (k) => randomKeys(k, rng);
  t = { z1: keys(2 * n), z2: keys(2 * n), zs1: keys(128), zs2: keys(128) };
  cache.set(board, t);
  return t;
}

// A position to search from. Its keys leave out the count of turns without a
// capture: in one search a position hardly ever comes up with two (never
// within ten plies).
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
    const from = fromOf(m), to = toOf(m), captured = cells[to];
    undo.push(quiet, left, captured);
    quiet = captured ? 0 : quiet + 1;
    if (captured) remove(side ^ 1, to);
    remove(side, from);
    add(side, to);
    left &= ~(1 << (m >> 16 & 7));
    if (!(left & left - 1)) left = ALL;   // one left
    side ^= 1;
  }
  function unplay(m) {
    const captured = undo.pop();
    left = undo.pop();
    quiet = undo.pop();
    side ^= 1;
    remove(side, toOf(m));
    add(side, fromOf(m));
    if (captured) add(side ^ 1, toOf(m));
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
          out[at++] = from | to << 8 | d << 16 | (x ? CAPTURES : 0);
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
        if (groupOf(to) === k) found = from | to << 8 | d << 16 | (captured ? CAPTURES : 0);   // its own group may fall apart without it
        cells[from] = own; cells[to] = captured;
      }
    }
    return found;
  }

  const drawn = () => quiet >= s.board.quietLimit;
  return {
    cells, play, unplay, generate, united, winningMove, drawn,
    side: () => side,
    // Uniting one's own pieces is seen a ply before, but a capture (quiet is 0)
    // may have united the enemy's.
    verdict(ply) {
      if (!quiet && united(side)) return won(ply);
      if (drawn()) return 0;
      return winningMove() ? won(ply + 1) : null;
    },
    score: () => judge.score(side, left),
    key1: () => h1 ^ zs1[side | left << 1],
    key2: () => h2 ^ zs2[side | left << 1],
  };
}

// The best move found from `s` as [from, to], or null if there is none.
// `limits` are boardSearch's; `stats`, if given, gets the depth finished, the
// score and the nodes.
export function searchMove(s, { stats = {}, ...limits } = {}) {
  if (s.winner !== null) return null;
  const board = searchBoard(s), win = board.winningMove();
  const found = win ? { move: win, depth: 1, score: MATE - 1, nodes: 0 } : boardSearch(board, limits);
  if (!found) return null;
  const { move, ...rest } = found;
  Object.assign(stats, rest);
  return [fromOf(move), toOf(move)];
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
