// Berolina Chess (Edmund Nebermann, 1926): chess in which the Pawns move
// one square diagonally forward without capturing, and capture one square
// straight forward. On its first move a Pawn may step two squares
// diagonally forward, if the square it passes over is empty; an enemy Pawn
// standing straight in front of that square may capture it en passant on
// the next move. Pure: no DOM; the chess comes from common/chess.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, leap } from "../../common/chess/movement.js";
import { typeOf } from "../../common/chess/rules.js";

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

// The Cburnett Pawn (common/pieces/cburnett) with a dot of the other color
// in the middle of its three circles, to tell Berolina Pawns apart.
const PAWN_PATH = "m 22.5,9 c -2.21,0 -4,1.79 -4,4 0,0.89 0.29,1.71 0.78,2.38 C 17.33,16.5 16,18.59 16,21 c 0,2.03 0.94,3.84 2.41,5.03 C 15.41,27.09 11,31.58 11,39.5 H 34 C 34,31.58 29.59,27.09 26.59,26.03 28.06,24.84 29,23.03 29,21 29,18.59 27.67,16.5 25.72,15.38 26.21,14.71 26.5,13.89 26.5,13 c 0,-2.21 -1.79,-4 -4,-4 z";
function pawnImage(fill, dot) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45">` +
    `<path d="${PAWN_PATH}" fill="${fill}" stroke="#000" stroke-width="1.5" stroke-linecap="round"/>` +
    `<circle cx="22.5" cy="21" r="1.9" fill="${dot}"/></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const PAWN_IMAGES = { 1: pawnImage("#fff", "#000"), 2: pawnImage("#000", "#fff") };
const PAWN_T = 6;   // type index (from 1, in RULES.types order)

const base = chessGame({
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

const game = {
  ...base,
  piecesOf(s, ...rest) {
    return base.piecesOf(s, ...rest).map((p) =>
      (typeOf(s.cells[p.id]) === PAWN_T ? { ...p, image: PAWN_IMAGES[p.player] } : p));
  },
};

export default game;
