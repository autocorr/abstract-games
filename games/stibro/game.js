// Stibro (Hoembla, 2024): the first loop wins, and both players must always
// keep a free group, one that can still get away from the edge and the
// other side's. Pure: no DOM.
//
// Rules from the designer's rules sheet; where it leaves room, as in the
// Abstract Play implementation (gameslib, stibro.ts):
// - Board: a hexagon of hexagons, `size` on a side (7 or more recommended).
//   Black moves first; a turn places one stone; there is no passing.
// - A free group touches no edge cell and has at least two cells between it
//   and some opponent group that touches no edge cell either (so they are 3
//   or more steps apart). After every placement each player must have a free
//   group. Being free is mutual, so one such pair of groups will do.
//   Black's first stone, with no white group yet, need only be off the edge.
// - A loop round at least one cell that is empty or holds an opponent's
//   stone wins. A loop round one's own stones alone does not. The
//   placement that closes a loop must also leave a free group.
//
// There is always a legal move while there is no loop: let G and H be a
// free pair, G the mover's. A stone not touching G leaves both free, so if
// nothing is legal, every empty cell touches G. H is 3 or more steps from
// G, so no cell round H is empty: the mover's stones fill them all and make
// a loop round H. The same reasoning gives the quick test in legal().
//
// Groups are kept in a union-find over the cells, each root knowing whether
// its group touches the edge, with a stone of each of one free pair.
//
// Swap (pie rule, common/swap.js): at White's first turn, White may take
// over Black's opening stone, which becomes white; Black moves next.
//
// AI: MCTS with RAVE over playouts that place at random until a loop is
// made, but save a bridge the opponent intrudes into. Before searching, it
// takes a winning cell, or blocks the opponent's only one.

import { hexHexBoard } from "../../common/board/hex.js";
import { attachRing, closesLoop, loopRegion, bridgeReply } from "../../common/board/hex-loops.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
// On a side of 4, a black stone in the centre would leave White no move.
const SIZES = [5, 6, 7, 8, 9, 10];
const LOOP_DOT = "#D55E00";     // as Havannah's rings
const BARRED = "rgba(213, 94, 0, 0.35)";

const other = (p) => 3 - p;

function buildBoard(size) {
  const board = attachRing(hexHexBoard(size));
  // One shared (frozen) move per cell, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// ---- groups -----------------------------------------------------------------

// A stone's root. Lookups leave the position as it was; only placing a
// stone (find) shortens the paths, so that replay reproduces it exactly.
function rootOf(parent, x) {
  while (parent[x] !== x) x = parent[x];
  return x;
}

function find(parent, x) {
  while (parent[x] !== x) {
    parent[x] = parent[parent[x]];
    x = parent[x];
  }
  return x;
}

// Marks the cells within two steps of `group` with `stamp`.
function markNear({ neighbours }, near, group, stamp) {
  for (const c of group) {
    near[c] = stamp;
    for (const n of neighbours[c]) {
      near[n] = stamp;
      for (const m of neighbours[n]) near[m] = stamp;
    }
  }
}

// With p's stone added on vacant x, a stone of each of a free pair of
// groups, as [p's, opponent's], or null if no group is free.
function freePair(s, x, p) {
  const { board, cells, parent, edge } = s;
  const n = cells.length, q = other(p);
  const theirs = [];            // the roots of the opponent's groups off the edge
  for (let c = 0; c < n; c++) if (cells[c] === q && parent[c] === c && !edge[c]) theirs.push(c);
  if (!theirs.length) return null;
  const mine = new Map();       // p's groups off the edge: root -> stones
  // The groups x joins become one, listed under x.
  const joined = new Set();
  let joinedEdge = board.rim[x];
  for (const c of board.neighbours[x]) {
    if (cells[c] !== p) continue;
    const r = rootOf(parent, c);
    joined.add(r);
    if (edge[r]) joinedEdge = 1;
  }
  if (!joinedEdge) mine.set(x, [x]);
  for (let c = 0; c < n; c++) {
    if (cells[c] !== p) continue;
    const r = rootOf(parent, c);
    const key = joined.has(r) ? x : r;
    if (key === x ? joinedEdge : edge[r]) continue;
    if (mine.has(key)) mine.get(key).push(c);
    else mine.set(key, [c]);
  }
  const near = new Uint8Array(n);
  let stamp = 0;
  for (const [key, group] of mine) {
    markNear(board, near, group, ++stamp);
    const blocked = new Set();
    for (let c = 0; c < n; c++) if (cells[c] === q && near[c] === stamp) blocked.add(rootOf(parent, c));
    const free = theirs.find((r) => !blocked.has(r));
    if (free !== undefined) return [key, free];
  }
  return null;
}

// Does vacant x touch p's group of the known free pair?
function touchesFree(s, x, p) {
  const { board, cells, parent, free } = s;
  const root = rootOf(parent, free[p]);
  for (const n of board.neighbours[x]) if (cells[n] === p && rootOf(parent, n) === root) return true;
  return false;
}

// May p place on vacant x?
function legal(s, x, p) {
  if (!s.placed) return !s.board.rim[x];
  if (s.free[p] >= 0 && !touchesFree(s, x, p)) return true;
  return freePair(s, x, p) !== null;
}

function legalCells(s, p) {
  const out = [];
  if (s.winner !== null) return out;
  for (let x = 0; x < s.cells.length; x++) if (!s.cells[x] && legal(s, x, p)) out.push(x);
  return out;
}

// ---- play -------------------------------------------------------------------

// Places the mover's stone on x (legal); true if it wins.
function play(s, x) {
  const { board, cells, parent, edge } = s, p = s.turn;
  if (s.placed && (s.free[p] < 0 || touchesFree(s, x, p))) {
    const pair = freePair(s, x, p);
    s.free[p] = pair[0];
    s.free[other(p)] = pair[1];
  }
  cells[x] = p;
  parent[x] = x;
  edge[x] = board.rim[x];
  for (const n of board.neighbours[x]) {
    if (cells[n] !== p) continue;
    const r = find(parent, n);
    if (r === x) continue;
    parent[r] = x;
    edge[x] |= edge[r];
  }
  s.placed++;
  s.last = x;
  s.turn = other(p);
  if (closesLoop(board, cells, x, p)) s.winner = p;
  return s.winner !== null;
}

// p's winning placements.
function winningCells(s, p) {
  const { board, cells } = s, out = [];
  for (let x = 0; x < cells.length; x++) {
    if (cells[x]) continue;
    cells[x] = p;
    const wins = closesLoop(board, cells, x, p);
    cells[x] = 0;
    if (wins && legal(s, x, p)) out.push(x);
  }
  return out;
}

// Places stones at random until one closes a loop; returns the winner.
function playout(s, rng) {
  if (s.winner !== null) return s.winner;
  const { board, cells } = s;
  const vacant = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) vacant.push(id);
  let reply = -1;
  for (;;) {
    const p = s.turn;
    let x = reply >= 0 && legal(s, reply, p) ? reply : -1;
    // Draw cells in random order, dropping those filled by a reply; the
    // illegal ones are set aside at the front for this turn only.
    for (let from = 0; x < 0;) {
      const k = from + Math.floor(rng() * (vacant.length - from));
      const c = vacant[k];
      if (cells[c]) {
        vacant[k] = vacant[vacant.length - 1];
        vacant.pop();
      } else if (legal(s, c, p)) {
        x = c;
      } else {
        vacant[k] = vacant[from];
        vacant[from++] = c;
      }
    }
    if (play(s, x)) return p;
    reply = bridgeReply(board.ring, cells, x, p, rng);
  }
}

// ---- the winning loop -------------------------------------------------------

// The stones of a loop the last stone closed: the group's stones round the
// enclosed region, less any the region stays enclosed without.
function winningLoop(s) {
  if (!s.winner) return [];
  const { board, cells } = s, p = s.winner;
  const region = loopRegion(board, cells, s.last, p);
  const root = rootOf(s.parent, s.last);
  const wall = new Set();
  for (const c of region) for (const n of board.neighbours[c]) if (cells[n] === p && rootOf(s.parent, n) === root) wall.add(n);
  const holds = () => {
    const seen = new Set([region[0]]);
    for (const c of seen) {
      if (board.rim[c]) return false;
      for (const n of board.neighbours[c]) if (!wall.has(n)) seen.add(n);
    }
    return true;
  };
  for (const c of [...wall]) {
    wall.delete(c);
    if (!holds()) wall.add(c);
  }
  return [...wall];
}

// ---- game -------------------------------------------------------------------

export default withSwap({
  id: "stibro",
  title: "Stibro",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 7 },
  },
  placementAid: true,
  markerAid: "Barred cells",
  markerAidDefault: "on",

  createBoard: cachedBoards((o) => `${o.size}`, ({ size }) => buildBoard(size)),
  initialState(board) {
    const n = board.size;
    return {
      board,
      cells: new Uint8Array(n),
      parent: new Int16Array(n),      // union-find over the stones
      edge: new Uint8Array(n),        // at each root: 1 if the group touches the edge
      free: [-1, -1, -1],             // by player, a stone of a free pair of groups (-1: none yet)
      turn: BLACK,
      placed: 0,
      last: -1,
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), parent: s.parent.slice(), edge: s.edge.slice(), free: s.free.slice() };
  },
  toMove: (s) => s.turn,
  legalMoves: (s) => legalCells(s, s.turn).map((id) => s.board.moves[id]),
  applyMove(s, [x]) {
    play(s, x);
    return null;
  },
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  // Offered with one stone on the board, before there is a free pair.
  swapColours: swapStones,
  playout,
  aiMove(s) {
    if (s.winner !== null) return null;
    const wins = winningCells(s, s.turn);
    if (wins.length) return s.board.moves[wins[0]];
    const blocks = winningCells(s, other(s.turn));
    return blocks.length === 1 && legal(s, blocks[0], s.turn) ? s.board.moves[blocks[0]] : null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  markers(s) {
    const out = winningLoop(s).map((id) => ({ id, kind: "dot", color: LOOP_DOT }));
    if (s.last >= 0) out.push({ id: s.last, kind: "ring" });
    return out;
  },
  // The empty cells the player to move may not play on.
  aidMarkers(s) {
    if (s.winner !== null) return [];
    const open = new Set(legalCells(s, s.turn));
    return s.board.cells.filter(({ id }) => !s.cells[id] && !open.has(id)).map(({ id }) => ({ id, kind: "tint", color: BARRED }));
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    if (!s.placed) return `${name} places a stone off the edge.`;
    const barred = legalCells(s, s.turn).length < s.cells.length - s.placed;
    return barred ? `${name} places a stone, keeping a free group.` : `${name} places a stone.`;
  },
  outcomeLines: (s) => [`${PLAYERS[s.winner].name} made a loop.`],
});

export const internals = { BLACK, WHITE, buildBoard, legal, legalCells, freePair, play, winningCells, winningLoop };
