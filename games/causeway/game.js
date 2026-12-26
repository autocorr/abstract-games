// Causeway, by Brian Svoboda: whittle a full board of stones down to one
// chain joining two opposite sides, and hold most of it. Pure: no DOM.
//
// The board is a square grid turned 45 degrees: diamonds at the points (x, y)
// with x + y even, 0 <= y <= 2n and 1 <= x <= 2n + 1, each adjacent to the
// four at (x +- 1, y +- 1). It starts full, a checkerboard of the diamonds,
// which here means rows of one color: black for even y, white for odd. Both
// colors have n (n + 1) stones, and a quarter turn swaps them.
//
// A move takes one of your stones onto an adjacent stone of either color,
// which is removed. A chain (of stones of either color) must still join top
// to bottom or left to right. Then every stone whose group joins no two
// opposite sides is cut off, and removed too. If you have no move, you pass.
//
// The game ends when all that is left is a bare chain, the causeway, with no
// stone to spare. Most stones in it wins.
//
// Why it always gets there: every stone left is joined to a chain, so any
// spare stone has a neighbour to move onto, and each move removes a stone.
//
// Why there are no ties: a step always changes y by one and x by one. A bare
// chain runs from y = 0 to y = 2n, or from x = 1 to x = 2n + 1, with no cell
// to spare, so in an even number of steps: an odd number of stones.

import { makeBoard, gridName, components } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { randInt } from "../../common/rng.js";
import { blackChance } from "./evaluate.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const LOOKAHEAD = 6;   // the AI: random moves played before a position is judged

const CHAIN_COLOR = "#e0702a";                // the causeway's cells, and dots on stones that cannot leave
const CUT_COLOR = "rgba(210, 69, 59, 0.5)";   // cells just cleared of cut-off stones

function causewayBoard(n) {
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
  // The two pairs of opposite sides, each side as the set of its cells.
  const side = (name) => new Set(board.cells.filter((c) => c.tags.edges.includes(name)).map((c) => c.id));
  board.spans = [[side("N"), side("S")], [side("W"), side("E")]];
  return board;
}

// A shortest chain of stones joining two opposite sides, leaving out the cell
// `skip` (-1 for none), as ids from side to side, or null if there is none.
function findChain(board, cells, skip = -1) {
  for (const [starts, goals] of board.spans) {
    const from = new Int16Array(board.size).fill(-2);   // -2 unseen, -1 a start
    const queue = [];
    for (const id of starts) if (cells[id] && id !== skip) { from[id] = -1; queue.push(id); }
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (goals.has(id)) {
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

const countStones = (s, p) => s.cells.reduce((sum, v) => sum + (v === p), 0);

// Whether the chain is all that is left, with no stone to spare.
const isBare = (s) => countStones(s, 0) === s.cells.length - s.chain.length && !s.chain.some((id) => canLeave(s, id));

// Remove the stones of every group that joins no two opposite sides; returns
// their cells.
function removeCutOff(s) {
  // Most moves cut nothing off: the chain's own group is then every stone left.
  const seen = new Uint8Array(s.cells.length), group = s.chain.slice();
  for (const id of group) seen[id] = 1;
  for (const id of group) for (const n of s.board.neighbours[id]) if (s.cells[n] && !seen[n]) { seen[n] = 1; group.push(n); }
  if (group.length === s.cells.length - countStones(s, 0)) return [];
  const joins = (group) => s.board.spans.some((sides) => sides.every((side) => group.some((id) => side.has(id))));
  const cut = components(s.board, (id) => s.cells[id] !== 0).filter((group) => !joins(group)).flat();
  for (const id of cut) s.cells[id] = 0;
  return cut;
}

const targets = (s, id) => s.board.neighbours[id].filter((n) => s.cells[n]);

function generateMoves(s) {
  const out = [];
  s.cells.forEach((v, id) => {
    if (v === s.turn && canLeave(s, id)) for (const n of targets(s, id)) out.push([id, n]);
  });
  return out.length ? out : ["pass"];
}

// A random move, as uniform as one of generateMoves but without testing every
// stone: draw a move, and drop it if its stone cannot leave. With `only`, a
// move that takes a stone of that player, or null if there is none.
function randomMove(s, rng, only = 0) {
  const list = [];
  s.cells.forEach((v, id) => {
    if (v === s.turn) for (const n of targets(s, id)) if (!only || s.cells[n] === only) list.push([id, n]);
  });
  while (list.length) {
    const i = randInt(rng, list.length), move = list[i];
    if (canLeave(s, move[0])) return move;
    list[i] = list[list.length - 1];
    list.pop();
  }
  return only ? null : "pass";
}

function play(s, move) {
  s.moves = null;
  s.last = move;
  s.cut = [];
  if (move !== "pass") {
    const [from, to] = move;
    s.cells[to] = s.turn;
    s.cells[from] = 0;
    if (s.chain.includes(from)) s.chain = findChain(s.board, s.cells);
    s.cut = removeCutOff(s);
    if (isBare(s)) s.winner = countStones(s, BLACK) > countStones(s, WHITE) ? BLACK : WHITE;
  }
  s.turn = other(s.turn);
  return { cut: s.cut };
}

const game = {
  id: "causeway",
  title: "Causeway",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: {
      label: "Board",
      choices: [4, 5, 6, 7].map((n) => ({ value: n, label: `${2 * n * (n + 1)} cells` })),
      default: 5,
    },
  },
  // Murus Gallicus's boards: parchment, and terracotta with the dark theme.
  colorSchemes: {
    parchment: { name: "Parchment", cellFill: () => "#f1ebcf", dark: { cellFill: () => "#7a5848" } },
  },
  moveLabels: { pass: "Pass" },

  createBoard: cachedBoards((o) => o.size, (o) => causewayBoard(o.size)),

  initialState(board) {
    const cells = Uint8Array.from(board.cells, (c) => (c.tags.dark ? BLACK : WHITE));
    return {
      board,
      cells,
      turn: BLACK,
      chain: findChain(board, cells),   // a chain joining two sides; the causeway once the game is over
      moves: null,                      // cached legal moves
      last: null,                       // the last move
      cut: [],                          // cells of the cut-off stones it removed
      winner: null,
    };
  },

  // chain, moves and cut are replaced, never changed in place, so copies share them.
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

  // The AI judges a position by the evaluation, a few random captures of
  // enemy stones on (which settles most threats), not by playing to the end:
  // far quicker, and a better guide. Both numbers were tuned in self-play.
  exploration: 0.2,
  winChance(s, rng) {
    for (let i = 0; i < LOOKAHEAD && s.winner === null; i++) play(s, randomMove(s, rng, other(s.turn)) || randomMove(s, rng));
    if (s.winner !== null) return s.winner === BLACK ? 1 : 0;
    return blackChance(s.board, s.cells, other(s.turn));
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    return game.legalMoves(s)[0] === "pass" ? `${name} has no stone to spare and must pass.` : `${name} to move.`;
  },

  // "e4–f5", then the number of cut-off stones removed: "e4–f5 (−3)".
  moveText(s, move, info) {
    if (!info || !info.cut.length) return null;
    return `${move.map((id) => s.board.cells[id].tags.name).join("–")} (−${info.cut.length})`;
  },

  markers(s) {
    const out = [];
    if (s.winner !== null) for (const id of s.chain) out.push({ id, kind: "tint", color: CHAIN_COLOR });
    if (Array.isArray(s.last)) {
      const [from, to] = s.last;
      out.push({ id: from, kind: "tint" });
      if (s.cells[to]) out.push({ id: to, kind: "ring" });
      for (const id of s.cut) out.push({ id, kind: "tint", color: CUT_COLOR });
    }
    return out;
  },

  markerAid: "Stones that cannot leave",
  aidMarkers(s) {
    if (s.winner !== null) return [];
    return s.chain.filter((id) => !canLeave(s, id)).map((id) => ({ id, kind: "dot", color: CHAIN_COLOR }));
  },

  scoreSummary(s, player) {
    const n = countStones(s, player);
    return { main: n, sub: n === 1 ? "stone" : "stones", title: `${PLAYERS[player].name}'s stones on the board` };
  },

  outcomeLines(s) {
    if (s.winner === null) return [];
    return [`${PLAYERS[s.winner].name} holds ${countStones(s, s.winner)} of the causeway's ${s.chain.length} stones.`];
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, findChain, canLeave, randomMove };
