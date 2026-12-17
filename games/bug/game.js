// Bug (Nick Bentley, 2017): bugs of the same shape eat each other, and the
// first player who cannot place a stone wins. Pure: no DOM.
//
// The board is a hexagon of hexagons (common/board/hex.js). A bug is a
// group of connected stones of one color; its size is its stone count, and
// two bugs have the same shape if one can be turned and reflected onto the
// other.
//
// A turn is one or more plies by the same player, each a placement [cell]:
//   1. Grow: place a stone on an empty cell, starting a new bug or growing
//      one of yours by one stone. It may not touch two of your bugs (no
//      merging), and a bug may not grow larger than the largest bug on the
//      board (of either color) before the placement.
//   2. Eat: if any of your bugs touches enemy bugs of its own shape, it must
//      eat them, and then grow by exactly one stone (a bonus grow) on an
//      empty cell next to it, which may be a cell just eaten. The bonus stone
//      may not touch another of your bugs; a bug with no such cell does not
//      eat. Each eat is a ply: the bonus cell names the bug that eats (no
//      cell can serve two, since it would merge them), and that bug eats
//      every enemy bug of its shape it touches. Eats repeat, in the order the
//      player chooses, until none is left; each removes enemy stones, so the
//      chain ends.
// Black's first turn is a lone placement (there is nothing to eat).
//
// End: the player to move who has no legal grow wins.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const SIZES = [3, 4, 5, 6];
const EDIBLE = "#e0412f";

function buildBoard({ size }) {
  const board = hexHexBoard(size);
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The bugs: label[id] is the index of the bug on id (-1 for empty), and each
// bug lists its owner and stones.
function analyze(board, cells) {
  const label = new Int16Array(board.size).fill(-1);
  const bugs = [];
  const stack = [];
  for (let id = 0; id < board.size; id++) {
    if (!cells[id] || label[id] >= 0) continue;
    const p = cells[id], k = bugs.length, ids = [id];
    label[id] = k;
    stack.push(id);
    while (stack.length) {
      const c = stack.pop();
      for (const n of board.neighbours[c]) {
        if (cells[n] === p && label[n] < 0) { label[n] = k; ids.push(n); stack.push(n); }
      }
    }
    bugs.push({ owner: p, ids, shape: null });
  }
  return { label, bugs };
}

const largestBug = (a) => a.bugs.reduce((m, b) => Math.max(m, b.ids.length), 0);

// A bug's shape up to turning and reflection: its cells under each of the
// hexagon's 12 symmetries, moved to the origin, sorted and written out; the
// least of these strings.
function shapeOf(board, bug) {
  if (bug.shape !== null) return bug.shape;
  let pts = bug.ids.map((id) => [board.cells[id].coord.q, board.cells[id].coord.r]);
  let best = null;
  for (let mirror = 0; mirror < 2; mirror++) {
    for (let turn = 0; turn < 6; turn++) {
      let mq = Infinity, mr = Infinity;
      for (const [q, r] of pts) { if (q < mq) mq = q; if (r < mr) mr = r; }
      const key = pts.map(([q, r]) => (q - mq) * 256 + (r - mr)).sort((x, y) => x - y).join(",");
      if (best === null || key < best) best = key;
      pts = pts.map(([q, r]) => [-r, q + r]);   // turn 60 degrees
    }
    pts = pts.map(([q, r]) => [r, q]);           // reflect
  }
  bug.shape = best;
  return best;
}

// The empty cells where player p may grow: touching at most one of p's bugs,
// and that one smaller than the largest bug on the board.
function growCells(board, cells, p, a) {
  const largest = largestBug(a);
  const out = [];
  for (let id = 0; id < board.size; id++) {
    if (cells[id]) continue;
    let own = -1, ok = true;
    for (const n of board.neighbours[id]) {
      if (cells[n] !== p) continue;
      if (own < 0) own = a.label[n];
      else if (own !== a.label[n]) { ok = false; break; }
    }
    if (ok && (own < 0 || a.bugs[own].ids.length < largest)) out.push(id);
  }
  return out;
}

// The eats player p must make: for each of p's bugs that touches enemy bugs
// of its own shape and has a cell to grow into once they are gone,
// { bug, eaten: stone ids, cells: bonus cells }.
function findEats(board, cells, p, a) {
  const out = [];
  const freed = new Uint8Array(board.size);
  for (let k = 0; k < a.bugs.length; k++) {
    const bug = a.bugs[k];
    if (bug.owner !== p) continue;
    const touched = new Set();
    for (const c of bug.ids) for (const n of board.neighbours[c]) if (cells[n] && cells[n] !== p) touched.add(a.label[n]);
    const eaten = [];
    for (const e of touched) {
      const prey = a.bugs[e];
      if (prey.ids.length === bug.ids.length && shapeOf(board, prey) === shapeOf(board, bug)) eaten.push(...prey.ids);
    }
    if (!eaten.length) continue;
    for (const id of eaten) freed[id] = 1;
    const bonus = [];
    for (const c of bug.ids) {
      for (const n of board.neighbours[c]) {
        if ((cells[n] && !freed[n]) || bonus.includes(n)) continue;
        if (board.neighbours[n].every((m) => cells[m] !== p || a.label[m] === k)) bonus.push(n);
      }
    }
    for (const id of eaten) freed[id] = 0;
    if (bonus.length) out.push({ bug: k, eaten, cells: bonus });
  }
  return out;
}

// After a ply: go on eating, or pass the turn (and end the game if the next
// player cannot grow).
function settle(s) {
  const a = analyze(s.board, s.cells);
  const eats = findEats(s.board, s.cells, s.turn, a);
  if (eats.length) {
    s.phase = "eat";
    s.eats = eats;
    s.options = [...new Set(eats.flatMap((e) => e.cells))];
    return;
  }
  s.turn = 3 - s.turn;
  s.phase = "grow";
  s.eats = null;
  s.options = growCells(s.board, s.cells, s.turn, a);
  if (!s.options.length) s.winner = s.turn;
}

function apply(s, move) {
  const id = move[0];
  let eaten = [];
  if (s.phase === "grow") {
    s.last = { placed: [id], eaten: [] };
  } else {
    eaten = s.eats.find((e) => e.cells.includes(id)).eaten;
    for (const e of eaten) s.cells[e] = 0;
    s.last = { placed: [...s.last.placed, id], eaten: [...s.last.eaten, ...eaten] };
  }
  s.cells[id] = s.turn;
  settle(s);
  return { eaten: eaten.length };
}

const name = (p) => PLAYERS[p].name;

const game = {
  id: "bug",
  title: "Bug",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: SIZES, default: 3 },
  },

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: BLACK,
      phase: "grow",        // "grow", or "eat" while the mover has eats to make
      options: board.cells.map((c) => c.id),   // the cells the next ply may use
      eats: null,           // in "eat": findEats()'s list
      last: null,           // this or the last turn: { placed, eaten }
      winner: 0,
    };
  },
  // options, eats and last are replaced, never changed in place.
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner) return [];
    return s.options.map((id) => s.board.moves[id]);
  },
  applyMove: apply,
  outcome(s) {
    return s.winner ? { winner: s.winner } : null;
  },

  playout(s, rng) {
    while (!s.winner) apply(s, [s.options[Math.floor(rng() * s.options.length)]]);
    return s.winner;
  },

  pieceLabels: "Bug sizes",
  pieceLabelsDefault: "off",
  piecesOf(s) {
    const a = analyze(s.board, s.cells);
    const out = [];
    for (const bug of a.bugs) for (const id of bug.ids) out.push({ id, player: bug.owner, label: String(bug.ids.length) });
    return out;
  },
  // Rings on this turn's (or the last turn's) stones, dots where stones were
  // eaten, red rings on the bugs the mover must eat and targets where the
  // eating bugs may grow.
  markers(s) {
    const out = [];
    if (s.last) {
      for (const id of s.last.placed) if (s.cells[id]) out.push({ id, kind: "ring" });
      for (const id of s.last.eaten) if (!s.cells[id]) out.push({ id, kind: "dot" });
    }
    if (s.phase === "eat" && !s.winner) {
      for (const id of new Set(s.eats.flatMap((e) => e.eaten))) out.push({ id, kind: "ring", color: EDIBLE, size: 0.7 });
      for (const id of s.options) out.push({ id, kind: "target" });
    }
    return out;
  },
  markerAid: "Placements",
  aidMarkers(s) {
    if (s.winner || s.phase === "eat") return [];
    return s.options.map((id) => ({ id, kind: "target" }));
  },
  moveText(before, move, info) {
    if (before.phase !== "eat") return null;
    return `${before.board.cells[move[0]].tags.name} (eats ${info.eaten})`;
  },
  turnHint(s) {
    if (s.winner) return "";
    const p = name(s.turn);
    if (s.phase === "eat") {
      return `${p}: your bugs must eat the enemy bugs ringed in red. Place a stone at a target to grow the bug beside it, which eats the bugs of its shape it touches.`;
    }
    const largest = largestBug(analyze(s.board, s.cells));
    if (!largest) return `${p}: place a stone on any cell.`;
    return `${p}: start a new bug, or grow one of yours to at most ${largest} stones without merging bugs.`;
  },
  scoreSummary(s, player) {
    const cells = player === s.turn && s.phase === "grow" ? s.options
      : growCells(s.board, s.cells, player, analyze(s.board, s.cells));
    return { main: cells.length, sub: name(player), title: `Cells where ${name(player)} could place a stone now; you win when you have none on your turn` };
  },
  outcomeLines(s) {
    return [`${name(s.winner)} has no cell to place a stone, and wins.`];
  },
};

export default game;

export const internals = { analyze, shapeOf, growCells, findEats };
