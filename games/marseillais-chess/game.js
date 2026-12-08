// Marseillais Chess (Marseille, c. 1920; balanced by Robert Bruce, 1963):
// chess in which each turn is two moves, by the same piece or two. Pure:
// no DOM; the chess comes from common/chess.
//
// The modern, balanced rules:
// - White's first turn is a single move.
// - A move that gives check ends the turn: a check on the first move means
//   no second move. A player in check must escape it with the first move,
//   and neither move may leave the mover's own King in check.
// - Castling is one move.
// - En passant is open only against a double step that was the last move
//   of a turn (a second move, or a single move: White's first, or one that
//   gave check), and only with the first move of the reply.
// - A mover with no legal second move ends the turn after one.
// - Checkmate wins (in check at the start of a turn with no legal first
//   move); stalemate draws, as do 50 turns each without a capture or pawn
//   move, and a position occurring three times at the start of a turn.
//
// s.half is 0 on a turn's first move and 1 on its second; s.turns counts
// the turns played; s.quiet the turns since a capture or pawn move.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { WHITE, other, inCheck, playMove } from "../../common/chess/rules.js";

const FIFTY = 100;   // turns (50 each) without a capture or pawn move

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
};

// Whether the turn under way is White's first, which is a single move.
const firstTurn = (s) => s.turns === 0 && s.turn === WHITE;

const base = chessGame({
  id: "marseillais-chess",
  title: "Marseillais Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  fiftyMoves: 0,   // counted in turns, below
  repetition: 3,
  reasons: {
    fifty: () => "50 turns each without a capture or Pawn move.",
  },
  init(s) {
    s.half = 0;
    s.turns = 0;
    s.quiet = 0;
    s.reset = false;     // a capture or pawn move this turn
    s.firstLast = null;  // the turn's first move's squares, once it has a second
  },
  play(s, move) {
    if (s.half === 0) s.firstLast = null;
    const info = playMove(s, move);
    if (s.clock === 0) s.reset = true;
    return info;
  },
  // A second move, unless this was White's first turn, the second move
  // already, or a check. A double step on the first move can't be taken
  // en passant.
  again(s) {
    if (s.half === 1 || firstTurn(s) || inCheck(s, other(s.turn))) return false;
    s.half = 1;
    s.firstLast = s.last;
    s.ep = -1;
    s.epPawn = -1;
    return true;
  },
  afterMove(s) {
    s.half = 0;
    s.turns++;
    s.quiet = s.reset ? 0 : s.quiet + 1;
    s.reset = false;
    return s.quiet >= FIFTY ? { winner: 0, reason: "fifty" } : null;
  },
  // The turn's first move is tinted too.
  markers: (s) => (s.firstLast ? s.firstLast.map((id) => ({ id, kind: "tint" })) : []),
  alphaBeta: {
    key: (s) => s.half + (s.turns ? "" : "f"),
  },
});

const game = {
  ...base,
  refresh(s) {
    s.half = 0;
    s.reset = false;
    s.firstLast = null;
    return base.refresh(s);
  },

  // "White to move (1 of 2). Check!", and the fifty-turn countdown near
  // its end.
  turnHint(s, scheme) {
    if (s.winner !== null || s.phase !== "move") return base.turnHint(s, scheme);
    const name = ((scheme && scheme.players) || base.players)[s.turn].name;
    const parts = [firstTurn(s) ? `${name} to move (one move on the first turn).` : `${name} to move (${s.half + 1} of 2).`];
    if (inCheck(s, s.turn)) parts.push("Check!");
    const left = Math.ceil((FIFTY - s.quiet) / 2);
    if (left <= 10) parts.push(`Draw in ${left} ${left === 1 ? "turn" : "turns"} each without a capture or Pawn move.`);
    return parts.join(" ");
  },
};

export default game;

export const internals = { FIFTY };
