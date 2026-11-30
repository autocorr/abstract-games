// Coffeehouse: Crazyhouse with compulsory capture, by Fabian Fichter (the
// author of Fairy-Stockfish, where it is the variant "coffeehouse"). Pure:
// no DOM. The chess and the drops come from common/chess.
//
// Crazyhouse as Lichess plays it: a captured piece goes into the capturer's
// hand, a promoted piece going back as a Pawn, and a player may drop a piece
// from hand onto any empty square instead of moving (Pawns not on the first
// or last rank; a drop may give check or mate but not leave your own King
// in check; a Pawn dropped on its second rank may double-step; a dropped
// Rook gives no castling rights). Checkmate wins and stalemate draws.
// There is no fifty-move rule, and threefold repetition draws, counting
// positions across captures and drops (only castling is irreversible):
// the position includes both hands.
//
// Coffeehouse adds one rule, as Fairy-Stockfish has it (mustCapture): if
// you can make a legal capture (en passant included) you must make one,
// though you may choose which. Moves, drops and castling are then illegal.
// Captures that would leave your King in check don't count, so in check
// you must capture only if a capture gets you out of it.
//
// Promoted pieces are their own types (keys PN, PB, PR, PQ), drawn and
// written as the piece they became, so that capturing one can return a Pawn.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { legalMoves, playMove, addToHand, isDrop, isEnPassant, ownerOf, typeOf } from "../../common/chess/rules.js";

const PIECES = [
  { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
  { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
  { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK },
  { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
];
const promoted = (t) => ({ ...t, key: "P" + t.key, demotes: true });

const RULES = {
  types: [
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true, promote: ["PQ", "PR", "PB", "PN"] },
    ...PIECES.map((t) => (t.key === "R" ? { ...t, castler: true } : t)),
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
    ...PIECES.map(promoted),
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
  drops: ["P", "N", "B", "R", "Q"],
};

// Does `move` capture? (Drops and castling never do.)
export function isCapture(s, move) {
  if (isDrop(s, move)) return false;
  const y = s.cells[move[1]];
  return (y !== 0 && ownerOf(y) !== ownerOf(s.cells[move[0]])) || isEnPassant(s, move);
}

const game = chessGame({
  id: "coffeehouse",
  title: "Coffeehouse",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  fiftyMoves: 0,
  repetition: 3,

  // Compulsory capture: the legal captures if there are any.
  moves(s, player) {
    const all = legalMoves(s, player);
    const captures = all.filter((m) => isCapture(s, m));
    s.mustCapture = captures.length > 0;
    return s.mustCapture ? captures : all;
  },

  // The captured piece goes to the capturer's hand, a promoted one as a
  // Pawn. s.clock counts plies since castling, so that repetition (which
  // forgets the positions before a clock reset) spans captures and drops.
  play(s, move) {
    const clock = s.clock;
    const info = playMove(s, move);
    if (info.captured) {
      const r = s.board.chess, type = r.types[typeOf(info.captured)];
      addToHand(s, s.turn, type.demotes ? "P" : type.key);
    }
    s.clock = info.castle ? 0 : clock + 1;
    return info;
  },
});

// "White to move. You must capture." when a capture is compulsory.
const turnHint = game.turnHint;
game.turnHint = (s, scheme) => {
  const hint = turnHint(s, scheme);
  return hint && s.phase === "move" && s.mustCapture ? `${hint} You must capture.` : hint;
};

export default game;

// For tests.
export const internals = { RULES };
