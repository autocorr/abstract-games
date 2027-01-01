// The AI of Yavalath: alpha-beta (common/ai/board-search.js) on a board made
// for it. Pure: no DOM.
//
// A line of the board is a number in base 3, a digit a cell (0 empty, else the
// player's number), and tables made once tell of every such number what a
// stone on each empty cell would do for either player. So playing a stone
// looks up its three lines, and the board always knows where either side would
// win, where it may not play and where it would threaten to win. A threat is
// answered without costing the search any depth. Other positions are judged by
// the evaluation (evaluate.js), whose sums are kept up with the lines.

import { boardSearch, toOf, won, lost, randomKeys, clampScore, CAPTURES } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";
import { SWAP } from "../../common/swap.js";
import { SHORTEST, LONGEST, POW3, OFFSET, STATES, AROUND, siteWeights, mobilityAt } from "./evaluate.js";

// What a stone of player 1 on a cell would do in one line, each two bits so that
// a cell's three lines can be added up; player 2's are six bits higher.
const WINS = 1, THREE = 4, THREAT = 16, OTHER = 6;

// EFFECTS[16 * line + i]: those bits for cell i of the line numbered `line`.
const EFFECTS = new Uint16Array(16 * STATES);
function runLength(row, i, p) {
  let a = i, b = i;
  while (row[a - 1] === p) a--;
  while (row[b + 1] === p) b++;
  return b - a + 1;
}
for (let len = SHORTEST; len <= LONGEST; len++) {
  const row = new Array(len);
  for (let n = 0; n < POW3[len]; n++) {
    for (let i = 0; i < len; i++) row[i] = Math.floor(n / POW3[i]) % 3;
    for (let i = 0; i < len; i++) {
      if (row[i]) continue;
      let bits = 0;
      for (const p of [1, 2]) {
        row[i] = p;
        const run = runLength(row, i, p);
        let effect = run >= 4 ? WINS : run === 3 ? THREE : 0;
        if (!effect) for (let j = 0; j < len; j++) if (!row[j] && runLength(row, j, p) >= 4) effect = THREAT;
        bits |= effect << OTHER * (p - 1);
      }
      row[i] = 0;
      EFFECTS[16 * (OFFSET[len] + n) + i] = bits;
    }
  }
}

// For a cell's three lines added up: whether player 1 (bits 0-2) and player 2
// (bits 3-5) would win there, may not play there, or would threaten a win.
const MAY_WIN = 1, BARRED = 2, MAY_THREATEN = 4;
const KINDS = new Uint8Array(1 << 12);
for (let sum = 0; sum < KINDS.length; sum++) {
  const kind = (bits) => (bits & 3 ? MAY_WIN : bits & 12 ? BARRED : bits & 48 ? MAY_THREATEN : 0);
  KINDS[sum] = kind(sum & 63) | kind(sum >> OTHER) << 3;
}

// A cell's distance from the center.
const ringOf = ({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));

// Per board: each line's cells and its number when empty; for each cell and
// axis the line and the cell's place in it; the hexagons of seven cells; the
// cells from the center out, to try moves in that order at first; and Zobrist keys.
const cache = new WeakMap();
export function linesOf(board) {
  let t = cache.get(board);
  if (t) return t;
  const n = board.size, rng = seededRng(1), half = board.nd / 2;
  const cells = [], empty = [], lineAt = new Uint8Array(3 * n), placeAt = new Uint8Array(3 * n);
  for (let id = 0; id < n; id++) for (let a = 0; a < half; a++) {
    if (board.step(id, a + half) >= 0) continue;
    const line = [];
    for (let c = id; c >= 0; c = board.step(c, a)) {
      lineAt[3 * c + a] = empty.length;
      placeAt[3 * c + a] = line.length;
      line.push(c);
    }
    empty.push(OFFSET[line.length]);
    cells.push(...line, ...new Array(16 - line.length).fill(0));
  }
  // The hexagons of seven cells: a number in base 3 each, its center's digit
  // first, then those round it. Each cell's own are hexes[hexAt[id]] on.
  const of = Array.from({ length: n }, () => []), aroundEmpty = [];
  for (const { id, coord } of board.cells) {
    const ring = [0, 1, 2, 3, 4, 5].map((d) => board.step(id, d));
    if (ring.includes(-1)) continue;
    [id, ...ring].forEach((c, i) => of[c].push([aroundEmpty.length, POW3[i]]));
    aroundEmpty.push(AROUND * ringOf(coord));
  }
  const hexAt = new Int32Array(n + 1);
  of.forEach((list, id) => { hexAt[id + 1] = hexAt[id] + list.length; });
  const hexes = Uint8Array.from(of.flat(), ([h]) => h), hexBy = Int32Array.from(of.flat(), ([, by]) => by);
  const order = Uint8Array.from(board.cells.slice().sort((a, b) => ringOf(a.coord) - ringOf(b.coord)), (c) => c.id);
  t = {
    order, hexes, hexAt, hexBy, aroundEmpty: Int32Array.from(aroundEmpty),
    cells: Uint8Array.from(cells), empty: Int32Array.from(empty), lineAt, placeAt,
    z1: randomKeys(2 * n, rng), z2: randomKeys(2 * n, rng), pass: randomKeys(2, rng),
  };
  cache.set(board, t);
  return t;
}

// A position to search from, judged by `weights` (see evaluate.js).
export function searchBoard(s, weights = siteWeights()) {
  const n = s.board.size, { cells: lineCells, empty, lineAt, placeAt, z1, z2, pass: zp, hexes, hexAt, hexBy, aroundEmpty, order } = linesOf(s.board);
  const { own, other, ownAround, otherAround, mobility } = weights;
  const cells = new Uint8Array(n), lines = empty.slice();
  const sums = new Uint16Array(n);   // what a stone on each empty cell would do
  // Per side: how many cells it would win on, the sum of their ids (the cell, if
  // there is one), and how many it may not play on.
  const wins = [0, 0], winAt = [0, 0], barred = [0, 0], scores = [0, 0];
  let side = s.turn - 1, left = n, h1 = 0, h2 = 0;
  for (const line of lines) { scores[0] += own[line]; scores[1] += other[line]; }
  const around = aroundEmpty.slice();
  for (const a of around) { scores[0] += ownAround[a]; scores[1] += otherAround[a]; }

  function count(id, kinds, sign) {
    if (kinds & MAY_WIN) { wins[0] += sign; winAt[0] += sign * id; } else if (kinds & BARRED) barred[0] += sign;
    if (kinds & MAY_WIN << 3) { wins[1] += sign; winAt[1] += sign * id; } else if (kinds & BARRED << 3) barred[1] += sign;
  }
  // Player p + 1's stone on `id` comes (sign 1) or goes (-1).
  function change(id, p, sign) {
    for (let k = 3 * id; k < 3 * id + 3; k++) {
      const line = lineAt[k], place = placeAt[k], was = lines[line], is = was + sign * (p + 1) * POW3[place];
      lines[line] = is;
      scores[0] += own[is] - own[was];
      scores[1] += other[is] - other[was];
      for (let i = 0; i < LONGEST; i++) {
        const a = EFFECTS[16 * was + i], b = EFFECTS[16 * is + i];
        if (a === b) continue;
        const c = lineCells[16 * line + i], before = KINDS[sums[c]], after = KINDS[sums[c] += b - a];
        if (before !== after) { count(c, before, -1); count(c, after, 1); }
      }
    }
    for (let k = hexAt[id]; k < hexAt[id + 1]; k++) {
      const h = hexes[k], was = around[h], is = was + sign * (p + 1) * hexBy[k];
      around[h] = is;
      scores[0] += ownAround[is] - ownAround[was];
      scores[1] += otherAround[is] - otherAround[was];
    }
    cells[id] = sign > 0 ? p + 1 : 0;
    left -= sign;
    h1 ^= z1[p * n + id];
    h2 ^= z2[p * n + id];
  }
  s.cells.forEach((v, id) => { if (v) change(id, v - 1, 1); });

  return {
    cells, wins, barred, lines, around,
    left: () => left,
    side: () => side,
    play(m) { change(toOf(m), side, 1); side ^= 1; },
    unplay(m) { side ^= 1; change(toOf(m), side, -1); },
    pass() { side ^= 1; h1 ^= zp[0]; h2 ^= zp[1]; },
    unpass() { side ^= 1; h1 ^= zp[0]; h2 ^= zp[1]; },
    // Against a threat to win, only the cells that stop one; where none can be
    // played, every move.
    generate(out, at) {
      const shift = 3 * side, facing = wins[side ^ 1] ? MAY_WIN << 3 - shift : 0, start = at;
      for (let pass = facing ? 0 : 1; pass < 2 && at === start; pass++) {
        for (let i = 0; i < n; i++) {
          const id = order[i], kinds = KINDS[sums[id]];
          if (cells[id] || kinds >> shift & BARRED || !pass && !(kinds & facing)) continue;
          out[at++] = id << 8 | (kinds >> shift & MAY_THREATEN ? CAPTURES : 0);
        }
      }
      return at;
    },
    // Lost without a move, or against two threats to win or one that may not be
    // stopped, unless it wins first.
    verdict(ply) {
      if (barred[side] === left) return lost(ply);
      const threats = wins[side ^ 1];
      if (!threats || wins[side]) return null;
      return threats > 1 || KINDS[sums[winAt[side ^ 1]]] >> 3 * side & BARRED ? lost(ply + 2) : null;
    },
    winningMove() {
      if (!wins[side]) return 0;
      if (wins[side] === 1) return winAt[side] << 8 | 1;
      for (let id = 0; ; id++) if (KINDS[sums[id]] >> 3 * side & MAY_WIN) return id << 8 | 1;
    },
    // The move that stops the other side's only threat to win (`from` is 1, so
    // that no move is 0).
    forced: () => (wins[side ^ 1] === 1 ? winAt[side ^ 1] << 8 | 1 : 0),
    score: () => clampScore(scores[side] + mobility[mobilityAt(left, barred[side ^ 1] - barred[side])]),
    key1: () => h1,
    key2: () => h2,
  };
}

// The best move found from `s` as a cell, or null if there is none; the limits
// are boardSearch's.
export function searchMove(s, { weights, ...limits } = {}) {
  const found = s.over ? null : boardSearch(searchBoard(s, weights), limits);
  return found && found[1];
}

// The cells for a first move that leaves the players about even, as White may
// swap: the outer ring, and one step in from a corner. To a deep search each
// was worth within 0.3 logits of nothing to either side; further in, Black
// stands better.
export const evenOpenings = (board) => board.cells.filter(({ coord }) => {
  const ring = ringOf(coord), { q, r } = coord;
  return ring === 4 || ring === 3 && (!q || !r || !(q + r));
}).map((c) => c.id);

// The AI's move, as a cell or SWAP. With the swap to come, Black opens evenly;
// White swaps (`canSwap`) if the search favors Black.
export function chooseMove(s, { canSwap = false, rng = Math.random, ...limits } = {}) {
  if (!s.swapClosed && s.last < 0) {
    const even = evenOpenings(s.board);
    return even[Math.floor(rng() * even.length)];
  }
  const stats = {}, move = searchMove(s, { ...limits, rng, stats });
  return canSwap && stats.score < 0 ? SWAP : move;
}
