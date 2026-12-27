// Small networks for evaluations: one hidden layer over inputs that are on or
// off (a stone on a cell, say), trained elsewhere. Pure: no DOM.
//
// Each input has a row of signed bytes, one per hidden unit, kept as base64
// text. The rows of the inputs that are on are summed over a bias; the
// positive sums, each times its weight in `out`, make the output. A game may
// keep its sums as pieces come and go, since only the changed inputs' rows
// need adding or subtracting.

// The rows of base64 text, one after another: row r of a layer of n units
// is at r * n.
export const decodeRows = (text) => Int8Array.from(atob(text), (ch) => ch.charCodeAt(0));

export function addRow(sums, rows, row) {
  const n = sums.length;
  for (let h = 0, at = row * n; h < n; h++) sums[h] += rows[at + h];
}

export function subtractRow(sums, rows, row) {
  const n = sums.length;
  for (let h = 0, at = row * n; h < n; h++) sums[h] -= rows[at + h];
}

export function output(sums, out) {
  let z = 0;
  for (let h = 0; h < sums.length; h++) if (sums[h] > 0) z += sums[h] * out[h];
  return z;
}
