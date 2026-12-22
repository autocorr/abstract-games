// The six cells round each cell of a hex board, and what is read off them:
// loops of stones, and bridges to save in playouts (Havannah, Starweb,
// Stibro). Pure: no DOM.
//
// cells[id] holds the player (1 or 2) with a stone on the cell, 0 if none.

// Adds to a hex board (with board.dirs going round):
//   ring[6 * id + d]  the neighbour in direction d, or -1
//   rim[id]           1 for a cell on the board's edge
//   seen, stamp, stack  scratch for floods
export function attachRing(board) {
  board.ring = new Int16Array(6 * board.size);
  board.rim = new Uint8Array(board.size);
  for (let id = 0; id < board.size; id++) {
    for (let d = 0; d < 6; d++) {
      const n = board.step(id, d);
      board.ring[6 * id + d] = n;
      if (n < 0) board.rim[id] = 1;
    }
  }
  board.seen = new Int32Array(board.size);
  board.stamp = 0;
  board.stack = new Int16Array(board.size);
  return board;
}

// Does a flood over cells not p's, from `start`, stay off the rim?
function enclosed(board, cells, start, p) {
  const { seen, stack, rim, neighbours } = board;
  const stamp = ++board.stamp;
  let top = 0;
  seen[start] = stamp;
  stack[top++] = start;
  while (top) {
    const c = stack[--top];
    if (rim[c]) return false;
    for (const n of neighbours[c]) {
      if (cells[n] !== p && seen[n] !== stamp) { seen[n] = stamp; stack[top++] = n; }
    }
  }
  return true;
}

// Does p's stone on x (already placed, with no loop before it) close a loop
// round a cell that is not p's? It can only where p's stones round x come in
// two or more separate runs (counting off the board as not p's); then a flood
// from a run of x's other neighbours fails to reach the rim. A loop round
// p's own stones alone does not count.
export function closesLoop(board, cells, x, p) {
  const { ring } = board;
  const mine = (d) => { const n = ring[6 * x + d]; return n >= 0 && cells[n] === p; };
  let runs = 0;
  for (let d = 0; d < 6; d++) if (mine(d) && !mine((d + 5) % 6)) runs++;
  if (runs < 2) return false;
  for (let d = 0; d < 6; d++) {
    if (mine(d) || !mine((d + 5) % 6)) continue;   // the start of a run of others
    // A run that steps off the board reaches the rim at once.
    let offBoard = false, start = -1;
    for (let e = d; !mine(e % 6); e++) {
      const n = ring[6 * x + (e % 6)];
      if (n < 0) offBoard = true;
      else if (start < 0) start = n;
    }
    if (!offBoard && start >= 0 && enclosed(board, cells, start, p)) return true;
  }
  return false;
}

// The cells not p's that the loop closed by p's stone on x encloses, or [].
export function loopRegion(board, cells, x, p) {
  for (const start of board.neighbours[x]) {
    if (cells[start] === p || !enclosed(board, cells, start, p)) continue;
    const region = [start], seen = new Set(region);
    for (const c of region) {
      for (const n of board.neighbours[c]) if (cells[n] !== p && !seen.has(n)) { seen.add(n); region.push(n); }
    }
    return region;
  }
  return [];
}

// After `mover` plays x, a cell that saves a bridge of the opponent's it
// broke into: two opponent stones round x with x and one vacant cell
// between them. With several, one at random; -1 for none.
export function bridgeReply(ring, cells, x, mover, rng) {
  const owner = 3 - mover;
  let reply = -1, found = 0;
  for (let d = 0; d < 6; d++) {
    const a = ring[6 * x + d], mid = ring[6 * x + ((d + 1) % 6)], b = ring[6 * x + ((d + 2) % 6)];
    if (a < 0 || mid < 0 || b < 0 || cells[mid] || cells[a] !== owner || cells[b] !== owner) continue;
    if (rng() * ++found < 1) reply = mid;
  }
  return reply;
}
