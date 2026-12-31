// Exact search of Ribbon's endings: depth-first, win or loss, with a
// transposition table. Pure: no DOM.

const BITS = 18, SLOTS = 1 << BITS;
const now = () => performance.now();

// The table, made at the first search (about 1.6 MB of typed arrays):
// each slot holds a position's second hash, and its result plus the search
// it is from.
let table = null;
let search = 0;
const hashes = new Map();   // board size -> random numbers per cell and content

function hashesFor(n) {
  let h = hashes.get(n);
  if (!h) {
    // xorshift32, so that every run hashes alike.
    let x = 0x2545f491;
    h = Int32Array.from({ length: n * 6 }, () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x; });
    hashes.set(n, h);
  }
  return h;
}

// Whether the player to move at `s` (pawn placed, game not over) wins with
// best play: { wins, move } (move: a winning cell, or -1), or null if not
// settled within the time and node budgets.
export function solve(s, { timeMs = Infinity, maxNodes = Infinity } = {}) {
  const { board } = s, { links, neighbours } = board;
  const cells = s.cells.slice(), h = hashesFor(board.size);
  const deadline = now() + timeMs;
  table ??= { check: new Int32Array(SLOTS), result: new Int32Array(SLOTS) };
  const { check, result } = table;
  search++;
  let nodes = 0, stopped = false;

  const isTrapped = (at) => {
    for (const to of links[at]) if (to >= 0 && !cells[to]) return false;
    return true;
  };
  const freedom = (at) => {
    let k = 0;
    for (const ray of board.rays[at]) for (const id of ray) { if (cells[id]) break; k++; }
    return k;
  };

  // The winning cell for `player` with the pawn on `at`, or -1. h1 and h2
  // hash the stones; whose turn it is follows from their number.
  function winning(at, player, h1, h2) {
    if (++nodes > maxNodes || (!(nodes & 1023) && now() > deadline)) { stopped = true; return -1; }
    cells[at] = player;
    const next = [];
    let win = -1;
    for (const ray of board.rays[at]) {
      for (const id of ray) {
        if (cells[id]) break;
        if (!isTrapped(id)) { next.push(id); continue; }
        let lead = 0;
        for (const n of neighbours[id]) if (cells[n]) lead += cells[n] === player ? 1 : -1;
        if (lead >= 0) win = id;   // the mover wins a tie
      }
    }
    if (win < 0 && next.length) {
      const g1 = h1 ^ h[at * 6 + player], g2 = h2 ^ h[at * 6 + 3 + (player % 3)];
      const order = next.map((id) => [freedom(id), id]).sort((a, b) => a[0] - b[0]);
      for (const [, id] of order) {
        const k1 = g1 ^ h[id * 6], k2 = g2 ^ h[id * 6 + 3];
        const slot = k1 & (SLOTS - 1);
        let loses;   // whether the opponent, to move from id, loses
        if (check[slot] === k2 && result[slot] >> 1 === search) {
          loses = !(result[slot] & 1);
        } else {
          loses = winning(id, 3 - player, g1, g2) < 0;
          if (stopped) break;
          check[slot] = k2;
          result[slot] = (search << 1) | (loses ? 0 : 1);
        }
        if (loses) { win = id; break; }
      }
    }
    cells[at] = 0;
    return win;
  }

  const move = winning(s.pawn, s.turn, 0, 0);
  return stopped ? null : { wins: move >= 0, move };
}
