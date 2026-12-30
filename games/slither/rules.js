// Slither's rules on flat tables, shared by game.js and its AI. Pure: no DOM.
//
// Your stones may not be diagonal neighbors unless a stone of yours is next
// to both. That is a condition on 2 x 2 blocks of points: a block is broken
// for a player who has exactly the two stones of one of its diagonals. So
// after a turn no block may be broken for the player who moved. (The other
// player's stones do not matter: they do not change, and only a player's own
// stones break or mend their blocks.)

export const BLACK = 1, WHITE = 2;

// Tables on a square points board:
//   nbr[id * 4 + k]:       orthogonal neighbors, -1 for none
//   king[id]:              the up to eight neighbors a stone can move to
//   blockCells[b * 4 + k]: a block's points: two on one diagonal (k = 0, 1),
//                          then two on the other (k = 2, 3)
//   blocksOf[id]:          the up to four blocks a point is in
export function attachTables(board) {
  const { size, cols } = board;
  board.nbr = new Int16Array(size * 4).fill(-1);
  board.neighbours.forEach((ns, id) => ns.forEach((m, k) => { board.nbr[id * 4 + k] = m; }));
  board.king = board.cells.map((c) => board.dirs.map((_, d) => board.step(c.id, d)).filter((m) => m >= 0));
  const blocks = [];
  board.blocksOf = board.cells.map(() => []);
  for (const { id, coord } of board.cells) {
    if (coord.col === cols - 1 || coord.row === cols - 1) continue;
    const block = [id, id + cols + 1, id + 1, id + cols];
    for (const c of block) board.blocksOf[c].push(blocks.length);
    blocks.push(block);
  }
  board.blockCells = Int16Array.from(blocks.flat());
  board.mirror = Int16Array.from(board.cells, ({ coord: { col, row } }) => board.at(row, col));
  return board;
}

export function broken(board, cells, p, b) {
  const t = board.blockCells, i = b * 4;
  const x = cells[t[i]] === p, y = cells[t[i + 1]] === p;
  const z = cells[t[i + 2]] === p, w = cells[t[i + 3]] === p;
  return x ? y && !z && !w : !y && z && w;
}

// The blocks broken for p, among those holding any of `ids`.
export function brokenAt(board, cells, p, ids) {
  const out = [];
  for (const id of ids) {
    for (const b of board.blocksOf[id]) if (!out.includes(b) && broken(board, cells, p, b)) out.push(b);
  }
  return out;
}

// May p end a turn by placing on the empty point `id`, when `mend` are the
// blocks broken for p now? The stone has to mend them all and break none.
export function placeable(board, cells, p, id, mend) {
  const { blocksOf } = board;
  for (const b of mend) if (!blocksOf[id].includes(b)) return false;
  cells[id] = p;
  let ok = true;
  for (const b of blocksOf[id]) if (broken(board, cells, p, b)) { ok = false; break; }
  cells[id] = 0;
  return ok;
}

// The points where p can place to end a turn; `first`: only the first found.
export function placements(board, cells, p, mend, first = false) {
  const out = [];
  if (mend.length) {
    for (let i = mend[0] * 4, e = i + 4; i < e; i++) {
      const id = board.blockCells[i];
      if (!cells[id] && placeable(board, cells, p, id, mend)) { out.push(id); if (first) break; }
    }
    return out;
  }
  for (let id = 0; id < cells.length; id++) {
    if (!cells[id] && placeable(board, cells, p, id, mend)) { out.push(id); if (first) break; }
  }
  return out;
}

// Advanced Slither: which of p's stones may move, those in a contiguous
// group (orthogonally, of stones of either color) that has both colors. Such
// a stone's own-color group touches an opposing stone.
export function mobile(board, cells, p) {
  const { nbr } = board;
  const out = new Uint8Array(cells.length), stack = [];
  const visit = (id) => { if (!out[id]) { out[id] = 1; stack.push(id); } };
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== p) continue;
    for (let j = id * 4, e = j + 4; j < e; j++) if (nbr[j] >= 0 && cells[nbr[j]] === 3 - p) { visit(id); break; }
  }
  while (stack.length) {
    const id = stack.pop();
    for (let j = id * 4, e = j + 4; j < e; j++) if (nbr[j] >= 0 && cells[nbr[j]] === p) visit(nbr[j]);
  }
  return out;
}

// p's stone moves [from, to] that some placement can follow. `each(from, to,
// mend)` is called with the stone moved in `cells`.
export function eachStoneMove(board, cells, p, advanced, each) {
  const may = advanced ? mobile(board, cells, p) : null;
  for (let from = 0; from < cells.length; from++) {
    if (cells[from] !== p || (may && !may[from])) continue;
    for (const to of board.king[from]) {
      if (cells[to]) continue;
      cells[from] = 0;
      cells[to] = p;
      each(from, to, brokenAt(board, cells, p, [from, to]));
      cells[from] = p;
      cells[to] = 0;
    }
  }
}

export function stoneMoves(board, cells, p, advanced) {
  const out = [];
  eachStoneMove(board, cells, p, advanced, (from, to, mend) => {
    if (placements(board, cells, p, mend, true).length) out.push([from, to]);
  });
  return out;
}
