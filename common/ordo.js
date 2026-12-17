// The Ordo games: Dieter Stein's Ordo and Ordo Classic share their board,
// setup, pieces and moves, which this module supplies. Pure: no DOM.
//
// 10x8 board, square ids row by row from a1 (row 0 is rank 1, at the
// bottom). White (moving first) holds c1, d1, g1, h1, all of row 2, and a3,
// b3, e3, f3, i3, j3; Black the mirror image on rows 8 to 6. Forward is up
// for White, down for Black; each player's goal is the far row.
//
// A player's pieces form a group when linked orthogonally or diagonally.
// Moves are
//   [from, to]: a single piece sliding over empty squares, ending there or
//     on an enemy piece, which it captures;
//   [end, otherEnd, to]: an ordo, two or more of the player's pieces in an
//     unbroken line along a row or a column (any part of a longer line),
//     sliding together, `to` being where `end` goes. Its squares on the way
//     must be empty or its own (a line moving along itself); it never
//     captures. Both orders of the ends are moves, so either may be picked
//     first.
// eachMove() and candidateMoves() give them for the directions a game
// allows; whether a move keeps the mover's pieces one group is for the
// game to check (groupTest(), keepsGroup()).

import { squareBoard } from "./board/square.js";
import { cachedBoards } from "./engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "./players.js";

export const WHITE = 1, BLACK = 2;
export const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
export const COLS = 10, ROWS = 8, SIZE = COLS * ROWS;
export const other = (p) => 3 - p;
export const at = (c, r) => r * COLS + c;
export const colOf = (id) => id % COLS;
export const rowOf = (id) => (id - colOf(id)) / COLS;
const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;

// Each player's forward row step, and the row they must reach.
export const FORWARD = { [WHITE]: 1, [BLACK]: -1 };
export const GOAL = { [WHITE]: ROWS - 1, [BLACK]: 0 };

// Direction sets for `player`, as [dc, dr] steps.
export const forwardDirs = (player) => { const f = FORWARD[player]; return [[0, f], [-1, f], [1, f]]; };
export const backwardDirs = (player) => { const f = FORWARD[player]; return [[0, -f], [-1, -f], [1, -f]]; };
export const SIDEWAYS = [[-1, 0], [1, 0]];

export const createBoard = cachedBoards(() => "", () => squareBoard({ cols: COLS, rows: ROWS, look: "lichess" }));

export const colorSchemes = {
  brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
  blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
};

// The starting position: player numbers per square, 0 empty.
export function initialCells() {
  const cells = new Uint8Array(SIZE);
  const rows = [[2, 3, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 1, 4, 5, 8, 9]];
  rows.forEach((cols, r) => {
    for (const c of cols) {
      cells[at(c, r)] = WHITE;
      cells[at(c, ROWS - 1 - r)] = BLACK;
    }
  });
  return cells;
}

// King-move neighbors of each square, as a flat table: NB[id * 9] is the
// count, the neighbors follow.
const NB = new Int16Array(SIZE * 9);
for (let id = 0; id < SIZE; id++) {
  let k = 0;
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      const c = colOf(id) + dc, r = rowOf(id) + dr;
      if ((dc || dr) && inside(c, r)) NB[id * 9 + 1 + k++] = at(c, r);
    }
  }
  NB[id * 9] = k;
}

// Scratch space for the flood fills: a visit stamp per square, and a stack.
const stamp = new Int32Array(SIZE);
let epoch = 0;
const stack = new Int16Array(SIZE);

// Stamp the group of `player`'s pieces holding `start`; returns its size.
function fill(cells, player, start, out) {
  stamp[start] = epoch;
  stack[0] = start;
  if (out) out.push(start);
  let top = 1, seen = 1;
  while (top) {
    const id = stack[--top], base = id * 9;
    for (let i = 1, n = NB[base]; i <= n; i++) {
      const nb = NB[base + i];
      if (cells[nb] === player && stamp[nb] !== epoch) {
        stamp[nb] = epoch;
        stack[top++] = nb;
        if (out) out.push(nb);
        seen++;
      }
    }
  }
  return seen;
}

// Whether `player`'s pieces form one group (true for none or one).
export function connected(cells, player) {
  let start = -1, total = 0;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] === player) { total++; if (start < 0) start = id; }
  }
  if (total <= 1) return true;
  epoch++;
  return fill(cells, player, start) === total;
}

// `player`'s groups, each a list of squares.
export function groups(cells, player) {
  epoch++;
  const out = [];
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player || stamp[id] === epoch) continue;
    const g = [];
    fill(cells, player, id, g);
    out.push(g);
  }
  return out;
}

// The squares an ordo move [a, b, to] moves from and to, in order.
export function ordoSquares(move) {
  const [a, b, to] = move;
  const dc = colOf(to) - colOf(a), dr = rowOf(to) - rowOf(a);
  const sc = Math.sign(colOf(b) - colOf(a)), sr = Math.sign(rowOf(b) - rowOf(a));
  const from = [], dest = [];
  for (let c = colOf(a), r = rowOf(a); ; c += sc, r += sr) {
    from.push(at(c, r));
    dest.push(at(c + dc, r + dr));
    if (at(c, r) === b) break;
  }
  return { from, dest };
}

// The step a move takes, [dc, dr], each -1, 0 or 1.
export function moveDir(move) {
  const a = move[0], to = move[move.length - 1];
  return [Math.sign(colOf(to) - colOf(a)), Math.sign(rowOf(to) - rowOf(a))];
}

// Play `move` for `player` on `cells`; returns the square captured on, or -1.
export function shift(cells, player, move) {
  if (move.length === 2) {
    const [from, to] = move;
    const captured = cells[to] ? to : -1;
    cells[from] = 0;
    cells[to] = player;
    return captured;
  }
  const { from, dest } = ordoSquares(move);
  for (const id of from) cells[id] = 0;
  for (const id of dest) cells[id] = player;
  return -1;
}

// The moves of `player` in the given directions, regardless of groups:
// single pieces in `single`, ordos along a row in `rowOrdo`, ordos along a
// column in `colOrdo`. Each is passed to `visit`, and returning true from
// it stops the walk (eachMove then returns true).
export function eachMove(cells, player, { single, rowOrdo, colOrdo }, visit) {
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const c0 = colOf(id), r0 = rowOf(id);
    for (const [dc, dr] of single) {
      for (let c = c0 + dc, r = r0 + dr; inside(c, r); c += dc, r += dr) {
        const t = at(c, r), v = cells[t];
        if (v === 0) { if (visit([id, t])) return true; continue; }
        if (v !== player && visit([id, t])) return true;
        break;
      }
    }
  }
  // An ordo from (cs, rs), n long, step (sc, sr), moving by (dc, dr) k times.
  const ordos = (cs, rs, sc, sr, steps) => {
    for (let n = 2; ; n++) {
      const ec = cs + sc * (n - 1), er = rs + sr * (n - 1);
      if (!inside(ec, er) || cells[at(ec, er)] !== player) return false;
      const a = at(cs, rs), b = at(ec, er);
      for (const [dc, dr] of steps) {
        for (let k = 1; ; k++) {
          let free = true;
          for (let i = 0; i < n && free; i++) {
            const c = cs + sc * i + dc * k, r = rs + sr * i + dr * k;
            if (!inside(c, r)) { free = false; break; }
            // Its own squares: on its line, between its ends.
            const own = sc ? r === rs && c >= cs && c <= ec : c === cs && r >= rs && r <= er;
            free = own || cells[at(c, r)] === 0;
          }
          if (!free) break;
          if (visit([a, b, at(cs + dc * k, rs + dr * k)])) return true;
          if (visit([b, a, at(ec + dc * k, er + dr * k)])) return true;
        }
      }
    }
  };
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    if (rowOrdo.length && ordos(colOf(id), rowOf(id), 1, 0, rowOrdo)) return true;
    if (colOrdo.length && ordos(colOf(id), rowOf(id), 0, 1, colOrdo)) return true;
  }
  return false;
}

// The same moves as a list, pushed onto `out`.
export function candidateMoves(cells, player, dirs, out = []) {
  eachMove(cells, player, dirs, (m) => { out.push(m); });
  return out;
}

// Whether `move` leaves `player`'s pieces one group. `scratch`, if given,
// is a cells-sized array to work in.
export function keepsGroup(cells, player, move, scratch = cells.slice()) {
  scratch.set(cells);
  shift(scratch, player, move);
  return connected(scratch, player);
}

// A test of whether moves of `player` on `cells` leave their pieces one
// group, faster than keepsGroup() for many moves of one position. A single
// piece's move from `from` to `to` (never one of the player's squares)
// keeps one group exactly when `to` touches every group the player's
// other pieces form without `from`. When the pieces are one group, that
// is one group unless `from` is a cut vertex (found once, by a depth-first
// search); otherwise the groups are found once per `from`. Ordo moves fall
// back to keepsGroup().
export function groupTest(cells, player) {
  const scratch = cells.slice();
  const cut = cutVertices(cells, player);   // null if not one group
  const labels = new Map();   // from -> { label: Uint8Array (group 1.. per square), n }
  return (move) => {
    if (move.length !== 2) return keepsGroup(cells, player, move, scratch);
    const [from, to] = move;
    const base = to * 9;
    if (cut && !cut[from]) {
      // The others are one group (or none): `to` must touch one of them.
      if (cut.total === 1) return true;
      for (let i = 1, k = NB[base]; i <= k; i++) {
        const nb = NB[base + i];
        if (nb !== from && cells[nb] === player) return true;
      }
      return false;
    }
    let entry = labels.get(from);
    if (!entry) {
      const label = new Uint8Array(SIZE);
      let n = 0;
      cells[from] = 0;
      epoch++;
      for (let id = 0; id < SIZE; id++) {
        if (cells[id] !== player || stamp[id] === epoch) continue;
        const g = [];
        fill(cells, player, id, g);
        n++;
        for (const x of g) label[x] = n;
      }
      cells[from] = player;
      entry = { label, n };
      labels.set(from, entry);
    }
    if (entry.n === 0) return true;
    if (entry.n > 8) return false;   // `to` touches at most 8 squares
    let mask = 0;
    for (let i = 1, k = NB[base]; i <= k; i++) {
      const l = entry.label[NB[base + i]];
      if (l) mask |= 1 << (l - 1);
    }
    return mask === (1 << entry.n) - 1;
  };
}

// The cut vertices of `player`'s pieces, which are one group: a
// Uint8Array, 1 on each piece whose removal splits the rest, with `total`
// the number of pieces; null if the pieces are not one group.
function cutVertices(cells, player) {
  const order = new Int16Array(SIZE).fill(-1), low = new Int16Array(SIZE);
  const cut = new Uint8Array(SIZE);
  let start = -1, total = 0, time = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === player) { total++; if (start < 0) start = id; }
  cut.total = total;
  if (total <= 1) return cut;
  const visit = (v, parent) => {
    order[v] = low[v] = time++;
    let children = 0;
    for (let i = 1, k = NB[v * 9]; i <= k; i++) {
      const w = NB[v * 9 + i];
      if (cells[w] !== player || w === parent) continue;
      if (order[w] >= 0) { if (order[w] < low[v]) low[v] = order[w]; continue; }
      children++;
      visit(w, v);
      if (low[w] < low[v]) low[v] = low[w];
      if (parent >= 0 && low[w] >= order[v]) cut[v] = 1;
    }
    if (parent < 0 && children > 1) cut[v] = 1;
  };
  visit(start, -1);
  return time === total ? cut : null;
}

// Whether `player`, whose pieces are one group, has a one-square step in
// `dirs` that keeps them one group because the new square touches every
// piece the old one did: a quick test, false when unsure.
export function easyStep(cells, player, dirs) {
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const c0 = colOf(id), r0 = rowOf(id);
    for (const [dc, dr] of dirs) {
      const c = c0 + dc, r = r0 + dr;
      if (!inside(c, r)) continue;
      const to = at(c, r);
      if (cells[to] === player) continue;
      let ok = true;
      for (let i = 1, k = NB[id * 9]; i <= k && ok; i++) {
        const nb = NB[id * 9 + i];
        if (cells[nb] === player && Math.max(Math.abs(colOf(nb) - c), Math.abs(rowOf(nb) - r)) > 1) ok = false;
      }
      if (ok) return true;
    }
  }
  return false;
}

// Whether `player` has a piece on their goal row.
export function onGoal(cells, player) {
  const base = GOAL[player] * COLS;
  for (let c = 0; c < COLS; c++) if (cells[base + c] === player) return true;
  return false;
}

export function count(cells, player) {
  let n = 0;
  for (const v of cells) if (v === player) n++;
  return n;
}

// How far `player`'s piece on `id` has come from their side, 0 to 7.
export const advance = (player, id) => (player === WHITE ? rowOf(id) : ROWS - 1 - rowOf(id));

// "c2–c5" for a piece, "c5×c8" for a capture, "c2:e2–c4" for an ordo
// (named from its lower or left-hand end, with where that end goes).
export function cellMoveText(s, move, captured) {
  const name = (id) => s.board.cells[id].tags.name;
  if (move.length === 2) return `${name(move[0])}${captured ? "×" : "–"}${name(move[1])}`;
  const { from, dest } = ordoSquares(move);
  const i = from[0] < from[from.length - 1] ? 0 : from.length - 1;
  return `${name(from[i])}:${name(from[from.length - 1 - i])}–${name(dest[i])}`;
}

// Tints on the squares a move went from and to.
export function moveTints(move) {
  if (move.length === 2) return move.map((id) => ({ id, kind: "tint" }));
  const { from, dest } = ordoSquares(move);
  return [...new Set([...from, ...dest])].map((id) => ({ id, kind: "tint" }));
}

// The turn panel's count of a player's pieces.
export function pieceSummary(cells, player) {
  const n = count(cells, player);
  return {
    main: String(n),
    sub: n === 1 ? "piece" : "pieces",
    title: `${PLAYERS[player].name} has ${n} ${n === 1 ? "piece" : "pieces"} on the board`,
  };
}
