// Fabrik: Dieter Stein's "worker placement" abstract. Make four in a row
// on a stone that two shared workers both see. Pure: no DOM.
//
// Rules as on spielstein.com (last edit December 2018). Board: 11x11
// points, drawn as a Go board. Two neutral red workers. Black places the
// first worker ([cell]) on any point, White the second on any other, and
// then Black either places the first stone or lets White place it first
// ("yield"). The first stone is placed without moving a worker, as in
// Urbino, from which Fabrik derives (the rules leave this open).
//
// A turn after that is one or two plies: optionally move a worker ([from,
// to], onto any other empty point, provided a stone can then be placed),
// then place a stone of your color ([cell]) on an empty point both workers
// see. A worker sees along its row, column and diagonals over empty
// points, up to the first stone or the other worker. (Two workers in one
// line with only empty points between them both see those points, so the
// rules' special case needs no code of its own.)
//
// Four or more of your stones in a row, orthogonally or diagonally, win at
// once. A player who cannot place a stone, even after moving a worker,
// loses. Every placement fills a point, so the game always ends this way
// or with a row: there are no draws.
//
// AI: MCTS. Playouts take a winning point when one can be reached (as it
// is, or by moving one worker), else block a point where the opponent
// would make four if it is a spot the mover can place on now, else keep
// the workers or move one at random, as Urbino's playouts do.

import { squareBoard, starPoints } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const N = 11, SIZE = N * N, ROW = 4;
const YIELD = "yield";

const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const WORKER = { fill: "#d2453b", mark: "#ffffff" };
const LOT = "rgba(210, 69, 59, 0.85)";

function buildBoard() {
  const board = squareBoard({ cols: N, style: "points", stars: starPoints(N) });
  // RAYS[id][d]: the points from `id` outward in king direction d; d and
  // d + 4 are opposite. COL, ROWS: each point's coordinates.
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  board.rays = board.cells.map(({ coord: { col, row } }) => dirs.map(([dc, dr]) => {
    const out = [];
    for (let k = 1; ; k++) {
      const id = board.at(col + k * dc, row + k * dr);
      if (id < 0) break;
      out.push(id);
    }
    return out;
  }));
  // One shared array per placement, which keeps the AI's tree small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// ---- sight ---------------------------------------------------------------

// The lots: empty points both workers `a` and `b` see. Sight stops at
// stones and at the other worker.
const seen = new Int32Array(SIZE);
let stamp = 0;
function lots(board, cells, a, b, out = []) {
  stamp++;
  for (const ray of board.rays[a]) {
    for (const id of ray) {
      if (cells[id] || id === b) break;
      seen[id] = stamp;
    }
  }
  for (const ray of board.rays[b]) {
    for (const id of ray) {
      if (cells[id] || id === a) break;
      if (seen[id] === stamp) out.push(id);
    }
  }
  return out;
}

// Whether workers on `a` and `b` see any lot at all.
function anyLot(board, cells, a, b) {
  stamp++;
  for (const ray of board.rays[a]) {
    for (const id of ray) {
      if (cells[id] || id === b) break;
      seen[id] = stamp;
    }
  }
  for (const ray of board.rays[b]) {
    for (const id of ray) {
      if (cells[id] || id === a) break;
      if (seen[id] === stamp) return true;
    }
  }
  return false;
}

// Whether a worker on `from` sees the empty point `to`, with points `x` and
// `y` (workers; -1 for none) blocking sight as stones do.
function sees(board, cells, from, to, x, y) {
  for (const ray of board.rays[from]) {
    if (!ray.includes(to)) continue;
    for (const id of ray) {
      if (id === to) return true;
      if (cells[id] || id === x || id === y) return false;
    }
  }
  return false;
}

// How `p`'s stone can reach the empty point `w` this turn: [] if both
// workers see it now, [from, to] if after that worker move, null if not at
// all. A worker may move onto any empty point in sight of `w` from which
// the other worker's sight of it stays clear.
function reach(s, w) {
  const { board, cells } = s;
  const [a, b] = s.work;
  const seenA = sees(board, cells, a, w, b, -1), seenB = sees(board, cells, b, w, a, -1);
  if (seenA && seenB) return [];
  if (s.first || s.step) return null;
  for (const [mover, stay, stays] of [[a, b, seenB], [b, a, seenA]]) {
    // The mover's old point empties, which can only open the other's sight.
    if (!stays && !sees(board, cells, stay, w, -1, -1)) continue;
    for (const ray of board.rays[w]) {
      for (const x of ray) {
        if (cells[x] || x === stay) break;
        if (x !== mover && sees(board, cells, stay, w, x, -1)) return [mover, x];
      }
    }
  }
  return null;
}

// ---- rows ----------------------------------------------------------------

// The longest row of `p`'s stones through `id` (as if `p` stood there), as
// its points in line order.
function longestRow(board, cells, id, p) {
  let best = [id];
  for (let d = 0; d < 4; d++) {
    const back = [], fwd = [];
    for (const x of board.rays[id][d + 4]) { if (cells[x] !== p) break; back.push(x); }
    for (const x of board.rays[id][d]) { if (cells[x] !== p) break; fwd.push(x); }
    if (back.length + fwd.length + 1 > best.length) best = [...back.reverse(), id, ...fwd];
  }
  return best;
}

// The empty points where a stone of `p` would make four in a row.
function winningPoints(s, p) {
  const out = [];
  for (let id = 0; id < SIZE; id++) {
    if (s.cells[id] || s.work.includes(id)) continue;
    if (longestRow(s.board, s.cells, id, p).length >= ROW) out.push(id);
  }
  return out;
}

// ---- moves ---------------------------------------------------------------

// The worker moves [from, to] after which a stone can be placed.
function workerMoves(s, out = []) {
  const { board, cells } = s;
  const [a, b] = s.work;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] || id === a || id === b) continue;
    if (anyLot(board, cells, id, b)) out.push([a, id]);
    if (anyLot(board, cells, a, id)) out.push([b, id]);
  }
  return out;
}

// Whether the player to move has a move at all.
function canMove(s) {
  const { board, cells } = s;
  const [a, b] = s.work;
  if (anyLot(board, cells, a, b)) return true;
  if (s.first) return s.turn === BLACK && !s.yielded;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] || id === a || id === b) continue;
    if (anyLot(board, cells, id, b) || anyLot(board, cells, a, id)) return true;
  }
  return false;
}

function generateMoves(s) {
  if (s.over) return [];
  const { board } = s;
  if (s.work[1] < 0) return board.moves.filter((m) => m[0] !== s.work[0]);
  const out = lots(board, s.cells, s.work[0], s.work[1]).map((id) => board.moves[id]);
  if (s.step === 0 && !s.first) workerMoves(s, out);
  if (s.first && s.turn === BLACK && !s.yielded) out.push(YIELD);
  return out;
}

// ---- playing moves -------------------------------------------------------

// The legal moves of positions, once generated (play clears them).
const MOVES = new WeakMap();

// Hand the turn to the opponent, who loses at once without a move.
function pass(s) {
  s.turn = other(s.turn);
  s.step = 0;
  if (!canMove(s)) {
    s.over = true;
    s.winner = other(s.turn);
    s.reason = "stuck";
  }
}

function play(s, move) {
  MOVES.delete(s);
  const p = s.turn;
  if (move === YIELD) {
    s.yielded = true;
    s.last = null;
    pass(s);
    return {};
  }
  if (s.work[1] < 0) {
    const k = s.work[0] < 0 ? 0 : 1;
    s.work[k] = move[0];
    s.last = { placed: -1, from: -1, to: move[0] };
    if (k === 1) s.first = true;
    s.turn = other(p);
    return {};
  }
  if (move.length === 2) {
    const [from, to] = move;
    s.work[s.work[0] === from ? 0 : 1] = to;
    s.step = 1;
    s.last = { placed: -1, from, to };
    return {};
  }
  const id = move[0];
  s.cells[id] = p;
  s.last = s.step === 1 ? { ...s.last, placed: id } : { placed: id, from: -1, to: -1 };
  s.first = false;
  const row = longestRow(s.board, s.cells, id, p);
  if (row.length >= ROW) {
    s.over = true;
    s.winner = p;
    s.reason = "row";
    s.row = row;
    return {};
  }
  pass(s);
  return {};
}

// A random playout, on `s` itself (see the header). Returns the winner.
function playout(s, rng) {
  const tmp = [];
  const pick = (list) => list[Math.floor(rng() * list.length)];
  while (!s.over) {
    if (s.work[1] < 0 || s.first) {
      const moves = generateMoves(s).filter((m) => m !== YIELD);
      play(s, pick(moves));
      continue;
    }
    const p = s.turn;
    // Win, or block the opponent's four where a stone can go now.
    let done = false;
    for (const w of winningPoints(s, p)) {
      const r = reach(s, w);
      if (!r) continue;
      if (r.length) play(s, r);
      play(s, s.board.moves[w]);
      done = true;
      break;
    }
    if (done) continue;
    const threats = winningPoints(s, other(p));
    if (threats.length) {
      const [a, b] = s.work;
      const block = threats.find((w) => sees(s.board, s.cells, a, w, b, -1) && sees(s.board, s.cells, b, w, a, -1));
      if (block !== undefined) { play(s, s.board.moves[block]); continue; }
    }
    // Keep the workers, or try random worker moves.
    const [a, b] = s.work;
    tmp.length = 0;
    const keep = s.step === 1 || rng() < 0.4;
    if (keep) lots(s.board, s.cells, a, b, tmp);
    for (let tries = 0; !tmp.length && tries < 12; tries++) {
      const id = Math.floor(rng() * SIZE);
      if (s.cells[id] || id === a || id === b) continue;
      const moveA = rng() < 0.5;
      const [na, nb] = moveA ? [id, b] : [a, id];
      lots(s.board, s.cells, na, nb, tmp);
      if (tmp.length) play(s, [moveA ? a : b, id]);
    }
    if (!tmp.length && s.step === 0) lots(s.board, s.cells, a, b, tmp);
    if (tmp.length) { play(s, s.board.moves[pick(tmp)]); continue; }
    play(s, pick(generateMoves(s)));
  }
  return s.winner;
}

// ---- the game ------------------------------------------------------------

const name = (s, id) => s.board.cells[id].tags.name;

const game = {
  id: "fabrik",
  title: "Fabrik",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  moveLabels: { [YIELD]: "White places first" },

  createBoard: cachedBoards(() => "", buildBoard),

  initialState(board) {
    return {
      board,
      cells: new Uint8Array(SIZE),
      work: [-1, -1],
      turn: BLACK,
      step: 0,          // 1 after moving a worker, before placing
      first: false,     // the first stone is still to come
      yielded: false,   // Black let White place first
      last: null,       // { placed, from, to } of the last turn, -1 for none
      over: false,
      winner: null,
      reason: null,     // "row" or "stuck"
      row: null,        // the winning row's points
    };
  },

  clone(s) {
    return { ...s, cells: s.cells.slice(), work: s.work.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    let moves = MOVES.get(s);
    if (!moves) MOVES.set(s, moves = generateMoves(s));
    return moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  playout,

  moveText(before, move) {
    if (typeof move === "string") return null;
    if (before.work[1] < 0) return `Worker ${name(before, move[0])}`;
    if (move.length === 2) return `${name(before, move[0])}–${name(before, move[1])}`;
    return name(before, move[0]);
  },

  turnHint(s) {
    const who = PLAYERS[s.turn].name;
    if (s.work[0] < 0) return `${who}: place the first worker.`;
    if (s.work[1] < 0) return `${who}: place the second worker.`;
    if (s.first && s.turn === BLACK && !s.yielded) return `${who}: place a stone, or let White place first.`;
    if (s.step === 1 || s.first) return `${who}: place a stone.`;
    if (!anyLot(s.board, s.cells, s.work[0], s.work[1])) return `${who}: the workers share no sight, so move one.`;
    return `${who}: move a worker, or place a stone.`;
  },

  piecesOf(s) {
    const out = [];
    for (let id = 0; id < SIZE; id++) if (s.cells[id]) out.push({ id, player: s.cells[id] });
    for (const id of s.work) {
      if (id >= 0) out.push({ id, player: null, ...WORKER, bar: { width: 0.62, height: 0.62 } });
    }
    return out;
  },

  // The last stone and the worker moved ringed, the winning row ringed
  // in red, and while the game is on, the lots as red dots.
  markers(s) {
    const out = [];
    if (s.last) {
      if (s.last.to >= 0 && s.work.includes(s.last.to)) out.push({ id: s.last.to, kind: "ring", color: WORKER.mark });
      if (s.last.placed >= 0 && !s.row) out.push({ id: s.last.placed, kind: "ring" });
    }
    if (s.row) for (const id of s.row) out.push({ id, kind: "ring", color: WORKER.fill, size: 0.6 });
    if (!s.over && s.work[1] >= 0) {
      for (const id of lots(s.board, s.cells, s.work[0], s.work[1])) out.push({ id, kind: "dot", color: LOT });
    }
    return out;
  },

  outcomeLines(s) {
    if (s.reason === "stuck") return [`${PLAYERS[other(s.winner)].name} could not place a stone.`];
    return [];
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, SIZE, YIELD, lots, anyLot, reach, longestRow, winningPoints, generateMoves, canMove };
