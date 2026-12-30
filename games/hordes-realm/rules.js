// Hordes' Realm: the rules that the game and its AI share, on flat tables of
// the board. Pure: no DOM.
//
// Cells are the hexagons' ids; `cells` holds 0, BLACK or WHITE for each.
//
// An advance goes in one of the six directions, by a distance N. In that
// direction the board is a set of lanes. A "front" is the piece at the head of
// an unbroken run of a player's pieces in a lane, with a cell ahead that is not
// the player's own. The last N pieces up to a front are its column.

export const BLACK = 1, WHITE = 2;

// Add the tables to a board whose first `count` cells are the hexagons:
//   nbr[id * 6 + d]   the cell one step in direction d, or -1
//   lane[d][id]       the lane of a cell, lanes numbered across the direction
//   along[d][id]      how far along its lane it is, in half steps: one step is
//                     2, and neighbors in adjacent lanes differ by 1
//   heads[d][lane]    the lane's last cell in direction d
export function attachTables(board, count) {
  board.count = count;
  board.nbr = new Int16Array(count * 6);
  for (let id = 0; id < count; id++) for (let d = 0; d < 6; d++) board.nbr[id * 6 + d] = board.step(id, d);
  const m = board.side - 1;
  board.lane = [];
  board.along = [];
  board.heads = [];
  board.dirs.forEach(([dq, dr], d) => {
    const lane = new Int8Array(count), along = new Int8Array(count), heads = new Int16Array(2 * m + 1);
    for (let id = 0; id < count; id++) {
      const { q, r } = board.cells[id].coord;
      lane[id] = q * dr - r * dq + m;
      along[id] = 2 * (q * dq + r * dr) + q * dr + r * dq;
      if (board.nbr[id * 6 + d] < 0) heads[lane[id]] = id;
    }
    board.lane.push(lane);
    board.along.push(along);
    board.heads.push(heads);
  });
  return board;
}

// The empty cells that p's reinforcement toward direction d fills: next to a
// piece of p's on its side toward d, and next to no enemy.
export function reinforcements(board, cells, p, d) {
  const { nbr, count } = board, q = 3 - p, out = [];
  for (let id = 0; id < count; id++) {
    if (cells[id] !== p) continue;
    const to = nbr[id * 6 + d];
    if (to < 0 || cells[to]) continue;
    let clear = true;
    for (let j = to * 6, e = j + 6; j < e; j++) if (nbr[j] >= 0 && cells[nbr[j]] === q) { clear = false; break; }
    if (clear) out.push(to);
  }
  return out;
}

// p's fronts in direction d, lane by lane: [[{ id, lane, at, max }], ...]. A
// column of N pieces can go from a front for N up to `max`: no more than the
// run's length, nor than the room ahead. That is the cells up to the next piece
// of p's or the edge, and one more for each enemy there, which costs a piece.
export function fronts(board, cells, p, d) {
  const { nbr } = board, back = (d + 3) % 6, heads = board.heads[d], along = board.along[d];
  const lanes = [];
  for (let lane = 0; lane < heads.length; lane++) {
    const out = [];
    let room = 0, run = null, length = 0;
    for (let id = heads[lane]; id >= 0; id = nbr[id * 6 + back]) {
      if (cells[id] === p) {
        if (room) {
          run = { id, lane, at: along[id], max: 0 };
          run.room = room;
          out.push(run);
          length = 0;
          room = 0;
        }
        if (run && ++length <= run.room) run.max = length;
      } else {
        run = null;
        room += cells[id] ? 2 : 1;
      }
    }
    lanes.push(out);
  }
  return lanes;
}

// Whether the columns of n pieces up to these two fronts, in adjacent lanes, touch.
export const touching = (a, b, n) => Math.abs(a.at - b.at) < 2 * n;

// The fronts whose columns of n can join a moving one in the lane beside it.
export function joining(lanes, front, side, n) {
  const next = lanes[front.lane + side];
  return next ? next.filter((f) => f.max >= n && touching(f, front, n)) : [];
}

// The rearmost piece of the column of n up to the cell `id`.
export function rearOf(board, id, d, n) {
  const back = (d + 3) % 6;
  for (let i = 1; i < n; i++) id = board.nbr[id * 6 + back];
  return id;
}

// Move p's column of n pieces up to the cell `id` forward n steps. Going
// forward, each empty cell takes a piece, and each enemy is removed along with
// a piece, which leaves its cell for the next one. `note`, if given, collects
// the cells { vacated, placed, captured }.
export function advanceColumn(board, cells, p, d, id, n, note = null) {
  const { nbr } = board, back = (d + 3) % 6;
  let to = nbr[id * 6 + d], from = id, captured = 0;
  for (let i = 0; i < n; i++) {
    cells[from] = 0;
    if (note) note.vacated.push(from);
    from = nbr[from * 6 + back];
  }
  for (let left = n; left > 0; left--) {
    if (cells[to]) {
      cells[to] = 0;
      captured++;
      if (note) note.captured.push(to);
    } else {
      cells[to] = p;
      if (note) note.placed.push(to);
      to = nbr[to * 6 + d];
    }
  }
  return captured;
}

export function countOf(board, cells, p) {
  let n = 0;
  for (let id = 0; id < board.count; id++) if (cells[id] === p) n++;
  return n;
}

// A position as a string: the pieces, the player to move and the markers' directions.
export const keyOf = (cells, turn, markers) => String.fromCharCode(turn, markers[BLACK] + 1, markers[WHITE] + 1, ...cells);
