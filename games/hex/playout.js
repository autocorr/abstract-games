// Fast playouts for Hex's AI. Pure: no DOM.
//
// A playout fills every empty cell, the players alternating, and then finds
// the winner with one search: on a full board exactly one player connects.
// Moves are random except for one reply: when a stone intrudes into a bridge
// (two of the mover's stones, or a stone and its own edge, sharing two empty
// neighbours), the bridge's owner takes the other cell, saving the link.
// Filling the whole board also tells the search's AMAF statistics who owned
// each cell at the end (see `amaf` in game.js).

import { DIRS6 } from "../../common/board/hex.js";

// Ring codes for a step off the board: past one of Black's edges (N, S),
// past one of White's (W, E), or past a corner where it is both.
const OFF_BLACK = -1, OFF_WHITE = -2, OFF_NONE = -3;

// The six neighbours of every cell, going round (see DIRS6), as cell ids or
// OFF_* codes: board.ring[6 * id + d].
export function ringOf(board) {
  const n = board.n;
  const ring = new Int16Array(6 * board.size);
  for (const c of board.cells) {
    DIRS6.forEach(([dq, dr], d) => {
      const q = c.coord.q + dq, r = c.coord.r + dr;
      const offR = r < 0 || r >= n, offQ = q < 0 || q >= n;
      ring[6 * c.id + d] = offR && offQ ? OFF_NONE : offR ? OFF_BLACK : offQ ? OFF_WHITE : board.at(q, r);
    });
  }
  return ring;
}

// Cells on Black's N edge, where the final search for a connection starts.
export const northOf = (board) => board.cells.filter((c) => c.coord.r === 0).map((c) => c.id);

// The cell that saves a bridge of `player`'s that a stone on `x` intruded
// into, or -1. With several, one at random.
function bridgeReply(ring, cells, x, player, rng) {
  const offOwn = -player;   // OFF_BLACK for 1, OFF_WHITE for 2
  const own = (v) => (v >= 0 ? cells[v] === player : v === offOwn);
  let reply = -1, found = 0;
  const base = 6 * x;
  for (let d = 0; d < 6; d++) {
    const y = ring[base + d];
    if (y < 0 || cells[y]) continue;
    const a = ring[base + ((d + 5) % 6)], b = ring[base + ((d + 1) % 6)];
    if ((a >= 0 || b >= 0) && own(a) && own(b) && rng() * ++found < 1) reply = y;
  }
  return reply;
}

// Play `s` out to a full board (mutating it) and return the winner.
export function playout(s, rng) {
  if (s.winner) return s.winner;
  const { board, cells } = s;
  const { ring, north } = board;
  const size = cells.length;
  const empty = new Int16Array(size), pos = new Int16Array(size);
  let m = 0;
  for (let id = 0; id < size; id++) if (!cells[id]) { pos[id] = m; empty[m++] = id; }
  const take = (id) => {
    const i = pos[id], last = empty[--m];
    empty[i] = last;
    pos[last] = i;
  };
  let turn = s.turn, last = s.last;
  while (m > 0) {
    let id = last >= 0 ? bridgeReply(ring, cells, last, turn, rng) : -1;
    if (id < 0) id = empty[Math.floor(rng() * m)];
    take(id);
    cells[id] = turn;
    last = id;
    turn = 3 - turn;
  }
  s.turn = turn;
  s.last = last;
  // Full board: Black wins exactly when a black chain joins N to S.
  const n = board.n;
  const seen = new Uint8Array(size);
  const stack = [];
  for (const id of north) if (cells[id] === 1) { seen[id] = 1; stack.push(id); }
  while (stack.length) {
    const id = stack.pop();
    if (board.cells[id].coord.r === n - 1) return (s.winner = 1);
    for (const nb of board.neighbours[id]) {
      if (!seen[nb] && cells[nb] === 1) { seen[nb] = 1; stack.push(nb); }
    }
  }
  return (s.winner = 2);
}
