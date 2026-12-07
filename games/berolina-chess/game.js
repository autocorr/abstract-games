// Berolina Chess (Edmund Nebermann, 1926): chess in which the Pawns move
// one square diagonally forward without capturing, and capture one square
// straight forward. On its first move a Pawn may step two squares
// diagonally forward, if the square it passes over is empty; an enemy Pawn
// standing straight in front of that square may capture it en passant on
// the next move. Pure: no DOM; the chess comes from common/chess.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, leap } from "../../common/chess/movement.js";

// A Berolina Pawn: a step diagonally forward to an empty square (two from
// its starting rank, not past a piece), a capture straight forward.
const BEROLINA_PAWN = [
  leap(1, 1, { dirs: [[-1, 1], [1, 1]], relative: true, mode: "m", initial: 2 }),
  leap(0, 1, { dirs: [[0, 1]], relative: true, mode: "c" }),
];

const RULES = {
  types: [
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK, castler: true },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: BEROLINA_PAWN, promote: ["Q", "R", "B", "N"], pawn: true },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
};

const game = chessGame({
  id: "berolina-chess",
  title: "Berolina Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  repetition: 3,
  alphaBeta: true,
});

export default game;
