// Match Three: the rules. An 8x8 board of pieces of 5, 6 or 7 kinds. A move
// swaps two neighboring pieces and must line up three or more of a kind in
// a row or column (or swap an orb). Matched pieces are cleared, the pieces
// above fall into the gaps, new pieces fall in from the top, and any new
// lines clear in turn (a cascade, which scores more at each level).
//
// Longer matches leave a special piece of their kind where they were made:
// four in a line a line piece ("row" or "col"), which clears its whole row
// or column when it is cleared; lines crossing in an L, T or + a bomb, which
// clears the 3x3 around it; five or more in a line an orb, which has no
// kind and, swapped with a piece, clears every piece of that piece's kind.
//
// The state is plain data (it can be cloned for Undo) and carries its own
// random number generator, so a game is reproducible from its seed.
// Pieces have ids, so the page can animate each one from where it was.

export const SIZE = 8;
export const CELLS = SIZE * SIZE;
export const KIND_COUNTS = [5, 6, 7];
export const DEFAULT_KINDS = 7;
export const POINTS = 10;   // per piece cleared, times the cascade level

export const MODES = {
  classic: { name: "Classic" },
  timed: { name: "Timed", seconds: 90 },
  moves: { name: "Moves", moves: 30 },
};
export const DEFAULT_MODE = "classic";

export const rowOf = (i) => Math.floor(i / SIZE);
export const colOf = (i) => i % SIZE;
const at = (r, c) => r * SIZE + c;

export const adjacent = (a, b) =>
  (rowOf(a) === rowOf(b) && Math.abs(colOf(a) - colOf(b)) === 1) ||
  (colOf(a) === colOf(b) && Math.abs(rowOf(a) - rowOf(b)) === 1);

// The kind a piece matches as: none (-1) for an orb or an empty cell.
const kindOf = (p) => (p && p.special !== "orb" ? p.kind : -1);

// ---- random numbers (mulberry32, as in common/rng.js, kept in the state) ----

function rand(s) {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const newPiece = (s, kind, special = null) => ({ id: s.nextId++, kind, special });
const randomPiece = (s) => newPiece(s, Math.floor(rand(s) * s.kinds));

// ---- a new game ----

export function newGame({ kinds = DEFAULT_KINDS, mode = DEFAULT_MODE, seed = (Math.random() * 2 ** 32) >>> 0 } = {}) {
  const s = {
    kinds,
    mode,
    seed: seed >>> 0,
    nextId: 1,
    board: [],
    score: 0,
    moves: 0,
    movesLeft: mode === "moves" ? MODES.moves.moves : null,
    over: false,
  };
  freshBoard(s);
  return s;
}

// A random board with no lines of three and at least one move.
function freshBoard(s) {
  do {
    s.board = [];
    for (let i = 0; i < CELLS; i++) {
      const r = rowOf(i);
      const c = colOf(i);
      const banned = new Set();
      if (c >= 2 && kindOf(s.board[i - 1]) === kindOf(s.board[i - 2])) banned.add(kindOf(s.board[i - 1]));
      if (r >= 2 && kindOf(s.board[i - SIZE]) === kindOf(s.board[i - 2 * SIZE])) banned.add(kindOf(s.board[i - SIZE]));
      let p;
      do p = randomPiece(s); while (banned.has(p.kind));
      s.board.push(p);
    }
  } while (!hasMove(s));
}

// ---- lines ----

// Every maximal line of three or more pieces of a kind:
// [{ cells, dir: "h" | "v", kind }], rows first.
export function findRuns(board) {
  const runs = [];
  for (const dir of ["h", "v"]) {
    for (let line = 0; line < SIZE; line++) {
      let start = 0;
      for (let k = 1; k <= SIZE; k++) {
        const cell = (j) => (dir === "h" ? at(line, j) : at(j, line));
        const kind = kindOf(board[cell(start)]);
        if (k < SIZE && kind >= 0 && kindOf(board[cell(k)]) === kind) continue;
        if (kind >= 0 && k - start >= 3) {
          runs.push({ cells: Array.from({ length: k - start }, (_, j) => cell(start + j)), dir, kind });
        }
        start = k;
      }
    }
  }
  return runs;
}

// Lines that share a cell make one match (an L, T or +).
function groupRuns(runs) {
  const groups = [];
  for (const run of runs) {
    const touching = groups.filter((g) => run.cells.some((c) => g.cells.has(c)));
    const merged = { cells: new Set(run.cells), runs: [run] };
    for (const g of touching) {
      for (const c of g.cells) merged.cells.add(c);
      merged.runs.push(...g.runs);
      groups.splice(groups.indexOf(g), 1);
    }
    groups.push(merged);
  }
  return groups;
}

// How long the line of `kind` through cell i runs along (dr, dc), both ways.
function lineThrough(board, i, kind, dr, dc) {
  let n = 1;
  for (const sgn of [1, -1]) {
    let r = rowOf(i) + sgn * dr;
    let c = colOf(i) + sgn * dc;
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && kindOf(board[at(r, c)]) === kind) {
      n++;
      r += sgn * dr;
      c += sgn * dc;
    }
  }
  return n;
}

const makesLine = (board, i) => {
  const kind = kindOf(board[i]);
  return kind >= 0 && (lineThrough(board, i, kind, 0, 1) >= 3 || lineThrough(board, i, kind, 1, 0) >= 3);
};

// Whether swapping a and b is a move: they are neighbors, and the swap
// lines up three of a kind or moves an orb.
export function canSwap(s, a, b) {
  if (s.over || !adjacent(a, b) || !s.board[a] || !s.board[b]) return false;
  if (s.board[a].special === "orb" || s.board[b].special === "orb") return true;
  const board = s.board;
  [board[a], board[b]] = [board[b], board[a]];
  const ok = makesLine(board, a) || makesLine(board, b);
  [board[a], board[b]] = [board[b], board[a]];
  return ok;
}

// Every move, as [a, b] with a < b.
export function findMoves(s) {
  const moves = [];
  for (let i = 0; i < CELLS; i++) {
    if (colOf(i) < SIZE - 1 && canSwap(s, i, i + 1)) moves.push([i, i + 1]);
    if (rowOf(i) < SIZE - 1 && canSwap(s, i, i + SIZE)) moves.push([i, i + SIZE]);
  }
  return moves;
}

export function hasMove(s) {
  const over = s.over;
  s.over = false;
  try {
    for (let i = 0; i < CELLS; i++) {
      if (colOf(i) < SIZE - 1 && canSwap(s, i, i + 1)) return true;
      if (rowOf(i) < SIZE - 1 && canSwap(s, i, i + SIZE)) return true;
    }
    return false;
  } finally {
    s.over = over;
  }
}

// ---- clearing ----

// The kind an orb clears when something else clears it: the most common
// kind on the board (the lowest of a tie).
function commonKind(board) {
  const counts = [];
  for (const p of board) if (kindOf(p) >= 0) counts[p.kind] = (counts[p.kind] || 0) + 1;
  let best = -1;
  counts.forEach((n, k) => { if (n && (best < 0 || n > counts[best])) best = k; });
  return best;
}

// The cells a special piece at i clears when it is cleared (besides itself).
function blast(board, i) {
  const p = board[i];
  const r = rowOf(i);
  const c = colOf(i);
  const cells = [];
  if (p.special === "row") for (let j = 0; j < SIZE; j++) cells.push(at(r, j));
  if (p.special === "col") for (let j = 0; j < SIZE; j++) cells.push(at(j, c));
  if (p.special === "bomb") {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (r + dr >= 0 && r + dr < SIZE && c + dc >= 0 && c + dc < SIZE) cells.push(at(r + dr, c + dc));
    }
  }
  if (p.special === "orb") {
    const kind = commonKind(board);
    board.forEach((q, j) => { if (kindOf(q) === kind) cells.push(j); });
  }
  return cells;
}

// The special piece a match leaves, and where: on a swapped cell in it if
// there is one, else at the crossing (bomb) or in the middle of its line.
function specialFor(group, swapped) {
  const longest = group.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  let special = null;
  if (longest.cells.length >= 5) special = "orb";
  else if (group.runs.some((r) => r.dir === "h") && group.runs.some((r) => r.dir === "v")) special = "bomb";
  else if (longest.cells.length === 4) special = longest.dir === "h" ? "row" : "col";
  if (!special) return null;
  let cell = swapped.find((c) => group.cells.has(c));
  if (cell === undefined && special === "bomb") {
    const h = group.runs.filter((r) => r.dir === "h").flatMap((r) => r.cells);
    cell = group.runs.filter((r) => r.dir === "v").flatMap((r) => r.cells).find((c) => h.includes(c));
  }
  if (cell === undefined) cell = longest.cells[Math.floor((longest.cells.length - 1) / 2)];
  return { cell, kind: longest.kind, special };
}

// Pieces fall into the gaps and new ones fill each column from the top.
function settle(s) {
  for (let c = 0; c < SIZE; c++) {
    const col = [];
    for (let r = SIZE - 1; r >= 0; r--) if (s.board[at(r, c)]) col.push(s.board[at(r, c)]);
    for (let r = SIZE - 1, k = 0; r >= 0; r--, k++) s.board[at(r, c)] = k < col.length ? col[k] : null;
    for (let r = SIZE - 1 - col.length; r >= 0; r--) s.board[at(r, c)] = randomPiece(s);
  }
}

// Clear lines (and, on the first step, the swapped orb's targets) until
// none are left. Returns the steps, each { chain, before, clear, fired,
// made, after, points }: the board before the step, the cells cleared, the
// special pieces among them that went off, the special pieces made, and
// the board once the pieces have fallen.
function resolve(s, swapped, orbSwap) {
  const steps = [];
  for (let chain = 1; ; chain++) {
    const runs = findRuns(s.board);
    if (!runs.length && !(chain === 1 && orbSwap)) break;
    const before = s.board.slice();
    const clear = new Set();
    const fired = new Set();
    const made = [];
    for (const group of groupRuns(runs)) {
      for (const c of group.cells) clear.add(c);
      const sp = specialFor(group, chain === 1 ? swapped : []);
      if (sp) made.push({ cell: sp.cell, piece: newPiece(s, sp.kind, sp.special) });
    }
    if (chain === 1 && orbSwap) {
      const [a, b] = swapped;
      const pa = before[a];
      const pb = before[b];
      if (pa.special === "orb" && pb.special === "orb") {
        for (let i = 0; i < CELLS; i++) clear.add(i);
        fired.add(a);
        fired.add(b);
      } else {
        const orb = pa.special === "orb" ? a : b;
        const kind = kindOf(before[orb === a ? b : a]);
        clear.add(orb);
        fired.add(orb);
        before.forEach((q, j) => { if (kindOf(q) === kind) clear.add(j); });
      }
    }
    // Special pieces that are cleared go off, and may set off others.
    const queue = [...clear];
    while (queue.length) {
      const i = queue.pop();
      if (!before[i].special || fired.has(i)) continue;
      fired.add(i);
      for (const j of blast(before, i)) {
        if (!clear.has(j)) {
          clear.add(j);
          queue.push(j);
        }
      }
    }
    for (const i of clear) s.board[i] = null;
    for (const { cell, piece } of made) s.board[cell] = piece;
    const points = clear.size * POINTS * chain;
    s.score += points;
    settle(s);
    steps.push({ chain, before, clear: [...clear], fired: [...fired], made, after: s.board.slice(), points });
  }
  return steps;
}

// Mix up the pieces on the board until it has a move and no lines (or,
// failing that, deal a new board).
function reshuffle(s) {
  const pieces = s.board.slice();
  for (let tries = 0; tries < 200; tries++) {
    for (let i = pieces.length - 1; i > 0; i--) {
      const j = Math.floor(rand(s) * (i + 1));
      [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
    }
    s.board = pieces.slice();
    if (!findRuns(s.board).length && hasMove(s)) return;
  }
  freshBoard(s);
}

// Swap a and b. Returns null, changing nothing, if that is not a move;
// else { steps, shuffled }, where shuffled is the board after a reshuffle
// (in Timed and Moves, when no move was left) or null. In Classic the game
// is over once no move is left, and in Moves once the moves run out.
export function swap(s, a, b) {
  if (!canSwap(s, a, b)) return null;
  const orbSwap = s.board[a].special === "orb" || s.board[b].special === "orb";
  [s.board[a], s.board[b]] = [s.board[b], s.board[a]];
  s.moves++;
  if (s.movesLeft !== null) s.movesLeft--;
  const steps = resolve(s, [a, b], orbSwap);
  let shuffled = null;
  if (s.movesLeft === 0) s.over = true;
  else if (!hasMove(s)) {
    if (s.mode === "classic") s.over = true;
    else {
      reshuffle(s);
      shuffled = s.board.slice();
    }
  }
  return { steps, shuffled };
}

// The end of a timed game.
export function endGame(s) {
  s.over = true;
}
