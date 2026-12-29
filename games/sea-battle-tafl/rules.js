// The board and the captures of Sea Battle Tafl, for the game and its AI.
// Pure: no DOM. Squares are numbered row by row from a1, as the board's cells.

export const N = 9;
export const BLACK = 1, WHITE = 2;
export const SHIP = 4;                 // bit set on the treasure ship's cell value
export const TREASURE = WHITE | SHIP;  // the treasure ship's cell value
export const QUIET_LIMIT = 200;        // plies without a capture that draw the game

export const at = (col, row) => row * N + col;
export const ownerOf = (v) => v & 3;

// LINES[id][d]: the squares from `id` to the edge, nearest first. Directions
// come in opposite pairs, d and d ^ 1.
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];
export const LINES = Array.from({ length: N * N }, (_, id) => DIRS.map(([dc, dr]) => {
  const line = [];
  for (let c = id % N + dc, r = Math.floor(id / N) + dr; c >= 0 && c < N && r >= 0 && r < N; c += dc, r += dr) line.push(at(c, r));
  return line;
}));
export const NEAR = LINES.map((lines) => lines.filter((l) => l.length).map((l) => l[0]));
export const onEdge = (id) => NEAR[id].length < 4;

// The square of the piece captured in direction d by the one that has just
// moved to `to`, or -1. The treasure ship neither captures nor helps.
export function sandwiched(cells, to, d) {
  const line = LINES[to][d], me = cells[to];
  return line.length > 1 && cells[line[0]] === 3 - me && cells[line[1]] === me ? line[0] : -1;
}

// Whether attackers stand on all four sides of the treasure ship.
export function surrounded(cells, ship) {
  const near = NEAR[ship];
  if (near.length < 4) return false;
  for (let i = 0; i < 4; i++) if (cells[near[i]] !== BLACK) return false;
  return true;
}

// Whether every white piece is enclosed by black ones: no white piece can
// reach the edge through empty or white squares.
const seen = new Uint8Array(N * N), stack = new Uint8Array(N * N);
export function enclosed(cells) {
  let size = 0;
  seen.fill(0);
  for (let id = 0; id < N * N; id++) if (ownerOf(cells[id]) === WHITE) { seen[id] = 1; stack[size++] = id; }
  while (size) {
    const near = NEAR[stack[--size]];
    if (near.length < 4) return false;
    for (let i = 0; i < 4; i++) {
      const n = near[i];
      if (!seen[n] && cells[n] !== BLACK) { seen[n] = 1; stack[size++] = n; }
    }
  }
  return true;
}
