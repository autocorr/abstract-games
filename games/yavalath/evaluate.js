// Yavalath's evaluation for the AI: how well the side to move stands, in
// thousandths of a logit, as a sum of weights looked up in tables (weights.js,
// fitted to self-play). Pure: no DOM.
//
// A weight for each thing seen, with the mover's stones told from the other's:
//   lines     what stands on each whole line of the board, the same for all
//             lines of a length and read from either end
//   around    what stands on each cell with six neighbors and on those, by
//             the ring it lies on, the same when turned or reflected
//   mobility  how many more cells the other side may not play on, by how many
//             cells are left
//
// A row of cells is a number in base 3, the first cell's digit the lowest: 0
// for an empty cell, else 1 or 2. Lines of each length have a range of their
// own, so a line's number tells its length too.

import { decodeRows } from "../../common/ai/network.js";
import { WEIGHTS } from "./weights.js";

export const SHORTEST = 5, LONGEST = 9;   // the lengths of the lines, in cells
export const POW3 = [1, 3, 9, 27, 81, 243, 729, 2187, 6561, 19683];

// Where the numbers of each length start, and how many there are.
export const OFFSET = [];
export let STATES = 0;
for (let len = SHORTEST; len <= LONGEST; len++) { OFFSET[len] = STATES; STATES += POW3[len]; }

export const AROUND = POW3[7], RINGS = 4;   // the cells with six neighbors lie on rings 0 to 3
const STEP = 16;                     // the unit of the packed weights
const LEADS = 20;                    // mobility: the leads told apart

// The number made by reading the `len` digits of n in the order of `places`,
// with the players exchanged if `swap`.
function reread(n, places, swap = false) {
  let out = 0;
  places.forEach((from, to) => {
    const digit = Math.floor(n / POW3[from]) % 3;
    out += POW3[to] * (swap && digit ? 3 - digit : digit);
  });
  return out;
}
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

// Fills own[] and other[] from `start` on for the rows of `len` cells. Rows
// that read the same in one of the `views` share a weight, which is packed
// once, for the lowest of their numbers. other[] has the players exchanged.
function unpack(own, other, start, len, views, next) {
  const plain = upTo(len);
  for (let n = 0; n < POW3[len]; n++) {
    const first = Math.min(...views.map((places) => reread(n, places)));
    own[start + n] = first === n ? STEP * next() : own[start + first];
  }
  for (let n = 0; n < POW3[len]; n++) other[start + n] = own[start + reread(n, plain, true)];
}

const TURNS = upTo(6).flatMap((r) => [1, -1].map((way) => [0, ...upTo(6).map((k) => 1 + (r + way * k + 6) % 6)]));

// The tables: own and ownAround as player 1 sees the numbers, other and
// otherAround as player 2 does.
let tables = null;
export function siteWeights() {
  if (tables) return tables;
  const reader = (text) => { const bytes = decodeRows(text); let i = 0; return () => bytes[i++]; };
  const own = new Int32Array(STATES), other = new Int32Array(STATES);
  const ownAround = new Int32Array(RINGS * AROUND), otherAround = new Int32Array(RINGS * AROUND);
  const line = reader(WEIGHTS.lines), around = reader(WEIGHTS.around);
  for (let len = SHORTEST; len <= LONGEST; len++) unpack(own, other, OFFSET[len], len, [upTo(len), upTo(len).reverse()], line);
  for (let ring = 0; ring < RINGS; ring++) unpack(ownAround, otherAround, ring * AROUND, 7, TURNS, around);
  tables = { own, other, ownAround, otherAround, mobility: Int32Array.from(WEIGHTS.mobility) };
  return tables;
}

// Where `mobility` has the weight for `left` empty cells and a `lead` in them.
export const mobilityAt = (left, lead) => LEADS * (left >> 3) + Math.max(0, Math.min(LEADS - 1, lead + LEADS / 2));
