// Hybrid Hopper: chess in which every piece but the Pawns, the King
// included, moves without capturing as a Grasshopper and captures as
// itself. Pure: no DOM; the chess comes from common/chess.
//
// A Grasshopper goes along a Queen line to the first piece, of either
// color and at any distance, and lands on the square just past it, which
// here must be empty. Captures, and so attacks and check, are those of
// chess. Pawns are chess Pawns: double step, en passant and promotion.
//
// Decisions the idea leaves open:
// - No castling: the King's only move without capturing is the hop.
// - A hop is never a capture, even where the square past the hurdle holds
//   an enemy piece.
// - Stalemate loses: a King with nothing to hop or capture cannot move, so
//   it is common in endgames.
// - Otherwise the rules of chess: checkmate wins, the fifty-move rule and
//   threefold repetition.

import { chessGame } from "../../common/chess/game.js";
import { grasshopper } from "../../common/chess/movement.js";
import { STANDARD, STANDARD_SETUP } from "../../common/chess/rules.js";

// A chess piece that hops to move and captures as usual.
const hybrid = (type) => ({
  ...type,
  moves: [...grasshopper({ mode: "m" }), ...type.moves.map((atom) => ({ ...atom, mode: "c" }))],
});

const RULES = {
  types: [STANDARD.P, ...[..."NBRQK"].map((key) => hybrid(STANDARD[key]))],
  stalemate: "loss",
};

export default chessGame({
  id: "hybrid-hopper",
  title: "Hybrid Hopper",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => STANDARD_SETUP,
  repetition: 3,
  alphaBeta: true,
});
