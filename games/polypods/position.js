// Polypods: the rules on plain arrays, for the game and its AI. Pure: no DOM.
//
// cells[id] is 0 (empty), 1 or 2 (a player's piece) or REMAINS; core[id] is 1
// for a piece that is a core, 0 for a foot or no piece. board is a
// snubBoard (board.js).

export const REMAINS = 3;

// Whether the piece on `id` is a core: it has three or more friendly
// neighbors, or two that are not neighbors of each other.
export function isCore(board, cells, id) {
  const p = cells[id];
  let n = 0, a = -1, b = -1;
  for (const j of board.neighbours[id]) {
    if (cells[j] !== p) continue;
    if (++n === 3) return true;
    a = b;
    b = j;
  }
  return n === 2 && !board.adjacent[a * board.size + b];
}

export function allCores(board, cells) {
  const core = new Uint8Array(cells.length);
  for (let id = 0; id < cells.length; id++) {
    if ((cells[id] === 1 || cells[id] === 2) && isCore(board, cells, id)) core[id] = 1;
  }
  return core;
}

// Scratch for polypodAt, which marks the pieces it visits with a new stamp.
let marks = new Uint32Array(0), stamp = 0;
const group = [];

// The polypod of the piece on `id`, in `group` until the next call.
// -> its feet less its cores; it lives while that is not negative.
function polypodAt(board, cells, core, id) {
  if (marks.length < cells.length) marks = new Uint32Array(cells.length);
  if (++stamp > 0xfffffff0) { marks.fill(0); stamp = 1; }
  const p = cells[id];
  let spare = 0;
  group.length = 0;
  group.push(id);
  marks[id] = stamp;
  for (let k = 0; k < group.length; k++) {
    const a = group[k];
    spare += core[a] ? -1 : 1;
    for (const j of board.neighbours[a]) {
      if (cells[j] === p && marks[j] !== stamp) {
        marks[j] = stamp;
        group.push(j);
      }
    }
  }
  return spare;
}

// Whether player p may place on `id`: it is empty, no enemy core is next to
// it, and the polypod made has at least as many feet as cores.
export function canPlace(board, cells, core, id, p) {
  if (cells[id]) return false;
  const ns = board.neighbours[id];
  let friends = 0;
  for (const j of ns) {
    if (cells[j] === p) friends++;
    else if (core[j]) return false;
  }
  if (!friends) return true;
  // The new piece's friendly neighbors may turn to cores: put it down, look,
  // and take it back.
  let turned = 0;
  cells[id] = p;
  core[id] = isCore(board, cells, id) ? 1 : 0;
  ns.forEach((j, k) => {
    if (cells[j] === p && !core[j] && isCore(board, cells, j)) {
      core[j] = 1;
      turned |= 1 << k;
    }
  });
  const spare = polypodAt(board, cells, core, id);
  ns.forEach((j, k) => { if (turned & (1 << k)) core[j] = 0; });
  core[id] = 0;
  cells[id] = 0;
  return spare >= 0;
}

export function placements(board, cells, core, p) {
  const out = [];
  for (let id = 0; id < cells.length; id++) if (canPlace(board, cells, core, id, p)) out.push(id);
  return out;
}

// Place player p's piece on `id` (a legal placement), changing cells and core.
// -> { eaten, dead }: the feet lost to cores, which leave remains, and the
// other pieces of the polypods that then died.
export function place(board, cells, core, id, p) {
  const { neighbours } = board, q = 3 - p, eaten = [], dead = [];
  cells[id] = p;
  // Only pieces that have just turned to cores can have enemy feet beside
  // them, and only the new piece and its neighbors can have turned.
  const bite = (a) => {
    if (cells[a] !== p || core[a] || !isCore(board, cells, a)) return;
    core[a] = 1;
    for (const j of neighbours[a]) {
      if (cells[j] === q && !core[j]) {
        cells[j] = REMAINS;
        eaten.push(j);
      }
    }
  };
  bite(id);
  for (const j of neighbours[id]) bite(j);
  if (!eaten.length) return { eaten, dead };
  for (const e of eaten) {
    for (const j of neighbours[e]) if (core[j] && cells[j] === q && !isCore(board, cells, j)) core[j] = 0;
  }
  for (const e of eaten) {
    for (const j of neighbours[e]) {
      if (cells[j] !== q || polypodAt(board, cells, core, j) >= 0) continue;
      for (const a of group) {
        cells[a] = core[a] = 0;
        dead.push(a);
      }
    }
  }
  return { eaten, dead };
}

// Each player's cores, [player 1's, player 2's].
export function scores(cells, core) {
  const out = [0, 0];
  for (let id = 0; id < cells.length; id++) if (core[id]) out[cells[id] - 1]++;
  return out;
}

// The tiebreak: the empty points next to pieces of one player only, not
// counting remains. -> their owners by point (0: neither).
export function ownEmpties(board, cells) {
  const out = new Uint8Array(cells.length);
  for (let id = 0; id < cells.length; id++) {
    if (cells[id]) continue;
    let seen = 0;
    for (const j of board.neighbours[id]) if (cells[j] === 1 || cells[j] === 2) seen |= cells[j];
    if (seen !== 3) out[id] = seen;
  }
  return out;
}
export function tiebreak(board, cells) {
  const out = [0, 0];
  for (const p of ownEmpties(board, cells)) if (p) out[p - 1]++;
  return out;
}
