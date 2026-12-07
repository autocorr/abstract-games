// Melting King Chess: chess in which each King may move only a fixed number of
// times (an option, 5 to 30). Castling counts as a King move. A King with no
// moves left stays where it is for the rest of the game: it can still be
// checked and checkmated, and stalemate loses. 50 moves each without a
// capture or pawn move, or a position occurring three times, draws. Pure:
// no DOM; the chess comes from common/chess.
//
// s.kingMoves[player] counts the moves each King has left, shown as a badge
// on the King.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { other, playMove } from "../../common/chess/rules.js";

export const KING_MOVES = [5, 10, 15, 20, 25, 30];
const DEFAULT_KING_MOVES = 10;

const RULES = {
  types: [
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true, promote: ["Q", "R", "B", "N"] },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK, castler: true },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
  stalemate: "loss",
};

// The AI: each King move left is worth something, the last few the most
// (tuned in self-play: triple the first values tried won clearly at short
// searches and was even at deeper ones).
const KING_MOVE_VALUE = [0, 120, 210, 270, 315, 345, 360];
const kingMoveValue = (n) => KING_MOVE_VALUE[Math.min(n, KING_MOVE_VALUE.length - 1)] + 3 * Math.max(0, n - 6);

const base = chessGame({
  id: "melting-king-chess",
  title: "Melting King Chess",
  url: import.meta.url,
  options: {
    kingMoves: { label: "King moves", choices: KING_MOVES, default: DEFAULT_KING_MOVES, testDefault: true },
  },
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  repetition: 3,
  init(s, { kingMoves }) {
    const n = KING_MOVES.includes(kingMoves) ? kingMoves : DEFAULT_KING_MOVES;
    s.kingMoves = [0, n, n];
  },
  clone(copy) {
    copy.kingMoves = copy.kingMoves.slice();
  },
  // A King with no moves left may not move (nor castle).
  allow(s, [from]) {
    return from !== s.royal[s.turn] || s.kingMoves[s.turn] > 0;
  },
  // A King move uses one of its moves. Positions from before it can never
  // occur again (the count only goes down), so the repetition history
  // restarts, as after a capture.
  play(s, move) {
    const kingMove = move[0] === s.royal[s.turn];
    const info = playMove(s, move);
    if (kingMove) {
      s.kingMoves[s.turn]--;
      s.history = [];
    }
    return info;
  },
  alphaBeta: {
    evaluate: (s, player) => kingMoveValue(s.kingMoves[player]) - kingMoveValue(s.kingMoves[other(player)]),
    key: (s) => s.kingMoves.join(","),
  },
});

const game = {
  ...base,

  // Each King carries the count of its moves left.
  piecesOf(s, style, scheme) {
    const pieces = base.piecesOf(s, style, scheme);
    for (const p of pieces) if (p.id === s.royal[p.player]) p.badge = String(s.kingMoves[p.player]);
    return pieces;
  },

  // The chess status, and a note when the mover's King can no longer move.
  turnHint(s, scheme) {
    const hint = base.turnHint(s, scheme);
    if (!hint || s.phase !== "move" || s.kingMoves[s.turn] > 0) return hint;
    return `${hint} Your King has no moves left.`;
  },
};

export default game;

// For tests.
export const internals = { RULES };
