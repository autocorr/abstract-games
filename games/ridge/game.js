// Ridge, by Brian Svoboda: whittle a full board of stones down to one chain
// joining two opposite sides, and hold most of it. Pure: no DOM.
//
// The board is a square grid turned 45 degrees: diamonds at the points (x, y)
// with x + y even, 0 <= y <= 2n and 1 <= x <= 2n + 1, each adjacent to the
// four at (x +- 1, y +- 1). It starts full, a checkerboard of the diamonds,
// which here means rows of one color: black for even y, white for odd. Both
// colors have n (n + 1) stones, and a quarter turn swaps them.
//
// A move takes one of your stones onto an adjacent stone, which is removed.
// Some chain (of stones of either color) must still join top to bottom or
// left to right. You must take an enemy stone if you can; if not, you move
// onto a stone of your own (option "own": "free" lets you do so any time);
// if you cannot do that either, you pass. Every move removes a stone.
//
// The game ends when the one chain left joining two sides is a bare path, with
// no stone to spare. Most stones in that path, the ridge, wins.
//
// Why it always gets there: until then, some stone is not needed and has a
// neighbour, either a spare stone of the path or one attached to it. That
// stone can move, onto an enemy or a friend. (With captures alone, a clump of
// one color can stay attached for good.)
//
// Why there are no ties: a step always changes y by one and x by one. A bare
// path is a shortest one, so it goes from y = 0 to y = 2n, or x = 1 to
// x = 2n + 1, in an even number of steps: an odd number of stones.

import { makeBoard, gridName } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { randInt } from "../../common/rng.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const RIDGE_COLOR = "#e0702a";   // the ridge's cells, and dots on stones that cannot leave

function ridgeBoard(n) {
  const far = 2 * n, specs = [];
  for (let y = 0; y <= far; y++) {
    for (let x = 1; x <= far + 1; x++) {
      if ((x + y) % 2) continue;
      const edges = [];
      if (y === 0) edges.push("N");
      if (y === far) edges.push("S");
      if (x === 1) edges.push("W");
      if (x === far + 1) edges.push("E");
      specs.push({
        x, y,
        poly: [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]],
        coord: { col: x - 1, row: far - y },
        tags: { name: gridName(x - 1, far - y), dark: y % 2 === 0, edges },
      });
    }
  }
  const board = makeBoard(specs);
  // The two pairs of sides, as [first side's cells, is-on-second-side].
  const on = (side) => board.cells.filter((c) => c.tags.edges.includes(side)).map((c) => c.id);
  const mask = (side) => Uint8Array.from(board.cells, (c) => (c.tags.edges.includes(side) ? 1 : 0));
  board.spans = [[on("N"), mask("S")], [on("W"), mask("E")]];
  return board;
}

// A shortest chain of stones joining two opposite sides, leaving out the cell
// `skip` (-1 for none), as ids from side to side, or null if there is none.
function findChain(board, cells, skip) {
  for (const [starts, goal] of board.spans) {
    const from = new Int16Array(board.size).fill(-2);   // -2 unseen, -1 a start
    const queue = [];
    for (const id of starts) if (cells[id] && id !== skip) { from[id] = -1; queue.push(id); }
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (goal[id]) {
        const chain = [];
        for (let at = id; at >= 0; at = from[at]) chain.push(at);
        return chain;
      }
      for (const n of board.neighbours[id]) {
        if (cells[n] && n !== skip && from[n] === -2) { from[n] = id; queue.push(n); }
      }
    }
  }
  return null;
}

// s.chain is always some shortest chain found earlier and still whole, so a
// stone off it can leave freely, and only a stone on it needs a search.
const canLeave = (s, id) => !s.chain.includes(id) || findChain(s.board, s.cells, id) !== null;

// The stones every joining chain runs through, which cannot move.
const neededStones = (s) => s.chain.filter((id) => !canLeave(s, id));

// Whether the chain is all that is left of its group and has no spare stone.
function isRidge(s) {
  for (const id of s.chain) {
    for (const n of s.board.neighbours[id]) if (s.cells[n] && !s.chain.includes(n)) return false;
  }
  return !s.chain.some((id) => canLeave(s, id));
}

// Moves of the player to move onto stones of `target`.
function movesOnto(s, target) {
  const out = [];
  for (let id = 0; id < s.cells.length; id++) {
    if (s.cells[id] !== s.turn) continue;
    const onto = s.board.neighbours[id].filter((n) => s.cells[n] === target);
    if (onto.length && canLeave(s, id)) for (const n of onto) out.push([id, n]);
  }
  return out;
}

function generateMoves(s) {
  const captures = movesOnto(s, other(s.turn));
  if (captures.length && s.own !== "free") return captures;
  const all = captures.concat(movesOnto(s, s.turn));
  return all.length ? all : ["pass"];
}

function play(s, move) {
  s.moves = null;
  s.last = move;
  if (move !== "pass") {
    const [from, to] = move;
    s.cells[to] = s.turn;
    s.cells[from] = 0;
    if (s.chain.includes(from)) s.chain = findChain(s.board, s.cells, -1);
    if (isRidge(s)) {
      const black = s.chain.filter((id) => s.cells[id] === BLACK).length;
      s.winner = black > s.chain.length / 2 ? BLACK : WHITE;
    }
  }
  s.turn = other(s.turn);
  return {};
}

// A random move, as uniform as one of generateMoves but without testing every
// stone: draw a move, and drop it if its stone cannot leave.
function randomMove(s, rng) {
  const { cells, turn, board } = s;
  const captures = [], friendly = [];
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== turn) continue;
    for (const n of board.neighbours[id]) {
      if (cells[n]) (cells[n] === turn && s.own !== "free" ? friendly : captures).push([id, n]);
    }
  }
  for (const list of [captures, friendly]) {
    while (list.length) {
      const i = randInt(rng, list.length), move = list[i];
      if (canLeave(s, move[0])) return move;
      list[i] = list[list.length - 1];
      list.pop();
    }
  }
  return "pass";
}

const countOf = (s, ids, p) => ids.filter((id) => s.cells[id] === p).length;
const stones = (n) => `${n} ${n === 1 ? "stone" : "stones"}`;

const game = {
  id: "ridge",
  title: "Ridge",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: {
      label: "Board",
      choices: [4, 5, 6].map((n) => ({ value: n, label: `${2 * n * (n + 1)} cells` })),
      default: 5,
    },
    own: {
      label: "Move onto own stones",
      choices: [{ value: "stuck", label: "If you cannot capture" }, { value: "free", label: "Any time" }],
      default: "stuck",
    },
  },
  colorSchemes: {
    brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#d9b98f") },
    blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#b9c7ce") },
  },
  schemesInText: true,
  moveLabels: { pass: "Pass" },

  createBoard: cachedBoards((o) => o.size, (o) => ridgeBoard(o.size)),

  initialState(board, opts) {
    const s = {
      board,
      own: opts.own,
      cells: Uint8Array.from(board.cells, (c) => (c.tags.dark ? BLACK : WHITE)),
      turn: BLACK,
      chain: null,     // a chain joining two sides; the ridge once the game is over
      moves: null,     // cached legal moves
      last: null,      // the last move
      winner: null,
    };
    s.chain = findChain(board, s.cells, -1);
    return s;
  },

  // chain and moves are replaced, never changed in place, so copies share them.
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    if (s.winner !== null) return [];
    if (!s.moves) s.moves = generateMoves(s);
    return s.moves;
  },

  applyMove: play,

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  playout(s, rng) {
    while (s.winner === null) play(s, randomMove(s, rng));
    return s.winner;
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name, [move] = game.legalMoves(s);
    if (move === "pass") return `${name} cannot move and must pass.`;
    if (s.own !== "free" && s.cells[move[1]] === s.turn) return `${name} cannot capture: move onto a stone of your own.`;
    return `${name} to move.`;
  },

  markers(s) {
    const out = [];
    if (s.winner !== null) for (const id of s.chain) out.push({ id, kind: "tint", color: RIDGE_COLOR });
    if (Array.isArray(s.last)) {
      out.push({ id: s.last[0], kind: "tint" }, { id: s.last[1], kind: "ring" });
    }
    return out;
  },

  markerAid: "Stones that cannot leave",
  markerAidDefault: "on",
  aidMarkers(s) {
    return s.winner === null ? neededStones(s).map((id) => ({ id, kind: "dot", color: RIDGE_COLOR })) : [];
  },

  scoreSummary(s, player) {
    const all = s.cells.reduce((sum, v) => sum + (v === player), 0);
    if (s.winner === null) return { sub: stones(all), title: `${PLAYERS[player].name}'s stones on the board` };
    return { main: countOf(s, s.chain, player), sub: "in the ridge", title: `${PLAYERS[player].name}'s stones in the ridge` };
  },

  outcomeLines(s) {
    if (s.winner === null) return [];
    const mine = countOf(s, s.chain, s.winner);
    return [`${PLAYERS[s.winner].name} holds ${mine} of the ridge's ${s.chain.length} stones.`];
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, findChain, neededStones, isRidge, randomMove };
