// Four in a row without first making three, as in Yavalath (hexes) and
// Squava (squares). Pure: no DOM.
//
// Players place a piece on an empty cell in turn. After a placement, the
// mover's longest line through the new piece decides: four or more wins at
// once, even if the same piece also makes a three; exactly three loses. A
// full board is a draw. With banThree (Yavalath), a player may not make
// exactly three instead, and a player with no legal move on their turn, on a
// full board too, loses: there are no draws. The game supplies its board and
// display; this module adds the rest of the Game contract:
//
//   export default withSwap(fourNotThreeGame({
//     id, title, url, players, options, createBoard, ...display hooks,
//     piece,              // "stone" or "mark", for the turn hint
//     banThree,           // optional: true to forbid threes (see above)
//     initialState,       // optional: extends newState(board, first)
//   }));
//
// createBoard should finish with lineTable(board). The state is { board,
// cells, turn, empty, last, over, winner }: cells holds player numbers (0
// empty), last the most recent piece's cell (-1 before any), winner 0 for a
// draw; banThree is set where threes are forbidden.
//
// AI: MCTS with RAVE over the cells. Playouts are not random: the mover
// takes a winning cell when there is one, blocks the opponent's winning cell
// when there is exactly one, and otherwise plays a random cell that does not
// make a three (any cell, when all would and threes are allowed). Before searching, the AI takes a
// winning cell, or blocks the opponent's only one if that is safe.

import { swapStones } from "./swap.js";

// What a piece on a cell would do for its owner.
export const QUIET = 0, LOSE = 1, WIN = 2;

// Gives `board` (a grid with board.dirs, listed so that d and d + half are
// opposite) its neighbours as a flat table: board.nbr[nd * id + d] (-1 off
// the board) for the board.nd directions, and one shared (frozen) move per
// cell, so the AI's lists of moves stay small. Returns the board.
export function lineTable(board) {
  const nd = board.dirs.length;
  board.nd = nd;
  board.nbr = new Int16Array(nd * board.size);
  for (let id = 0; id < board.size; id++) for (let d = 0; d < nd; d++) board.nbr[nd * id + d] = board.step(id, d);
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The cells of `player`'s line through `id` along axis a (directions a and
// a + nd / 2), counting `id` itself as theirs, in order along direction a.
export function lineThrough(board, cells, id, player, a) {
  const { nbr, nd } = board;
  const ahead = [], behind = [];
  for (let n = nbr[nd * id + a]; n >= 0 && cells[n] === player; n = nbr[nd * n + a]) ahead.push(n);
  const b = a + nd / 2;
  for (let n = nbr[nd * id + b]; n >= 0 && cells[n] === player; n = nbr[nd * n + b]) behind.push(n);
  return [...behind.reverse(), id, ...ahead];
}

// The length of `player`'s longest line through `id` with a piece of
// theirs there (whatever is on `id` now).
export function longest(board, cells, id, player) {
  const { nbr, nd } = board, half = nd / 2;
  let best = 1;
  for (let a = 0; a < half; a++) {
    let len = 1;
    for (let n = nbr[nd * id + a]; n >= 0 && cells[n] === player; n = nbr[nd * n + a]) len++;
    for (let n = nbr[nd * id + a + half]; n >= 0 && cells[n] === player; n = nbr[nd * n + a + half]) len++;
    if (len > best) best = len;
  }
  return best;
}

// WIN, LOSE or QUIET: what `player` placing on `id` would do.
export function effect(board, cells, id, player) {
  const len = longest(board, cells, id, player);
  return len >= 4 ? WIN : len === 3 ? LOSE : QUIET;
}

// Empty cells where `player` would win at once.
export function winningCells(s, player) {
  const { cells, board } = s;
  const out = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id] && effect(board, cells, id, player) === WIN) out.push(id);
  return out;
}

// Whether `player` may place on the empty cell `id`.
const allowed = (s, id, player) => !s.banThree || effect(s.board, s.cells, id, player) !== LOSE;

// Whether `player` has a cell to place on.
function canPlace(s, player) {
  for (let id = 0; id < s.cells.length; id++) if (!s.cells[id] && allowed(s, id, player)) return true;
  return false;
}

// Put the mover's piece on `id` and settle the game; returns its effect.
export function place(s, id) {
  const me = s.turn;
  const result = effect(s.board, s.cells, id, me);
  s.cells[id] = me;
  s.last = id;
  s.empty--;
  s.turn = 3 - me;
  if (result === WIN) Object.assign(s, { over: true, winner: me });
  else if (result === LOSE) Object.assign(s, { over: true, winner: 3 - me });
  else if (s.banThree) {
    if (!canPlace(s, s.turn)) Object.assign(s, { over: true, winner: me });
  } else if (!s.empty) Object.assign(s, { over: true, winner: 0 });
  return result;
}

// Play `s` out to the end (mutating it) and return the winner (0: a draw).
export function playout(s, rng) {
  if (s.over) return s.winner;
  const { cells, board } = s;
  const empty = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
  const safe = [];
  while (!s.over) {
    const me = s.turn, you = 3 - me;
    let pick = -1, block = -1, blocks = 0;
    safe.length = 0;
    for (const id of empty) {
      const mine = effect(board, cells, id, me);
      if (mine === WIN) { pick = id; break; }
      if (mine === QUIET) safe.push(id);
      if (effect(board, cells, id, you) === WIN) { block = id; blocks++; }
    }
    if (pick < 0) {
      if (blocks === 1 && allowed(s, block, me)) pick = block;
      else if (safe.length) pick = safe[Math.floor(rng() * safe.length)];
      else pick = empty[Math.floor(rng() * empty.length)];
    }
    empty.splice(empty.indexOf(pick), 1);
    place(s, pick);
  }
  return s.winner;
}

// The decisive line or lines through the last piece: those of four or more
// after a win, those of exactly three after a loss. Each as { axis, ids },
// ids in order along the line.
export function decidingLines(s) {
  if (!s.over || s.last < 0 || !s.winner) return [];
  const id = s.last, player = s.cells[id];
  const lines = [];
  for (let axis = 0; axis < s.board.nd / 2; axis++) lines.push({ axis, ids: lineThrough(s.board, s.cells, id, player, axis) });
  return lines.filter((l) => (s.winner === player ? l.ids.length >= 4 : l.ids.length === 3));
}

// A fresh position, `first` to move.
export const newState = (board, first = 1) =>
  ({ board, cells: new Uint8Array(board.size), turn: first, empty: board.size, last: -1, over: false, winner: 0 });

export function fourNotThreeGame({ piece = "stone", banThree = false, ...spec }) {
  const name = (p) => spec.players[p].name;
  return {
    initialState: (board) => (banThree ? { ...newState(board), banThree } : newState(board)),
    clone: (s) => ({ ...s, cells: s.cells.slice() }),
    toMove: (s) => s.turn,
    legalMoves(s) {
      if (s.over) return [];
      const out = [];
      for (let id = 0; id < s.cells.length; id++) if (!s.cells[id] && allowed(s, id, s.turn)) out.push(s.board.moves[id]);
      return out;
    },
    applyMove: (s, [id]) => ({ result: place(s, id) }),
    outcome: (s) => (s.over ? { winner: s.winner } : null),
    swapColours: swapStones,

    playout,
    aiMove(s) {
      if (s.over) return null;
      const wins = winningCells(s, s.turn);
      if (wins.length) return s.board.moves[wins[0]];
      const threats = winningCells(s, 3 - s.turn);
      if (threats.length === 1 && effect(s.board, s.cells, threats[0], s.turn) === QUIET) return s.board.moves[threats[0]];
      return null;
    },
    amaf: {
      index: (move) => (Array.isArray(move) ? move[0] : -1),
      owners: (s) => s.cells,
    },

    moveText(s, move, info) {
      if (!Array.isArray(move)) return null;
      const cell = s.board.cells[move[0]].tags.name;
      return info.result === WIN ? `${cell}: four in a row` : info.result === LOSE ? `${cell}: three in a row` : cell;
    },
    turnHint: (s) => (s.over ? "" : `${name(s.turn)} to place a ${piece}.`),
    outcomeLines(s) {
      if (!s.over) return [];
      if (!s.winner) return ["The board is full."];
      if (s.banThree && !decidingLines(s).length) return [`${name(3 - s.winner)} has no legal move.`];
      return s.cells[s.last] === s.winner
        ? [`${name(s.winner)} made four in a row.`]
        : [`${name(3 - s.winner)} made three in a row.`];
    },
    ...spec,
  };
}
