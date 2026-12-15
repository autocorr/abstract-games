// Scaffold (Andrew Lannan, 2022): a connection game on the points of a
// square Go-style board, with orthogonal connection only. Pure: no DOM.
//
// Black connects the N and S edges, White the W and E edges (corner points
// lie on both). On your turn you place a stone, then keep placing stones on
// empty points orthogonally adjacent to two or more of your groups until
// there is none.
//
// Such a point can only arise next to the group holding this turn's stones
// (the opponent's stones never split a group, and the previous turn ended
// with none), so every fill joins that group, and a win is checked from the
// first stone alone. Which fills are made can depend on their order: filling
// a point that joins groups A, B and C removes a point that touched only A
// and B, while filling that point first leaves the other one to fill. A move
// is therefore the whole sequence [placed, fill, fill, ...]. Orders that end
// with the same stones are one move, listed once in its lowest order, so
// clicking the placement plays the turn outright unless a choice remains.
//
// Swap (pie rule, common/swap.js): on White's first turn White may instead
// swap: Black's stone is reflected across the a1 diagonal (N-S edges become
// W-E) and turns white, and Black moves next. This is the same game as the
// players trading colours.

import { squareBoard, starPoints } from "../../common/board/square.js";
import { goalMasks, connectsSides } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: { ...BLACK_PLAYER, sides: ["N", "S"] },
  [WHITE]: { ...WHITE_PLAYER, sides: ["W", "E"] },
};

const SIZES = [9, 11, 13, 15, 17, 19, 21, 23, 25];

function buildBoard(n) {
  const board = squareBoard({ cols: n, style: "points", stars: starPoints(n) });
  board.goal = goalMasks(board, PLAYERS);
  // One shared array per single-stone move, which keeps the AI's tree small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  // Edge bits for playouts: Black's N|S = 3, White's W|E = 12.
  board.edgeBits = Uint8Array.from(board.cells, ({ tags: { edges } }) =>
    (edges.includes("N") ? 1 : 0) | (edges.includes("S") ? 2 : 0) | (edges.includes("W") ? 4 : 0) | (edges.includes("E") ? 8 : 0));
  return board;
}

// Group labels of player p's stones: label[id] >= 0 for p's stones, else -1.
function groupLabels(board, cells, p) {
  const label = new Int32Array(cells.length).fill(-1);
  let next = 0;
  const stack = [];
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== p || label[start] >= 0) continue;
    label[start] = next;
    stack.push(start);
    while (stack.length) {
      const id = stack.pop();
      for (const n of board.neighbours[id]) {
        if (cells[n] === p && label[n] < 0) { label[n] = next; stack.push(n); }
      }
    }
    next++;
  }
  return label;
}

// The empty points next to two or more of p's groups once the stones of
// `placed` (empty in cells) are p's: all next to the placed stones. Sorted.
function fillPoints(board, cells, p, label, placed) {
  const parent = new Map();
  const find = (x) => {
    while (parent.has(x)) x = parent.get(x);
    return x;
  };
  // A placed point's key is ~id (negative), an existing stone's its label.
  const isPlaced = (id) => placed.includes(id);
  const keyOf = (id) => (isPlaced(id) ? ~id : cells[id] === p ? label[id] : null);
  for (const id of placed) {
    for (const n of board.neighbours[id]) {
      const k = keyOf(n);
      if (k === null) continue;
      const a = find(~id), b = find(k);
      if (a !== b) parent.set(a, b);
    }
  }
  const out = [];
  for (const id of placed) {
    for (const y of board.neighbours[id]) {
      if (cells[y] || isPlaced(y) || out.includes(y)) continue;
      let first = null;
      for (const n of board.neighbours[y]) {
        const k = keyOf(n);
        if (k === null) continue;
        const r = find(k);
        if (first === null) first = r;
        else if (r !== first) { out.push(y); break; }
      }
    }
  }
  return out.sort((a, b) => a - b);
}

// Every move starting with a placement on `id`: the fill sequences, one per
// set of stones they end with, each in its lowest order.
function movesFrom(board, cells, p, label, id) {
  const out = [];
  const seen = new Set();
  const go = (seq) => {
    const fills = fillPoints(board, cells, p, label, seq);
    if (!fills.length) { out.push(seq.length === 1 ? board.moves[seq[0]] : seq); return; }
    for (const y of fills) {
      const next = [...seq, y];
      const key = next.slice(1).sort((a, b) => a - b).join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      go(next);
    }
  };
  go([id]);
  return out;
}

const game = {
  id: "scaffold",
  title: "Scaffold",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 19, testDefault: true },
  },
  placementAid: true,   // Setup offers Confirm moves (off by default)
  stoneSequences: true, // a fill choice plays the rest of a forced move at once

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board) {
    // last: the cells of the last move ([] before any).
    return { board, cells: new Uint8Array(board.size), turn: BLACK, last: [], winner: null };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const { board, cells, turn } = s;
    const label = groupLabels(board, cells, turn);
    const out = [];
    for (let id = 0; id < cells.length; id++) if (!cells[id]) out.push(...movesFrom(board, cells, turn, label, id));
    return out;
  },
  applyMove(s, move) {
    for (const id of move) s.cells[id] = s.turn;
    s.last = move;
    if (connectsSides(s.board, s.cells, move[0], s.board.goal[s.turn])) s.winner = s.turn;
    else if (!s.cells.includes(0)) s.winner = 0;   // never happens: Scaffold has no draws
    s.turn = 3 - s.turn;
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  swapColours(s) {
    const { board } = s;
    const mirror = (id) => board.at(board.cells[id].coord.row, board.cells[id].coord.col);
    const cells = new Uint8Array(s.cells.length);
    for (let id = 0; id < cells.length; id++) if (s.cells[id]) cells[mirror(id)] = 3 - s.cells[id];
    s.cells = cells;
    s.last = s.last.map(mirror);
    s.turn = 3 - s.turn;
  },

  // Random playout over a union-find of the stones, each root holding the
  // edges its group touches; fills are made in random order. Leaves the
  // final position in s for RAVE.
  playout(s, rng) {
    const { board, cells } = s;
    const nb = board.neighbours, size = cells.length;
    const parent = new Int32Array(size), edges = board.edgeBits.slice();
    const find = (x) => {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
      return x;
    };
    const join = (a, b) => {
      a = find(a); b = find(b);
      if (a !== b) { parent[a] = b; edges[b] |= edges[a]; }
    };
    const empties = [], pos = new Int32Array(size).fill(-1);
    for (let id = 0; id < size; id++) {
      parent[id] = id;
      if (!cells[id]) { pos[id] = empties.length; empties.push(id); }
    }
    for (let id = 0; id < size; id++) {
      if (cells[id]) for (const n of nb[id]) if (n < id && cells[n] === cells[id]) join(id, n);
    }
    const place = (id, p) => {
      cells[id] = p;
      const i = pos[id], last = empties.pop();
      if (last !== id) { empties[i] = last; pos[last] = i; }
      for (const n of nb[id]) if (cells[n] === p) join(id, n);
    };
    // Whether empty y touches two or more of p's groups.
    const fillable = (y, p) => {
      let first = -1;
      for (const n of nb[y]) {
        if (cells[n] !== p) continue;
        const r = find(n);
        if (first < 0) first = r;
        else if (r !== first) return true;
      }
      return false;
    };
    const frontier = [], fills = [];
    let p = s.turn, winner = null;
    while (empties.length) {
      const id = empties[Math.floor(rng() * empties.length)];
      place(id, p);
      frontier.length = 0;
      frontier.push(...nb[id]);
      for (;;) {
        fills.length = 0;
        for (const y of frontier) if (!cells[y] && !fills.includes(y) && fillable(y, p)) fills.push(y);
        if (!fills.length) break;
        const y = fills[Math.floor(rng() * fills.length)];
        place(y, p);
        frontier.push(...nb[y]);
      }
      const goal = p === BLACK ? 3 : 12;
      if ((edges[find(id)] & goal) === goal) { winner = p; break; }
      p = 3 - p;
    }
    s.winner = winner ?? 0;
    s.turn = 3 - p;
    return s.winner;
  },
  // Take an immediate win.
  aiMove(s) {
    if (s.winner !== null) return null;
    for (const move of this.legalMoves(s)) {
      if (move === "swap") continue;
      const t = this.clone(s);
      this.applyMove(t, move);
      if (t.winner === s.turn) return move;
    }
    return null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  // Log text: the placement, then any fills.
  moveText(s, move) {
    if (!Array.isArray(move)) return null;
    const name = (id) => s.board.cells[id].tags.name;
    const [first, ...fills] = move;
    return fills.length ? `${name(first)} + ${fills.map(name).join(", ")}` : name(first);
  },
  // Ring on the placed stone, dots on the fills.
  markers(s) {
    return s.last.map((id, i) => ({ id, kind: i ? "dot" : "ring" }));
  },
  turnHint(s) {
    return s.winner === null ? `${PLAYERS[s.turn].name} to play.` : "";
  },
  scoreSummary(s, player) {
    const sides = player === BLACK ? "top and bottom" : "left and right";
    return { sub: PLAYERS[player].name, title: `${PLAYERS[player].name} connects the ${sides} edges` };
  },
  // Goal bars just outside the outer lines: Black top and bottom, White
  // left and right.
  boardDecor(board) {
    const n = board.cols - 1, o = -0.32, f = n + 0.32;
    return [
      { segments: [[[0, o], [n, o]], [[0, f], [n, f]]], stroke: PLAYERS[BLACK].fill, halo: "#000000", width: 0.14 },
      { segments: [[[o, 0], [o, n]], [[f, 0], [f, n]]], stroke: PLAYERS[WHITE].fill, halo: "#0e0f13", width: 0.14 },
    ];
  },
};

export default withSwap(game);
