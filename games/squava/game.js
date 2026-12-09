// Squava (Néstor Romeral Andrés): Yavalath on a 5x5 square board. Make four
// in a row without first making three. Pure: no DOM.
//
// Players place a stone of their colour on an empty square in turn, Black
// first. Lines run along ranks, files and both diagonals. After a placement,
// the mover's longest line through the new stone decides: four or more wins
// at once, even if the same stone also makes a three; exactly three loses.
// A full board is a draw.
// Swap (pie rule, common/swap.js, optional, off by default): White may take
// over Black's opening stone, and Black moves next. The goals are the same
// for both colours, so the stones are only recoloured.
//
// AI: MCTS with RAVE over the squares, with Yavalath's playouts: the mover
// takes a winning square when there is one, blocks the opponent's winning
// square when there is exactly one, and otherwise plays a random square that
// does not make a three (any square, when all would). Before searching, the
// AI takes a winning square, or blocks the opponent's only one if that is
// safe.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
};
const N = 5;
// What a stone on a square would do for its owner.
const QUIET = 0, LOSE = 1, WIN = 2;

// Board colors from Lichess's default boards, as in Turkish Checkers.
const colorSchemes = {
  brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
  blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
};

// The board with each square's eight neighbours as a flat table:
// nbr[8 * id + d] (-1 off the board); directions d and d + 4 are opposite
// (square.js: 0 E, 1 NE, 2 N, 3 NW, then their opposites).
function buildBoard() {
  const board = squareBoard({ cols: N, look: "lichess" });
  board.nbr = new Int8Array(8 * board.size);
  for (let id = 0; id < board.size; id++) for (let d = 0; d < 8; d++) board.nbr[8 * id + d] = board.step(id, d);
  // One shared (frozen) move per square, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The squares of `player`'s line through `id` along axis a (directions a
// and a + 4), counting `id` itself as theirs.
function lineThrough(nbr, cells, id, player, a) {
  const out = [id];
  for (const d of [a, a + 4]) {
    for (let n = nbr[8 * id + d]; n >= 0 && cells[n] === player; n = nbr[8 * n + d]) out.push(n);
  }
  return out;
}

// The length of `player`'s longest line through `id` with a stone of theirs
// there (whatever is on `id` now).
function longest(nbr, cells, id, player) {
  let best = 1;
  for (let a = 0; a < 4; a++) {
    let len = 1;
    for (let n = nbr[8 * id + a]; n >= 0 && cells[n] === player; n = nbr[8 * n + a]) len++;
    for (let n = nbr[8 * id + a + 4]; n >= 0 && cells[n] === player; n = nbr[8 * n + a + 4]) len++;
    if (len > best) best = len;
  }
  return best;
}

// WIN, LOSE or QUIET: what `player` placing on `id` would do.
function effect(nbr, cells, id, player) {
  const len = longest(nbr, cells, id, player);
  return len >= 4 ? WIN : len === 3 ? LOSE : QUIET;
}

// Empty squares where `player` would win at once.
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
  const result = effect(s.board.nbr, s.cells, id, me);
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
  const lines = [0, 1, 2, 3].map((a) => lineThrough(s.board.nbr, s.cells, id, player, a));
  return s.winner === player ? lines.filter((l) => l.length >= 4) : lines.filter((l) => l.length === 3);
}

export default withSwap({
  id: "squava",
  title: "Squava",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "off",
    },
  },
  colorSchemes,
  schemesInText: true,

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board, { swap }) {
    // last: the most recent stone's square (-1 before any).
    return {
      board, cells: new Uint8Array(board.size), turn: BLACK, empty: board.size, last: -1, over: false, winner: 0,
      swapRule: swap === "on",
    };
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

  // The last stone's square tinted green, as Lichess shows the last move;
  // outlines on the line that decided the game.
  markers(s) {
    if (s.last < 0) return [];
    const out = [{ id: s.last, kind: "tint" }];
    for (const line of decidingLines(s)) for (const id of line) out.push({ id, kind: "square" });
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
}, { offer: (s) => s.swapRule && s.turn === WHITE });

export const internals = { effect, longest, winningCells, playout, WIN, LOSE, QUIET };
