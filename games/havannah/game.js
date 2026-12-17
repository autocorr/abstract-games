// Havannah (Christian Freeling, 1979): win with a ring, a bridge or a fork.
// Pure: no DOM.
//
// Board: a hexagon of flat-topped hexagons, `size` on a side (base 8 or 10
// in Freeling's rules; 6 here too, for quick games). Cells are named as on
// mindsports.nl and Little Golem, by the two diagonal lines through them: a
// letter for s (a at the bottom right) and a number for r (1 at the
// bottom), with the labels at the lines' ends (shown on request), as in Starweb.
//
// White moves first; a turn places a stone on a vacant cell. You win the
// moment you make (1) a ring: a loop of your stones round at least one cell,
// whatever is on it; (2) a bridge: a group touching two of the six corner
// cells; or (3) a fork: a group touching three of the six sides, whose cells
// leave out the corners. A full board without a win is a draw.
//
// Groups are kept in a union-find over the cells, each root holding the
// corners and sides its group touches as bits, so bridges and forks are
// found at once. Rings: a stone x of p's can only close a loop where its
// own stones round x come in two or more separate runs (counting off the
// board as not p's); then a flood from each run of x's other neighbors
// over cells not p's that fails to reach the board's rim has been
// enclosed. A loop round cells that are all p's has, inside it, a stone of
// p's all six of whose neighbors are p's: checked at x and its neighbors.
//
// Swap (pie rule, common/swap.js): at Black's first turn, Black may take
// over White's opening stone, which becomes black; White moves next.
//
// AI: MCTS with RAVE over playouts that place at random until someone
// wins, but save a bridge (two stones sharing two vacant neighbors) the
// opponent intrudes into. Before searching, it takes a winning cell, or
// blocks the opponent's only one.

import { makeBoard, attachGrid } from "../../common/board/graph.js";
import { DIRS6 } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { shuffle } from "../../common/rng.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const SIZES = [6, 8, 10];
const SQRT3 = Math.sqrt(3);
const LETTERS = "abcdefghijklmnopqrs";
// Dots on the stones that make the win, a color for each way to win, from
// the Okabe-Ito palette (told apart with any color vision): vermillion,
// sky blue and bluish green.
const WIN_DOT = { ring: "#D55E00", bridge: "#56B4E9", fork: "#009E73" };
const HOW = { ring: "a ring", bridge: "a bridge", fork: "a fork" };

const other = (p) => 3 - p;
const bitCount = (v) => { let n = 0; while (v) { v &= v - 1; n++; } return n; };
const CORNER_BITS = 0x3f;       // bits 0-5: corners; bits 6-11: sides

// Flat-topped: q is the column (left to right), r grows down-right.
const pos = (q, r) => [1.5 * q, SQRT3 * (r + q / 2)];

// ---- board ------------------------------------------------------------------

// The six corners and sides, each as the cube coordinate that is ±m there:
// [axis, sign], going round. Axis 0 is q, 1 r, 2 s.
const SIDES = [[0, 1], [2, -1], [1, 1], [0, -1], [2, 1], [1, -1]];

function buildBoard(size) {
  const m = size - 1;
  const specs = [];
  for (let q = -m; q <= m; q++) {
    for (let r = m; r >= -m; r--) {
      const s = -q - r;
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) > m) continue;
      const cube = [q, r, s];
      const on = SIDES.map(([axis, sign]) => cube[axis] === sign * m);
      // A corner lies on two sides; its bit is that of the first going round.
      let bits = 0;
      const count = on.filter(Boolean).length;
      if (count === 2) {
        const k = on.findIndex((v, i) => v && on[(i + 1) % 6]);
        bits = 1 << (k >= 0 ? k : 5);
      } else if (count === 1) {
        bits = 1 << (6 + on.indexOf(true));
      }
      const [x, y] = pos(q, r);
      const poly = [];
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        poly.push([x + Math.cos(a), y + Math.sin(a)]);
      }
      specs.push({
        x, y, poly, coord: { q, r },
        tags: { name: LETTERS[s + m] + (size - r), corner: count === 2, side: count === 1, bits },
      });
    }
  }
  const index = new Map(specs.map((c, id) => [`${c.coord.q},${c.coord.r}`, id]));
  const idAt = (q, r) => index.get(`${q},${r}`) ?? -1;
  // ring[6 * id + d]: the neighbour in direction d (going round), or -1.
  const ring = new Int16Array(6 * specs.length);
  specs.forEach(({ coord: { q, r } }, id) => {
    DIRS6.forEach(([dq, dr], d) => { ring[6 * id + d] = idAt(q + dq, r + dr); });
  });
  const neighbours = specs.map((_, id) => [...ring.subarray(6 * id, 6 * id + 6)].filter((n) => n >= 0).sort((a, b) => a - b));
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
  board.side = size;
  board.ring = ring;
  board.bits = Int32Array.from(board.cells, (c) => c.tags.bits);
  board.rim = Uint8Array.from(board.cells, (c) => (board.neighbours[c.id].length < 6 ? 1 : 0));
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  board.labels = edgeLabels(m, idAt);
  // Scratch for floods: a stamp per cell, and a stack.
  board.seen = new Int32Array(board.size);
  board.stamp = 0;
  board.stack = new Int16Array(board.size);
  return board;
}

// The letters and numbers at the ends of the lines: a letter one step
// down-left of its line's first cell (lines of equal s run up-right), a
// number one step down-right of its line's last cell (lines of equal r run
// down-right).
function edgeLabels(m, idAt) {
  const texts = [];
  const put = (q, r, text) => {
    const [x, y] = pos(q, r);
    texts.push({ x, y, text });
  };
  for (let s = -m; s <= m; s++) {
    for (let q = -m; q <= m; q++) {
      if (idAt(q, -q - s) >= 0) { put(q - 1, -q - s + 1, LETTERS[s + m]); break; }
    }
  }
  for (let r = -m; r <= m; r++) {
    for (let q = m; q >= -m; q--) {
      if (idAt(q, r) >= 0) { put(q + 1, r, String(m + 1 - r)); break; }
    }
  }
  return texts;
}

// ---- groups and wins --------------------------------------------------------

// A stone's root, halving the path on the way (only while placing, so that
// lookups leave the position as it was: replay must reproduce it exactly).
function find(parent, x) {
  while (parent[x] !== x) {
    parent[x] = parent[parent[x]];
    x = parent[x];
  }
  return x;
}

function rootOf(parent, x) {
  while (parent[x] !== x) x = parent[x];
  return x;
}

// Does a flood over cells not p's, from `start`, stay off the rim? Cells
// are p's or not as `cells` has them.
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

// Is c a stone of p's whose six neighbors are all p's?
function surrounded(board, cells, c, p) {
  if (cells[c] !== p || board.rim[c]) return false;
  for (let d = 0; d < 6; d++) if (cells[board.ring[6 * c + d]] !== p) return false;
  return true;
}

// Does p's stone on x (already placed) close a ring?
function closesRing(board, cells, x, p) {
  const { ring } = board;
  if (surrounded(board, cells, x, p)) return true;
  for (let d = 0; d < 6; d++) {
    const n = ring[6 * x + d];
    if (n >= 0 && surrounded(board, cells, n, p)) return true;
  }
  // Runs of p's stones round x, off the board counting as not p's.
  const mine = (d) => { const n = ring[6 * x + d]; return n >= 0 && cells[n] === p; };
  let runs = 0;
  for (let d = 0; d < 6; d++) if (mine(d) && !mine((d + 5) % 6)) runs++;
  if (runs < 2) return false;
  // Flood from each run of other neighbors on the board (a run that steps
  // off the board reaches the rim at once).
  for (let d = 0; d < 6; d++) {
    if (mine(d) || !mine((d + 5) % 6)) continue;   // the start of a run of others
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

// Places p's stone on x: joins its groups and returns how it wins (or null).
function place(s, x, p) {
  const { board, cells, parent, mask } = s;
  cells[x] = p;
  parent[x] = x;
  mask[x] = board.bits[x];
  let root = x;
  for (const n of board.neighbours[x]) {
    if (cells[n] !== p) continue;
    const r = find(parent, n);
    if (r === root) continue;
    parent[r] = root;
    mask[root] |= mask[r];
  }
  const bits = mask[root];
  if (bitCount(bits & CORNER_BITS) >= 2) return "bridge";
  if (bitCount(bits >> 6) >= 3) return "fork";
  if (closesRing(board, cells, x, p)) return "ring";
  return null;
}

// Would p's stone on vacant x win? (Leaves the position as it was.)
function wouldWin(s, x, p) {
  const { board, cells, parent } = s;
  let bits = board.bits[x];
  for (const n of board.neighbours[x]) if (cells[n] === p) bits |= s.mask[rootOf(parent, n)];
  if (bitCount(bits & CORNER_BITS) >= 2 || bitCount(bits >> 6) >= 3) return true;
  cells[x] = p;
  const ringed = closesRing(board, cells, x, p);
  cells[x] = 0;
  return ringed;
}

function winningCells(s, p) {
  const out = [];
  for (let x = 0; x < s.cells.length; x++) if (!s.cells[x] && wouldWin(s, x, p)) out.push(x);
  return out;
}

// ---- playouts ---------------------------------------------------------------

// After `mover` plays x, a cell that saves a bridge of the opponent's it
// broke into: two opponent stones round x with x and one vacant cell
// between them. With several, one at random; -1 for none.
function bridgeReply(ring, cells, x, mover, rng) {
  const owner = other(mover);
  let reply = -1, found = 0;
  for (let d = 0; d < 6; d++) {
    const a = ring[6 * x + d], mid = ring[6 * x + ((d + 1) % 6)], b = ring[6 * x + ((d + 2) % 6)];
    if (a < 0 || mid < 0 || b < 0 || cells[mid] || cells[a] !== owner || cells[b] !== owner) continue;
    if (rng() * ++found < 1) reply = mid;
  }
  return reply;
}

// Places stones at random, the players alternating, until one wins or the
// board is full; returns the winner (0 for a draw).
function playout(s, rng) {
  const { board, cells } = s;
  if (s.winner !== null) return s.winner;
  const order = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) order.push(id);
  shuffle(order, rng);
  let reply = -1, i = 0;
  for (;;) {
    let x = reply >= 0 && !cells[reply] ? reply : -1;
    if (x < 0) {
      while (i < order.length && cells[order[i]]) i++;
      if (i === order.length) { s.winner = 0; return 0; }
      x = order[i];
    }
    const p = s.turn;
    if (play(s, x)) return p;
    reply = bridgeReply(board.ring, cells, x, p, rng);
  }
}

// Plays the mover's stone on x; true if it wins.
function play(s, x) {
  const p = s.turn;
  const how = place(s, x, p);
  s.placed++;
  s.last = x;
  s.turn = other(p);
  if (how) { s.winner = p; s.how = how; return true; }
  if (s.placed === s.cells.length) s.winner = 0;
  return false;
}

// ---- the winning stones ----------------------------------------------------

// Shortest paths over p's stones from `sources`: dist and parent by cell
// (-1: not reached).
function bfs(board, cells, p, sources) {
  const dist = new Int32Array(cells.length).fill(-1);
  const from = new Int32Array(cells.length).fill(-1);
  const queue = [...sources];
  for (const c of sources) dist[c] = 0;
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    for (const n of board.neighbours[c]) {
      if (cells[n] === p && dist[n] < 0) { dist[n] = dist[c] + 1; from[n] = c; queue.push(n); }
    }
  }
  return { dist, from };
}

const pathBack = (from, c) => { const out = []; for (; c >= 0; c = from[c]) out.push(c); return out; };

// The stones that make the win: for a bridge, a shortest chain between two
// corners; for a fork, the smallest tree joining three sides (three
// shortest paths from one stone, one to each side); for a ring, the stones
// round the cells it encloses.
function winningStones(s) {
  if (!s.winner || s.last < 0) return [];
  const { board, cells } = s, p = s.winner;
  const group = bfs(board, cells, p, [s.last]).dist;
  const inGroup = (c) => group[c] >= 0;
  if (s.how === "bridge") {
    const corners = board.cells.filter((c) => c.tags.corner && inGroup(c.id)).map((c) => c.id);
    let best = null;
    for (const a of corners) {
      const { dist, from } = bfs(board, cells, p, [a]);
      for (const b of corners) {
        if (b !== a && (!best || dist[b] < best.length - 1)) best = pathBack(from, b);
      }
    }
    return best;
  }
  if (s.how === "fork") {
    const sides = [];
    for (let k = 0; k < 6; k++) {
      const on = board.cells.filter((c) => c.tags.bits === 1 << (6 + k) && inGroup(c.id)).map((c) => c.id);
      if (on.length) sides.push(bfs(board, cells, p, on));
    }
    let best = null;
    for (let a = 0; a < sides.length; a++) for (let b = a + 1; b < sides.length; b++) for (let c = b + 1; c < sides.length; c++) {
      const three = [sides[a], sides[b], sides[c]];
      for (let v = 0; v < cells.length; v++) {
        if (!inGroup(v)) continue;
        const cost = three.reduce((sum, t) => sum + t.dist[v], 0);
        if (!best || cost < best.cost) best = { cost, v, three };
      }
    }
    return [...new Set(best.three.flatMap((t) => pathBack(t.from, best.v)))];
  }
  // Ring: the enclosed cells, then the group's stones next to them.
  const region = enclosedRegion(board, cells, s.last, p);
  const out = new Set();
  for (const c of region) for (const n of board.neighbours[c]) if (cells[n] === p && inGroup(n) && !region.includes(n)) out.add(n);
  return [...out];
}

// The cells the ring that p's stone on x closed encloses: a stone of p's
// with six of p's round it, or else a region of cells not p's off the rim.
function enclosedRegion(board, cells, x, p) {
  for (const c of [x, ...board.neighbours[x]]) if (surrounded(board, cells, c, p)) return [c];
  for (const start of board.neighbours[x]) {
    if (cells[start] === p) continue;
    const region = [start], seen = new Set(region);
    let open = false;
    for (let i = 0; i < region.length && !open; i++) {
      if (board.rim[region[i]]) open = true;
      for (const n of board.neighbours[region[i]]) if (cells[n] !== p && !seen.has(n)) { seen.add(n); region.push(n); }
    }
    if (!open) return region;
  }
  return [];
}

// ---- game -------------------------------------------------------------------

export default withSwap({
  id: "havannah",
  title: "Havannah",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 8 },
  },
  placementAid: true,

  createBoard: cachedBoards((o) => `${o.size}`, ({ size }) => buildBoard(size)),
  initialState(board) {
    const n = board.size;
    return {
      board,
      cells: new Uint8Array(n),
      parent: new Int16Array(n),      // union-find over the stones
      mask: new Int32Array(n),        // at each root: corners and sides touched
      turn: WHITE,
      placed: 0,
      last: -1,
      winner: null,                   // null while on, 0 for a draw
      how: null,                      // "ring" | "bridge" | "fork"
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), parent: s.parent.slice(), mask: s.mask.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    return out;
  },
  applyMove(s, [x]) {
    play(s, x);
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  // Groups keep their shape; only their color changes.
  swapColours: swapStones,
  playout,
  aiMove(s) {
    if (s.winner !== null) return null;
    const wins = winningCells(s, s.turn);
    if (wins.length) return s.board.moves[wins[0]];
    const blocks = winningCells(s, other(s.turn));
    return blocks.length === 1 ? s.board.moves[blocks[0]] : null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  markers(s) {
    const out = winningStones(s).map((id) => ({ id, kind: "dot", color: WIN_DOT[s.how] }));
    if (s.last >= 0) out.push({ id: s.last, kind: "ring" });
    return out;
  },
  turnHint(s) {
    return s.winner === null ? `${PLAYERS[s.turn].name} places a stone.` : "";
  },
  outcomeLines(s) {
    return s.winner ? [`${PLAYERS[s.winner].name} made ${HOW[s.how]}.`] : ["The board is full."];
  },
  optionalDecor: "Coordinates",
  boardDecor(board) {
    return [{ texts: board.labels, size: 0.45, optional: true }];
  },
});

export const internals = { WHITE, BLACK, buildBoard, place, closesRing, wouldWin, winningCells, winningStones, playout, find };
