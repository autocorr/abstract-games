// Sea Battle Tafl's evaluation for the AI: how well the side to move stands,
// judged from the position alone, in thousandths of a logit. Pure: no DOM.
//
// The two sides have different aims, so there are weights for each of them to
// move, terms and network trained together (networks.js). The network sees the
// pieces by square, and by their place from the treasure ship. The terms are
//   1, the attackers, the defenders,
//   the squares the ship can move to,
//   those with an open lane to the edge, and those with two or more (which
//     Black cannot both block); none if the ship has a lane already,
//   the defenders that Black could capture next, and the attackers that White
//     could.

import { decodeRows, addRow, subtractRow, output } from "../../common/ai/network.js";
import { clampScore } from "../../common/ai/board-search.js";
import { N, BLACK, WHITE, TREASURE, LINES } from "./rules.js";
import { NETWORKS } from "./networks.js";

const SIZE = N * N, SPAN = 2 * N - 1;

// The rows of the inputs: a piece by its square, and by its place from the ship.
const squareRow = (v, id) => (v === TREASURE ? 2 : v - 1) * SIZE + id;
const PLACES = Int16Array.from({ length: SIZE * SIZE }, (_, i) => {
  const ship = Math.floor(i / SIZE), id = i % SIZE;
  return 3 * SIZE + (Math.floor(id / N) - Math.floor(ship / N) + N - 1) * SPAN + id % N - ship % N + N - 1;
});
const placeRow = (v, id, ship) => (v - 1) * SPAN * SPAN + PLACES[ship * SIZE + id];

const networks = NETWORKS.map((n) => ({ ...n, terms: n.terms.map((x) => 1000 * x), rows: decodeRows(n.inputs) }));

// Whether nothing stands on `line`.
function empty(cells, line) {
  for (let i = 0; i < line.length; i++) if (cells[line[i]]) return false;
  return true;
}

// The open lanes from `id` to the edge.
function lanes(cells, id) {
  let n = 0;
  for (let d = 0; d < 4; d++) if (empty(cells, LINES[id][d])) n++;
  return n;
}

// Whether a piece of player p could move to the empty square `id`.
function reaches(cells, id, p) {
  for (let d = 0; d < 4; d++) {
    const line = LINES[id][d];
    for (let i = 0; i < line.length; i++) {
      const v = cells[line[i]];
      if (v === p) return true;
      if (v) break;
    }
  }
  return false;
}

// Whether the piece on `id` could be captured by the next move of player p.
function hanging(cells, id, p) {
  for (let d = 0; d < 4; d++) {
    const line = LINES[id][d], behind = LINES[id][d ^ 1];
    if (line.length && behind.length && cells[behind[0]] === p && !cells[line[0]] && reaches(cells, line[0], p)) return true;
  }
  return false;
}

// The evaluation of a position the search changes piece by piece: `cells` is
// the search's own. add() and remove() are for attackers and defenders.
export function evaluator(cells) {
  let ship = cells.indexOf(TREASURE);
  const sums = networks.map((n) => Float64Array.from(n.bias));
  const each = (change, row) => { for (let q = 0; q < 2; q++) change(sums[q], networks[q].rows, row); };
  const places = (change) => {
    for (let id = 0; id < SIZE; id++) if (cells[id] && cells[id] !== TREASURE) each(change, placeRow(cells[id], id, ship));
  };
  cells.forEach((v, id) => { if (v) each(addRow, squareRow(v, id)); });
  places(addRow);

  return {
    add(v, id) { each(addRow, squareRow(v, id)); each(addRow, placeRow(v, id, ship)); },
    remove(v, id) { each(subtractRow, squareRow(v, id)); each(subtractRow, placeRow(v, id, ship)); },
    moveShip(to) {
      places(subtractRow);
      each(subtractRow, squareRow(TREASURE, ship));
      ship = to;
      each(addRow, squareRow(TREASURE, ship));
      places(addRow);
    },
    // For `side` to move: 0 Black, 1 White.
    score(side) {
      const { terms, out } = networks[side];
      let attackers = 0, defenders = 0, targets = 0, exposed = 0;
      for (let id = 0; id < SIZE; id++) {
        const v = cells[id];
        if (v === BLACK) { attackers++; if (hanging(cells, id, WHITE)) exposed++; }
        else if (v === WHITE) { defenders++; if (hanging(cells, id, BLACK)) targets++; }
      }
      const free = lanes(cells, ship) > 0;
      let moves = 0, open = 0, forks = 0;
      for (let d = 0; d < 4; d++) {
        const line = LINES[ship][d];
        for (let i = 0; i < line.length && !cells[line[i]]; i++) {
          moves++;
          if (free) continue;
          const n = lanes(cells, line[i]);
          if (n) open++;
          if (n > 1) forks++;
        }
      }
      return clampScore(terms[0] + terms[1] * attackers + terms[2] * defenders + terms[3] * moves + terms[4] * open + terms[5] * forks
        + terms[6] * targets + terms[7] * exposed + 1000 * output(sums[side], out));
    },
  };
}
