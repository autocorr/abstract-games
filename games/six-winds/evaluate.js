// Six Winds' evaluation for the AI: how well the side to move stands, judged
// from the position alone, in thousandths of a logit. Pure: no DOM.
//
// Each side is scored by its pieces, how central they are and the shortest
// tree joining them: a link of the tree counts by its length, unless it joins
// neighbors. A piece more is a piece more to bring in, so it counts against
// its owner. A small network looks at every cell and the arrows left besides.
// Each board side has weights of its own, terms and network trained together
// (networks.js).

import { decodeRows, addRow, subtractRow } from "../../common/ai/network.js";
import { NETWORKS } from "./networks.js";

const MOST_PIECES = 32;
const LONG = 6;           // links this long or longer count alike
const LIMIT = 300000;     // scores stay below those the search gives won games

// Per board: distances in steps and from the center (`ring`); each side's
// score for a piece, for a piece's distance from the center, for a link of
// each length and for its pieces' average distance; and the network.
const cache = new WeakMap();
function weightsOf(board) {
  let w = cache.get(board);
  if (w) return w;
  const n = board.size, dist = new Uint8Array(n * n), ring = new Uint8Array(n);
  const steps = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  board.cells.forEach(({ coord: a }, i) => {
    ring[i] = steps(a.q, a.r);
    board.cells.forEach(({ coord: b }, j) => { dist[i * n + j] = steps(a.q - b.q, a.r - b.r); });
  });
  const network = NETWORKS[board.side];
  const [piece, ...terms] = network.terms.map((x) => 1000 * x);
  const link = Float64Array.from({ length: 2 * board.side }, (_, d) => (d < 2 ? 0 : terms[Math.min(d, LONG) - 2]));
  w = { dist, ring, piece, link, away: terms[LONG - 1], spread: terms[LONG], network, ...rowsOf(network, n) };
  cache.set(board, w);
  return w;
}

// The network's rows, and for each set of arrows left (as bits) the sum of
// their rows: first as the side to move sees them, then as the other does.
function rowsOf(network, n) {
  const rows = decodeRows(network.inputs), hidden = network.bias.length;
  const arrowSums = new Int16Array(2 * 64 * hidden);
  for (let view = 0; view < 2; view++) for (let left = 0; left < 64; left++) {
    const sums = arrowSums.subarray((64 * view + left) * hidden, (64 * view + left + 1) * hidden);
    for (let d = 0; d < 6; d++) if (left >> d & 1) addRow(sums, rows, 2 * n + 6 * view + d);
  }
  return { rows, arrowSums };
}

const bitCount = (x) => { let n = 0; for (; x; x &= x - 1) n++; return n; };

// The evaluation of a position the search changes piece by piece. Sides are 0
// and 1; `list[p]` holds the cells of side p's `count[p]` pieces.
export function evaluator(board, list, count) {
  const { dist, ring, piece, link, away, spread, network, rows, arrowSums } = weightsOf(board), n = board.size;
  const near = new Uint8Array(MOST_PIECES);

  function sideScore(p) {
    const k = count[p], ids = list[p];
    let v = piece * k, rings = 0, cur = 0;
    for (let i = 0; i < k; i++) { near[i] = 255; rings += ring[ids[i]]; }
    near[0] = 0;   // 0: in the tree
    for (let e = 1; e < k; e++) {
      let next = -1;
      const row = ids[cur] * n;
      for (let i = 0; i < k; i++) {
        if (!near[i]) continue;
        const d = dist[row + ids[i]];
        if (d < near[i]) near[i] = d;
        if (next < 0 || near[i] < near[next]) next = i;
      }
      v += link[near[next]];
      near[next] = 0;
      cur = next;
    }
    return v + rings * (away + spread / k);
  }

  // The network's sums as each side sees the board: its own pieces, then the enemy's.
  const sums = [Float64Array.from(network.bias), Float64Array.from(network.bias)];
  // The output for one side's view, with the arrows' rows added on the way.
  const seen = (side, view, left, out) => {
    const own = sums[side], hidden = own.length;
    let z = 0;
    for (let h = 0, at = (64 * view + left) * hidden; h < hidden; h++) {
      const x = own[h] + arrowSums[at + h];
      if (x > 0) z += x * out[h];
    }
    return z;
  };
  return {
    add(p, id) { addRow(sums[p], rows, id); addRow(sums[p ^ 1], rows, n + id); },
    remove(p, id) { subtractRow(sums[p], rows, id); subtractRow(sums[p ^ 1], rows, n + id); },
    // For `side`, to move with the arrows of `left`, as bits.
    score(side, left) {
      const net = network.byArrows[bitCount(left)] + seen(side, 0, left, network.outMover) + seen(side ^ 1, 1, left, network.outOther);
      const v = Math.round(sideScore(side) - sideScore(side ^ 1) + 1000 * net);
      return Math.max(-LIMIT, Math.min(LIMIT, v));
    },
  };
}
