// Paco Ŝako's evaluation for the AI: how well the side to move stands, judged
// from the position alone, in thousandths of a logit. Pure: no DOM.
//
// It adds a few linear terms to a small network (networks.js), which were
// trained together. The network's sums are kept twice, as each player sees
// the board: Black's view is upside down, with the colors swapped. Its inputs,
// for a view, are
//   what each square holds: one of 37 kinds, a piece or a union,
//   the rights to castle,
//   each piece but the Kings by its place from the viewer's King.
// The terms, for the mover and then the opponent, count the squares they bear
// on (by chains too, by the rough reckoning of spread()), those beside the
// enemy King and the lone enemy pieces; then whether each bears on the enemy
// King, and how long ago the last new union was.

import { decodeRows, addRow, subtractRow, output } from "../../common/ai/network.js";
import { clampScore } from "../../common/ai/board-search.js";
import { WHITE, BLACK, K, other, pieceOf, spread } from "./rules.js";
import { NETWORK } from "./networks.js";

const ROWS = decodeRows(NETWORK.inputs);
const UNITS = NETWORK.bias.length;
const TERMS = NETWORK.terms.map((x) => 1000 * x), OUT = NETWORK.out.map((x) => 1000 * x);
const OUT_MOVER = OUT.slice(0, UNITS), OUT_OTHER = OUT.slice(UNITS);

// The rows of the inputs: by kind and square, then castling, then by place.
const KINDS = 37, CASTLING = KINDS * 64, PLACES = CASTLING + 4, SPAN = 15;

// The kind of a square with the viewer's piece a and the other player's b.
const kind = (a, b) => (!b ? a - 1 : !a ? 5 + b : 12 + 5 * (a - 1) + b - 1);

// Call change(sums, ROWS, row) for the inputs of value `x` on square `sq`, for
// `viewer` with their King on `king`.
function eachRow(x, sq, viewer, king, sums, change) {
  const a = pieceOf(x, viewer), b = pieceOf(x, other(viewer)), paired = a && b ? 10 : 0;
  if (viewer === BLACK) { sq ^= 56; king ^= 56; }
  change(sums, ROWS, kind(a, b) * 64 + sq);
  const place = PLACES + ((sq >> 3) - (king >> 3) + 7) * SPAN + (sq & 7) - (king & 7) + 7;
  if (a && a !== K) change(sums, ROWS, (paired + a - 1) * SPAN * SPAN + place);
  if (b && b !== K) change(sums, ROWS, (paired + 5 + b - 1) * SPAN * SPAN + place);
}
const castlingRow = (i, viewer) => CASTLING + (viewer === BLACK ? i ^ 2 : i);

export const newSums = () => [WHITE, BLACK].map(() => new Int32Array(UNITS));

function sumUp(s, viewer, king, sums) {
  sums.set(NETWORK.bias);
  for (let sq = 0; sq < 64; sq++) if (s.cells[sq]) eachRow(s.cells[sq], sq, viewer, king, sums, addRow);
  for (let i = 0; i < 4; i++) if (s.castling >> i & 1) addRow(sums, ROWS, castlingRow(i, viewer));
}

// The sums of `s`, whose Kings are on `kings` (White's first).
export function setSums(s, kings, sums) {
  for (const viewer of [WHITE, BLACK]) sumUp(s, viewer, kings[viewer - 1], sums[viewer - 1]);
}

// The sums of `s` from `oldSums`, those of `old`. They differ on the first `n`
// squares of `changed`.
export function updateSums(old, oldKings, oldSums, s, kings, sums, changed, n) {
  for (let viewer = WHITE; viewer <= BLACK; viewer++) {
    const v = viewer - 1, mine = sums[v], king = kings[v];
    if (king !== oldKings[v]) {
      sumUp(s, viewer, king, mine);
      continue;
    }
    mine.set(oldSums[v]);
    for (let i = 0; i < n; i++) {
      const sq = changed[i];
      if (old.cells[sq]) eachRow(old.cells[sq], sq, viewer, king, mine, subtractRow);
      if (s.cells[sq]) eachRow(s.cells[sq], sq, viewer, king, mine, addRow);
    }
    const lost = old.castling ^ s.castling;
    if (lost) for (let i = 0; i < 4; i++) if (lost >> i & 1) subtractRow(mine, ROWS, castlingRow(i, viewer));
  }
}

// What the network makes of a position, for `player` to move.
export const networkScore = (player, sums) =>
  output(sums[player - 1], OUT_MOVER) + output(sums[2 - player], OUT_OTHER);

const NEXT_TO = Array.from({ length: 64 }, (_, a) => Uint8Array.from({ length: 64 }, (_, b) =>
  (Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) === 1 ? 1 : 0)));

// What `player` bears on: [squares, those beside the enemy King, lone enemy
// pieces, the enemy King]. The result is reused.
const reached = new Uint8Array(64), counts = [0, 0, 0, 0], queue = [];
function reach(cells, player, enemyKing) {
  const near = NEXT_TO[enemyKing], enemy = other(player);
  queue.length = 0;
  for (let sq = 0; sq < 64; sq++) {
    const t = pieceOf(cells[sq], player);
    if (t && t !== K && !pieceOf(cells[sq], enemy)) queue.push(t, sq);
  }
  reached.fill(0);
  counts.fill(0);
  spread(cells, player, queue, (sq) => {
    if (reached[sq]) return false;
    reached[sq] = 1;
    counts[0]++;
    if (near[sq]) counts[1]++;
    if (pieceOf(cells[sq], enemy) && !pieceOf(cells[sq], player)) counts[2]++;
    if (sq === enemyKing) counts[3] = 1;
    return false;
  });
  return counts;
}

// The evaluation, given what the network makes of the position.
export function evaluate(s, kings, network) {
  const me = s.turn, you = other(me);
  let score = network + TERMS[0] + TERMS[8] * s.clock / 100;
  const mine = reach(s.cells, me, kings[you - 1]);
  score += TERMS[1] * mine[0] / 10 + TERMS[3] * mine[1] + TERMS[5] * mine[2] + TERMS[9] * mine[3];
  const yours = reach(s.cells, you, kings[me - 1]);
  score += TERMS[2] * yours[0] / 10 + TERMS[4] * yours[1] + TERMS[6] * yours[2] + TERMS[7] * yours[3];
  return clampScore(score);
}
