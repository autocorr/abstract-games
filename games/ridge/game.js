// Ridge, by Brian Svoboda: whittle a full board of stones down to one chain
// joining two opposite sides, and hold most of it. Pure: no DOM.
//
// The board is a square grid turned 45 degrees: diamonds at the points (x, y)
// with x + y even, 0 <= y <= 2n and 1 <= x <= 2n + 1, each adjacent to the
// four at (x +- 1, y +- 1). It starts full, a checkerboard of the diamonds,
// which here means rows of one color: black for even y, white for odd. Both
// colors have n (n + 1) stones, and a quarter turn swaps them.
//
// A move takes one of your stones onto an adjacent enemy stone, which is
// removed. Some chain (of stones of either color) must still join top to
// bottom or left to right. If you cannot capture, you pass.
//
// Option reach "slide" (the default) lets the stone cross any number of vacant
// cells in a straight line to the stone it takes; "adjacent" does not.
//
// With adjacent captures, option cutoff "remove" clears stones of either color
// at the end of each turn once their group joins no two opposite sides.
// Captures there could never touch the ridge, only use up turns.
//
// The game ends when neither player can capture. The ridge is then a shortest
// chain joining two opposite sides, and most stones in it wins.
//
// Why there are no ties: a step always changes y by one and x by one, and a
// chain runs from y = 0 to y = 2n, or x = 1 to x = 2n + 1, so a shortest one
// has an odd number of stones. Shortest chains in the same direction hold the
// same stones of each color where they differ: a stone not needed at the end
// has only friends beside it, or a capture would still be possible. Two of
// equal length in different directions (or apart, one all black and one all
// white) can disagree, very rarely; then whoever captured last wins.
//
// Option score "bare" plays on instead until the ridge is all that is left of
// its group, with no stone to spare. A clump of one color could stay attached
// for good, so a player who cannot capture moves onto a stone of their own
// (own "free": any time), and passes only if they cannot do that either.
// Until the ridge is bare, some spare stone always has a neighbour to move
// onto. Sliding stones can reach a bare ridge from elsewhere and recolor it,
// so with them the game goes on until neither player can move.

import { makeBoard, gridName, components } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { randInt } from "../../common/rng.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const CUT_COLOR = "rgba(210, 69, 59, 0.5)";   // cells just cleared of cut-off stones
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
  // Per cell, the straight lines of cells out from it, nearest first; and the
  // same cut to the first cell, for stones that only step.
  const at = new Map(board.cells.map((c) => [`${c.x},${c.y}`, c.id]));
  board.lineCells = board.cells.map((c) => [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([dx, dy]) => {
    const line = [];
    for (let k = 1, id; (id = at.get(`${c.x + k * dx},${c.y + k * dy}`)) !== undefined; k++) line.push(id);
    return line;
  }).filter((line) => line.length));
  board.stepCells = board.lineCells.map((lines) => lines.map((line) => line.slice(0, 1)));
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

// A shortest chain joining two opposite sides, in either direction, with as
// many of player p's stones as such a chain can have.
function bestRoute(s, p) {
  const { board, cells } = s;
  let best = null, bestCount = 0;
  for (const [starts, goal] of board.spans) {
    const length = new Int16Array(board.size), count = new Int16Array(board.size);
    const from = new Int16Array(board.size).fill(-1);
    const queue = starts.filter((id) => cells[id]);
    for (const id of queue) { length[id] = 1; count[id] = cells[id] === p ? 1 : 0; }
    let end = -1;
    for (let i = 0; i < queue.length; i++) {   // in order of length
      const id = queue[i];
      if (goal[id] && (end < 0 || (length[id] === length[end] && count[id] > count[end]))) end = id;
      for (const n of board.neighbours[id]) {
        if (!cells[n] || (length[n] && length[n] !== length[id] + 1)) continue;
        const c = count[id] + (cells[n] === p ? 1 : 0);
        if (!length[n]) queue.push(n);
        else if (c <= count[n]) continue;
        length[n] = length[id] + 1;
        count[n] = c;
        from[n] = id;
      }
    }
    if (end < 0 || (best && (length[end] > best.length || (length[end] === best.length && count[end] <= bestCount)))) continue;
    best = [];
    bestCount = count[end];
    for (let at = end; at >= 0; at = from[at]) best.push(at);
  }
  return best;
}

const holdsMost = (s, ids, p) => countOf(s, ids, p) * 2 > ids.length;

// Shortest-path scoring, once neither player can capture: the ridge and the
// winner. `last` captured last, which decides if shortest chains disagree.
function scoreShortest(s, last) {
  const routes = { [BLACK]: bestRoute(s, BLACK), [WHITE]: bestRoute(s, WHITE) };
  const black = holdsMost(s, routes[BLACK], BLACK), white = holdsMost(s, routes[WHITE], WHITE);
  s.split = black && white;
  s.winner = s.split ? last : black ? BLACK : WHITE;
  s.chain = routes[s.winner];
}

// The stones a stone on `id` can reach: the first one along each line.
function reached(s, id) {
  const out = [];
  for (const line of (s.slide ? s.board.lineCells : s.board.stepCells)[id]) {
    for (const n of line) if (s.cells[n]) { out.push(n); break; }
  }
  return out;
}

// Whether player p can capture; with `friends`, or move onto their own stone.
function canCapture(s, p, friends = false) {
  for (let id = 0; id < s.cells.length; id++) {
    if (s.cells[id] === p && reached(s, id).some((n) => friends || s.cells[n] !== p) && canLeave(s, id)) return true;
  }
  return false;
}

// Moves of the player to move onto stones of `target`.
function movesOnto(s, target) {
  const out = [];
  for (let id = 0; id < s.cells.length; id++) {
    if (s.cells[id] !== s.turn) continue;
    const onto = reached(s, id).filter((n) => s.cells[n] === target);
    if (onto.length && canLeave(s, id)) for (const n of onto) out.push([id, n]);
  }
  return out;
}

function generateMoves(s) {
  const captures = movesOnto(s, other(s.turn));
  if (s.own === "never") return captures.length ? captures : ["pass"];
  if (captures.length && s.own !== "free") return captures;
  const all = captures.concat(movesOnto(s, s.turn));
  return all.length ? all : ["pass"];
}

// Take off the stones of every group that joins no two opposite sides;
// returns their cells.
function removeCutOff(s) {
  const out = [];
  for (const group of components(s.board, (id) => s.cells[id] !== 0)) {
    const joins = s.board.spans.some(([starts, goal]) => group.some((id) => goal[id]) && starts.some((id) => group.includes(id)));
    if (!joins) out.push(...group);
  }
  for (const id of out) s.cells[id] = 0;
  return out;
}

function play(s, move) {
  s.moves = null;
  s.last = move;
  s.removed = [];
  if (move !== "pass") {
    const [from, to] = move;
    s.cells[to] = s.turn;
    s.cells[from] = 0;
    if (s.chain.includes(from)) s.chain = findChain(s.board, s.cells, -1);
    if (s.clear) s.removed = removeCutOff(s);
    if (s.own === "never") {
      if (!canCapture(s, other(s.turn)) && !canCapture(s, s.turn)) scoreShortest(s, s.turn);
    } else if (s.slide ? !canCapture(s, BLACK, true) && !canCapture(s, WHITE, true) : isRidge(s)) {
      s.winner = holdsMost(s, s.chain, BLACK) ? BLACK : WHITE;
    }
  }
  s.turn = other(s.turn);
  return { removed: s.removed };
}

// A random move, as uniform as one of generateMoves but without testing every
// stone: draw a move, and drop it if its stone cannot leave.
function randomMove(s, rng) {
  const { cells, turn } = s;
  const captures = [], friendly = [];
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== turn) continue;
    for (const n of reached(s, id)) {
      if (cells[n] === turn && s.own === "never") continue;
      (cells[n] === turn && s.own !== "free" ? friendly : captures).push([id, n]);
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
    reach: {
      label: "Captures",
      choices: [{ value: "slide", label: "Slide" }, { value: "adjacent", label: "Adjacent only" }],
      default: "slide",
    },
    cutoff: {
      label: "Cut-off stones",
      choices: [{ value: "stay", label: "Stay" }, { value: "remove", label: "Remove" }],
      default: "stay",
      inactive: (opts) => opts.reach !== "adjacent",
    },
    score: {
      label: "Ridge",
      choices: [{ value: "shortest", label: "Shortest path" }, { value: "bare", label: "Bare chain" }],
      default: "shortest",
    },
    own: {
      label: "Move onto own stones",
      choices: [{ value: "stuck", label: "If you cannot capture" }, { value: "free", label: "Any time" }],
      default: "stuck",
      inactive: (opts) => opts.score !== "bare",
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
      own: opts.score === "bare" ? opts.own : "never",   // when you may move onto your own stones
      slide: opts.reach === "slide",
      clear: opts.reach === "adjacent" && opts.cutoff === "remove",
      cells: Uint8Array.from(board.cells, (c) => (c.tags.dark ? BLACK : WHITE)),
      turn: BLACK,
      chain: null,     // a chain joining two sides; the ridge once the game is over
      moves: null,     // cached legal moves
      last: null,      // the last move
      removed: [],     // cells of the cut-off stones it cleared
      winner: null,
      split: false,    // shortest chains disagreed, so the last capture decided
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
    if (move === "pass") return `${name} cannot ${s.own === "never" ? "capture" : "move"} and must pass.`;
    if (s.own !== "free" && s.cells[move[1]] === s.turn) return `${name} cannot capture: move onto a stone of your own.`;
    return `${name} to move.`;
  },

  // "e4–f5", then the number of cut-off stones cleared: "e4–f5 (−3)".
  moveText(s, move, info) {
    if (move === "pass" || !info || !info.removed.length) return null;
    return `${move.map((id) => s.board.cells[id].tags.name).join("–")} (−${info.removed.length})`;
  },

  markers(s) {
    const out = [];
    if (s.winner !== null) for (const id of s.chain) out.push({ id, kind: "tint", color: RIDGE_COLOR });
    if (Array.isArray(s.last)) {
      out.push({ id: s.last[0], kind: "tint" });
      if (s.cells[s.last[1]]) out.push({ id: s.last[1], kind: "ring" });
      for (const id of s.removed) out.push({ id, kind: "tint", color: CUT_COLOR });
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
    const lines = [`${PLAYERS[s.winner].name} holds ${mine} of the ridge's ${s.chain.length} stones.`];
    if (s.split) lines.push(`Another shortest path favors ${PLAYERS[other(s.winner)].name}, but ${PLAYERS[s.winner].name} captured last.`);
    return lines;
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, findChain, neededStones, isRidge, randomMove, bestRoute, canCapture };
