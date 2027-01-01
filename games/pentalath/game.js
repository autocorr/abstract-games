// Pentalath (Cameron Browne, 2007, designed by his program Ludi as
// "Ndengrod"): five in a row with captures as in Go. Pure: no DOM.
//
// Board: a hexagon of hexagons, 5 on a side (61 cells). White moves first.
// Players place a stone on an empty cell in turn and may not pass; enemy
// groups left without freedom (an empty cell beside them) are captured. A
// stone may not be placed where its own group would have no freedom once the
// captures are made. Five or more in a row wins.
//
// The designer's page (cambolbro.com/games/pentalath) leaves two things open.
// Here (1) no earlier position may come back with the same player to move, as
// in his Margo, and (2) a player with no legal move on their turn loses, as
// in this site's Yavalath. So games always end, and never in a draw.
//
// Swap (common/swap.js): Black may take over White's opening stone.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { lineTable, lineThrough } from "../../common/four-not-three.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { mcts } from "../../common/ai/mcts.js";
import { ROW, place, isLegal, hasMove, makesRow, positionKey } from "./rules.js";
import { playout, candidates, openingMove } from "./ai.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const SIDE = 5;

// The cells of every line of five or more through the last stone.
function winningRows(s) {
  if (s.last < 0 || !s.cells[s.last]) return [];
  return [0, 1, 2].map((a) => lineThrough(s.board, s.cells, s.last, s.cells[s.last], a)).filter((l) => l.length >= ROW);
}

const game = withSwap({
  id: "pentalath",
  title: "Pentalath",
  url: import.meta.url,
  players: PLAYERS,
  options: {},

  createBoard: cachedBoards(() => "", () => lineTable(hexHexBoard(SIDE))),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: WHITE,
      winner: null,
      last: -1,       // the last stone's cell
      captures: 0,    // stones captured so far
      history: [],    // the keys of all positions so far
    };
  },
  clone: (s) => ({ ...s, cells: s.cells.slice(), history: s.history.slice() }),
  toMove: (s) => s.turn,
  legalMoves: (s) => (s.winner !== null ? [] : s.board.moves.filter(([id]) => isLegal(s, id))),
  applyMove(s, [id]) {
    const me = s.turn;
    const removed = place(s.board, s.cells, id, me);
    s.turn = 3 - me;
    s.last = id;
    s.captures += removed.length;
    s.history.push(positionKey(s.cells, s.turn));
    const five = makesRow(s.board, s.cells, id, me);
    if (five || !hasMove(s)) s.winner = me;
    return { removed, five };
  },
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  swapColours(s) {
    swapStones(s);
    s.history = [positionKey(s.cells, s.turn)];
  },

  playout,
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.placed || s.cells,
  },
  aiMove(s, { timeMs, iterations, rng = Math.random }) {
    if (s.winner !== null) return null;
    const opening = openingMove(s, rng);
    if (opening) return opening;
    const moves = candidates(s, game.legalMoves({ ...s, swapClosed: true }));
    return moves.length === 1 ? moves[0] : mcts(searchGame, { ...s, swapClosed: true }, { timeMs, iterations, rng });
  },

  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const n = info ? info.removed.length : 0;
    return `${s.board.cells[move[0]].tags.name}${n ? ` ×${n}` : ""}${info && info.five ? ": five in a row" : ""}`;
  },
  turnHint: (s) => (s.winner === null ? `${PLAYERS[s.turn].name} to place a stone.` : ""),
  outcomeLines: (s) => [winningRows(s).length
    ? `${PLAYERS[s.winner].name} made five in a row.`
    : `${PLAYERS[3 - s.winner].name} has no legal move.`],
  // A ring on the last stone, dots where stones were captured, and outlines
  // on the line that won.
  markers(s, move, info) {
    if (s.last < 0) return [];
    return [
      ...[...new Set(winningRows(s).flat())].map((id) => ({ id, kind: "square" })),
      ...(info ? info.removed.map((id) => ({ id, kind: "dot" })) : []),
      { id: s.last, kind: "ring" },
    ];
  },
});

// The search itself: aiMove has dealt with the opening, and only moves that
// answer a threat of five are looked at.
const searchGame = { ...game, aiMove: undefined, legalMoves: (s) => candidates(s, game.legalMoves(s)) };

export default game;
