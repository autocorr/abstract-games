// Yavalath (Cameron Browne, 2007, designed by his program Ludi): make four in
// a row without first making three. Pure: no DOM.
//
// Board: a hexagon of hexagons, 5 on a side (61 cells). Players place a
// stone of their colour on an empty cell in turn, Black first. After a
// placement, the mover's longest line through the new stone (along any of
// the three axes) decides: four or more wins at once, even if the same stone
// also makes a three; exactly three loses. A full board is a draw.
// Swap (pie rule, common/swap.js): White may take over Black's opening
// stone, and Black moves next. The goals are the same for both colours, so
// the stones are only recoloured.
//
// AI: MCTS with RAVE over the cells. Playouts are not random: the mover
// takes a winning cell when there is one, blocks the opponent's winning cell
// when there is exactly one, and otherwise plays a random cell that does not
// make a three (any cell, when all would). Before searching, the AI takes a
// winning cell, or blocks the opponent's only one if that is safe.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
};
const SIDE = 5;
// What a stone on a cell would do for its owner.
const QUIET = 0, LOSE = 1, WIN = 2;

// The board with each cell's six neighbours as a flat table: nbr[6 * id + d]
// (-1 off the board); directions d and d + 3 are opposite.
function buildBoard() {
  const board = hexHexBoard(SIDE);
  board.nbr = new Int16Array(6 * board.size);
  for (let id = 0; id < board.size; id++) for (let d = 0; d < 6; d++) board.nbr[6 * id + d] = board.step(id, d);
  // One shared (frozen) move per cell, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The cells of `player`'s line through `id` along axis a (directions a and
// a + 3), counting `id` itself as theirs.
function lineThrough(nbr, cells, id, player, a) {
  const out = [id];
  for (const d of [a, a + 3]) {
    for (let n = nbr[6 * id + d]; n >= 0 && cells[n] === player; n = nbr[6 * n + d]) out.push(n);
  }
  return out;
}

// The length of `player`'s longest line through `id` with a stone of theirs
// there (whatever is on `id` now).
function longest(nbr, cells, id, player) {
  let best = 1;
  for (let a = 0; a < 3; a++) {
    let len = 1;
    for (let n = nbr[6 * id + a]; n >= 0 && cells[n] === player; n = nbr[6 * n + a]) len++;
    for (let n = nbr[6 * id + a + 3]; n >= 0 && cells[n] === player; n = nbr[6 * n + a + 3]) len++;
    if (len > best) best = len;
  }
  return best;
}

// WIN, LOSE or QUIET: what `player` placing on `id` would do.
function effect(nbr, cells, id, player) {
  const len = longest(nbr, cells, id, player);
  return len >= 4 ? WIN : len === 3 ? LOSE : QUIET;
}

// Empty cells where `player` would win at once.
function winningCells(s, player) {
  const { cells } = s, { nbr } = s.board;
  const out = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id] && effect(nbr, cells, id, player) === WIN) out.push(id);
  return out;
}

// Play `s` out to the end (mutating it) and return the winner (0: a draw).
function playout(s, rng) {
  if (s.over) return s.winner;
  const { cells } = s, { nbr } = s.board;
  const empty = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
  const safe = [];
  while (!s.over) {
    const me = s.turn, you = 3 - me;
    let pick = -1, block = -1, blocks = 0;
    safe.length = 0;
    for (const id of empty) {
      const mine = effect(nbr, cells, id, me);
      if (mine === WIN) { pick = id; break; }
      if (mine === QUIET) safe.push(id);
      if (effect(nbr, cells, id, you) === WIN) { block = id; blocks++; }
    }
    if (pick < 0) {
      if (blocks === 1) pick = block;
      else if (safe.length) pick = safe[Math.floor(rng() * safe.length)];
      else pick = empty[Math.floor(rng() * empty.length)];
    }
    empty.splice(empty.indexOf(pick), 1);
    place(s, pick);
  }
  return s.winner;
}

// Put the mover's stone on `id` and settle the game.
function place(s, id) {
  const me = s.turn;
  const { nbr } = s.board;
  const result = effect(nbr, s.cells, id, me);
  s.cells[id] = me;
  s.last = id;
  s.empty--;
  s.turn = 3 - me;
  if (result === WIN) Object.assign(s, { over: true, winner: me });
  else if (result === LOSE) Object.assign(s, { over: true, winner: 3 - me });
  else if (!s.empty) Object.assign(s, { over: true, winner: 0 });
  return result;
}

// The decisive line or lines through the last stone: those of four or more
// after a win, those of exactly three after a loss.
function decidingLines(s) {
  if (!s.over || s.last < 0 || !s.winner) return [];
  const id = s.last, player = s.cells[id];
  const lines = [0, 1, 2].map((a) => lineThrough(s.board.nbr, s.cells, id, player, a));
  return s.winner === player ? lines.filter((l) => l.length >= 4) : lines.filter((l) => l.length === 3);
}

export default withSwap({
  id: "yavalath",
  title: "Yavalath",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  placementAid: true,

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    // last: the most recent stone's cell (-1 before any).
    return { board, cells: new Uint8Array(board.size), turn: BLACK, empty: board.size, last: -1, over: false, winner: 0 };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.over) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    return out;
  },
  applyMove(s, [id]) {
    return { result: place(s, id) };
  },
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },
  swapColours: swapStones,

  playout,
  aiMove(s) {
    if (s.over) return null;
    const wins = winningCells(s, s.turn);
    if (wins.length) return s.board.moves[wins[0]];
    const threats = winningCells(s, 3 - s.turn);
    if (threats.length === 1 && effect(s.board.nbr, s.cells, threats[0], s.turn) === QUIET) return s.board.moves[threats[0]];
    return null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  // A ring on the last stone, outlines on the line that decided the game.
  markers(s) {
    if (s.last < 0) return [];
    const out = [];
    for (const line of decidingLines(s)) for (const id of line) out.push({ id, kind: "square" });
    out.push({ id: s.last, kind: "ring" });
    return out;
  },
  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const name = s.board.cells[move[0]].tags.name;
    return info.result === WIN ? `${name}: four in a row` : info.result === LOSE ? `${name}: three in a row` : name;
  },
  turnHint(s) {
    if (s.over) return "";
    return `${PLAYERS[s.turn].name} to place a stone.`;
  },
  outcomeLines(s) {
    if (!s.over) return [];
    if (!s.winner) return ["The board is full."];
    const loser = 3 - s.winner;
    const mover = s.cells[s.last];
    return mover === s.winner
      ? [`${PLAYERS[s.winner].name} made four in a row.`]
      : [`${PLAYERS[loser].name} made three in a row.`];
  },
});

export const internals = { effect, longest, winningCells, playout, WIN, LOSE, QUIET };
