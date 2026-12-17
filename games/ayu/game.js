// Ayu ("attach your units"): Luis Bolaños Mures's unification game, as the
// designer's rules give it, checked against Abstract Play's implementation
// (abstract-play/gameslib, src/games/ayu.ts). Pure: no DOM.
//
// An odd n x n board of points. Counting columns and rows from 1, Black's
// stones start on the even columns of the odd rows and White's on the odd
// columns of the even rows; with 0-based coordinates, Black is on odd col,
// even row, and White on even col, odd row. Black moves first.
//
// A group is a maximal set of one color's stones linked orthogonally. A move
// [from, to] moves a stone of a group G to an empty point next to G; the
// stones of G must still form one group afterwards, and the move must
// shorten the distance from G to its closest friendly group: the fewest
// empty points on a path, orthogonally along empty points, from G to
// another stone of its color (the moves needed to merge them).
//
// Let f[p] be that count from an empty point p (p included) to a friendly
// stone outside G, with G's stones blocking, and D the least f over G's
// empty neighbors. Moving a stone of G to t shortens the distance exactly
// when f[t] === D: the path from t's neighbor survives the move (it never
// used t or the stone that leaves), and any shorter path after the move
// must start next to t, since a path through the vacated point or from
// G's other neighbors is at least D long. Which stone moves is then any
// stone s of G (not t) whose removal leaves G - s + t connected: the
// non-cut vertices of G + t.
//
// If you cannot move on your turn, you win: your stones are one group, or
// no free path joins any two of your groups. A position repeated with the
// same player to move is a draw (Abstract Play gives it to the player to
// move instead). The pie rule swaps the colors of the position and reflects
// it across the a1 diagonal, which carries each side's starting points onto
// the other's.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { withSwap } from "../../common/swap.js";
import { seededRng } from "../../common/rng.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;
const SIZES = [9, 11, 13, 15];
const MAX = 15 * 15;

// Zobrist keys, two 32-bit halves per point and color, and one for the turn.
const ZOB = (() => {
  const rng = seededRng(0xa7);
  const word = () => (rng() * 4294967296) | 0;
  const a = new Int32Array(MAX * 3), b = new Int32Array(MAX * 3);
  for (let i = 0; i < a.length; i++) { a[i] = word(); b[i] = word(); }
  return { a, b, turnA: word(), turnB: word() };
})();

function buildBoard(n) {
  const board = squareBoard({ cols: n, style: "points" });
  // nbr[id * 4 + k]: the k-th orthogonal neighbor, -1 for none.
  const nbr = new Int16Array(n * n * 4).fill(-1);
  board.neighbours.forEach((ns, id) => ns.forEach((m, k) => { nbr[id * 4 + k] = m; }));
  board.nbr = nbr;
  // The diagonal reflection for the swap: (col, row) -> (row, col).
  board.mirror = Int16Array.from(board.cells, ({ coord: { col, row } }) => board.at(row, col));
  return board;
}

// Scratch space for move generation, shared (single-threaded).
const gid = new Int32Array(MAX);
const order = new Int16Array(MAX);       // stones grouped: members of group g are order[start[g]..start[g + 1])
const start = new Int32Array(MAX + 1);
const near = new Int32Array(MAX);        // stamp: empty point next to the current group
const seen = new Int32Array(MAX);        // stamp: reached by the distance search
const queue = new Int16Array(MAX);
const local = new Int32Array(MAX);       // index in G + t, by stamp
const localStamp = new Int32Array(MAX);
let stamp = 0;

// Label `p`'s groups; returns their number, with members in order/start.
function labelGroups(cells, nbr, size, p) {
  gid.fill(-1, 0, size);
  let groups = 0, k = 0;
  for (let s0 = 0; s0 < size; s0++) {
    if (cells[s0] !== p || gid[s0] >= 0) continue;
    start[groups] = k;
    gid[s0] = groups;
    order[k++] = s0;
    for (let i = start[groups]; i < k; i++) {
      const id = order[i];
      for (let j = id * 4, e = j + 4; j < e; j++) {
        const m = nbr[j];
        if (m >= 0 && cells[m] === p && gid[m] < 0) { gid[m] = groups; order[k++] = m; }
      }
    }
    groups++;
  }
  start[groups] = k;
  return groups;
}

// The targets of group g (labelled by labelGroups): the empty points next
// to it that lie on a shortest free path to another friendly group. Pushed
// onto `out`; returns how many.
function groupTargets(cells, nbr, size, p, g, out) {
  const st = ++stamp;
  const a = start[g], b = start[g + 1];
  for (let i = a; i < b; i++) {
    const id = order[i];
    for (let j = id * 4, e = j + 4; j < e; j++) {
      const m = nbr[j];
      if (m >= 0 && cells[m] === 0) near[m] = st;
    }
  }
  // Level 1: empty points next to a friendly stone outside g.
  let head = 0, tail = 0;
  for (let id = 0; id < size; id++) {
    if (cells[id] !== p || gid[id] === g) continue;
    for (let j = id * 4, e = j + 4; j < e; j++) {
      const m = nbr[j];
      if (m >= 0 && cells[m] === 0 && seen[m] !== st) { seen[m] = st; queue[tail++] = m; }
    }
  }
  let found = 0;
  while (head < tail) {
    const end = tail;
    for (let i = head; i < end; i++) if (near[queue[i]] === st) { out.push(queue[i]); found++; }
    if (found) return found;
    for (; head < end; head++) {
      const id = queue[head];
      for (let j = id * 4, e = j + 4; j < e; j++) {
        const m = nbr[j];
        if (m >= 0 && cells[m] === 0 && seen[m] !== st) { seen[m] = st; queue[tail++] = m; }
      }
    }
  }
  return 0;
}

// The stones of group g that may move to t: those whose removal leaves
// G + t connected (not cut vertices of G + t), t excluded. Tarjan's
// low-link over the small graph G + t.
const disc = new Int32Array(MAX + 1), low = new Int32Array(MAX + 1), cut = new Uint8Array(MAX + 1);
const nodes = new Int16Array(MAX + 1);
function movers(nbr, g, t, out) {
  const st = ++stamp;
  const a = start[g], b = start[g + 1], count = b - a + 1;
  for (let i = a; i < b; i++) { nodes[i - a] = order[i]; local[order[i]] = i - a; localStamp[order[i]] = st; }
  nodes[count - 1] = t; local[t] = count - 1; localStamp[t] = st;
  disc.fill(0, 0, count);
  cut.fill(0, 0, count);
  let time = 0;
  const dfs = (u, parent) => {
    disc[u] = low[u] = ++time;
    let children = 0;
    const id = nodes[u];
    for (let j = id * 4, e = j + 4; j < e; j++) {
      const m = nbr[j];
      if (m < 0 || localStamp[m] !== st) continue;
      const v = local[m];
      if (!disc[v]) {
        children++;
        dfs(v, u);
        if (low[v] < low[u]) low[u] = low[v];
        if (parent >= 0 && low[v] >= disc[u]) cut[u] = 1;
      } else if (v !== parent && disc[v] < low[u]) low[u] = disc[v];
    }
    if (parent < 0 && children > 1) cut[u] = 1;
  };
  dfs(count - 1, -1);
  for (let i = 0; i < count - 1; i++) if (!cut[i]) out.push(nodes[i]);
}

// All of `p`'s moves, as [from, to].
function movesOf(board, cells, p) {
  const { nbr } = board, size = board.size;
  const groups = labelGroups(cells, nbr, size, p);
  const moves = [];
  if (groups < 2) return moves;
  const targets = [], froms = [];
  for (let g = 0; g < groups; g++) {
    targets.length = 0;
    if (!groupTargets(cells, nbr, size, p, g, targets)) continue;
    for (const t of targets) {
      froms.length = 0;
      movers(nbr, g, t, froms);
      for (const f of froms) moves.push([f, t]);
    }
  }
  return moves;
}

// The number of `p`'s groups.
function groupCount(board, cells, p) {
  return labelGroups(cells, board.nbr, board.size, p);
}

function hashOf(cells, turn) {
  let a = turn === WHITE ? ZOB.turnA : 0, b = turn === WHITE ? ZOB.turnB : 0;
  for (let id = 0; id < cells.length; id++) {
    if (cells[id]) { a ^= ZOB.a[id * 3 + cells[id]]; b ^= ZOB.b[id * 3 + cells[id]]; }
  }
  return [a, b];
}
const keyOf = (a, b) => (a >>> 0) * 2097152 + (b & 0x1fffff);

// Move a stone and update the hash; no move generation.
function shift(s, from, to) {
  const p = s.turn, i = from * 3 + p, j = to * 3 + p;
  s.cells[from] = 0;
  s.cells[to] = p;
  s.ha ^= ZOB.a[i] ^ ZOB.a[j] ^ ZOB.turnA;
  s.hb ^= ZOB.b[i] ^ ZOB.b[j] ^ ZOB.turnB;
  s.turn = other(p);
}

// After a move (or the swap): end the game, or list the moves of the player to move.
function settle(s) {
  const key = keyOf(s.ha, s.hb);
  if (s.seen.includes(key)) {
    s.reason = "repeated";
    s.winner = 0;
    s.moves = [];
    return;
  }
  s.seen = [...s.seen, key];
  s.moves = movesOf(s.board, s.cells, s.turn);
  if (!s.moves.length) {
    s.reason = groupCount(s.board, s.cells, s.turn) <= 1 ? "united" : "blocked";
    s.winner = s.turn;
  }
}

function play(s, move) {
  const [from, to] = move;
  shift(s, from, to);
  s.last = move;
  settle(s);
  return null;
}

// Random playouts: a random group that can move, a random target of it, a
// random stone to move there. Repetition is not tracked; a long playout is
// scored as a draw. Leaves the state finished.
const PLAYOUT_LIMIT = 2000;
const groupOrder = new Int32Array(MAX);
function playout(s, rng) {
  if (s.winner === null) {
    s.winner = playOn(s, rng);
    s.reason = s.winner ? (groupCount(s.board, s.cells, s.winner) <= 1 ? "united" : "blocked") : "repeated";
    s.moves = [];
  }
  return s.winner;
}

function playOn(s, rng) {
  const { board, cells } = s, { nbr } = board, size = board.size;
  const targets = [], froms = [];
  for (let ply = 0; ply < PLAYOUT_LIMIT; ply++) {
    const p = s.turn;
    const groups = labelGroups(cells, nbr, size, p);
    if (groups < 2) return p;
    for (let g = 0; g < groups; g++) groupOrder[g] = g;
    let moved = false;
    for (let left = groups; left > 0 && !moved; left--) {
      const k = (rng() * left) | 0, g = groupOrder[k];
      groupOrder[k] = groupOrder[left - 1];
      targets.length = 0;
      if (!groupTargets(cells, nbr, size, p, g, targets)) continue;
      const t = targets[(rng() * targets.length) | 0];
      froms.length = 0;
      movers(nbr, g, t, froms);
      shift(s, froms[(rng() * froms.length) | 0], t);
      moved = true;
    }
    if (!moved) return p;
  }
  return 0;
}

const base = {
  id: "ayu",
  title: "Ayu",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES.map((n) => ({ value: n, label: `${n}×${n}` })), default: 11 },
  },

  createBoard: cachedBoards((o) => String(o.size), (o) => buildBoard(o.size)),

  initialState(board, opts) {
    const n = opts.size, cells = new Uint8Array(n * n);
    for (const c of board.cells) {
      const { col, row } = c.coord;
      if (col % 2 === 1 && row % 2 === 0) cells[c.id] = BLACK;
      else if (col % 2 === 0 && row % 2 === 1) cells[c.id] = WHITE;
    }
    const [ha, hb] = hashOf(cells, BLACK);
    const s = {
      board,
      cells,
      turn: BLACK,
      ha, hb,             // the position's Zobrist key, in two halves
      seen: [],           // keys of the positions so far, for repetition
      moves: [],          // the legal moves for the player to move
      last: null,         // the last move
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    settle(s);
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // The colors exchanged and the board reflected across the a1 diagonal,
  // which keeps the starting layout; Black moves next.
  swapColours(s) {
    const { mirror } = s.board;
    const cells = new Uint8Array(s.cells.length);
    for (let id = 0; id < cells.length; id++) if (s.cells[id]) cells[mirror[id]] = other(s.cells[id]);
    s.cells = cells;
    s.turn = other(s.turn);
    if (s.last) s.last = s.last.map((id) => mirror[id]);
    [s.ha, s.hb] = hashOf(cells, s.turn);
    settle(s);
  },

  playout,

  // The last move: a ring on the stone, a small gray ring where it came from.
  markers(s) {
    if (!s.last) return [];
    return [{ id: s.last[1], kind: "ring" }, { id: s.last[0], kind: "ring", color: "#7a6a4a", size: 0.32 }];
  },

  turnHint(s) {
    return s.winner === null ? `${PLAYERS[s.turn].name} to move.` : "";
  },

  // A player's groups.
  scoreSummary(s, player) {
    const count = groupCount(s.board, s.cells, player);
    const groups = count === 1 ? "group" : "groups";
    return { main: String(count), sub: groups, title: `${PLAYERS[player].name} has ${count} ${groups}` };
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name;
    return [{
      united: `${winner}'s stones are all one group, so ${winner} cannot move.`,
      blocked: `No free path joins ${winner}'s groups, so ${winner} cannot move.`,
      repeated: "The same position came up again with the same player to move.",
    }[s.reason]].filter(Boolean);
  },
};

const game = withSwap(base);
export default game;

// For tests.
export const internals = { BLACK, WHITE, movesOf, groupCount, hashOf, keyOf, settle };
