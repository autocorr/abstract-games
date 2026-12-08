// Avalanche Chess (Ralph Betza, 1977): after each move you push one of your
// opponent's Pawns a square forward. Pure: no DOM; the chess comes from
// common/chess.
//
// The rules, in their balanced form:
// - A turn is a Chess move (it may not leave your King in check), then a
//   push: one of the opponent's Pawns one square straight forward (toward
//   the pusher) onto an empty square. The push is compulsory when there is
//   one; with none, the turn ends after the move.
// - White's first turn has no push.
// - A push that puts the pusher's own King in check loses, even if it also
//   checkmates. A Pawn pushed to its last rank is promoted by its owner, and
//   if the new piece checks the pusher, the pusher loses too.
// - No en passant.
// - Checkmate wins (in check at the start of a turn with no legal move);
//   stalemate draws, as do 50 turns each without a capture or Pawn move
//   (pushes count), and a position occurring three times at the start of
//   a turn.
//
// s.half is 0 on a turn's move and 1 on its push; s.turns counts the turns
// played.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { WHITE, other, inCheck, legalMoves, playMove, ownerOf, typeOf } from "../../common/chess/rules.js";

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

// Whether the turn under way is White's first, which has no push.
const firstTurn = (s) => s.turns === 0 && s.turn === WHITE;

// The pushes open to `player`: each of the opponent's Pawns one square
// forward onto an empty square.
export function pushes(s, player) {
  const r = s.board.chess, cells = s.cells, out = [];
  for (let from = 0; from < cells.length; from++) {
    const x = cells[from];
    if (!x || ownerOf(x) === player || !r.types[typeOf(x)].pawn) continue;
    const to = s.board.at(r.col[from], r.row[from] + (ownerOf(x) === WHITE ? 1 : -1));
    if (to >= 0 && !cells[to]) out.push([from, to]);
  }
  return out;
}

const base = chessGame({
  id: "avalanche-chess",
  title: "Avalanche Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  fiftyMoves: 100,   // plies; a turn with a push resets the clock, so in effect turns
  repetition: 3,
  reasons: {
    fifty: () => "50 turns each without a capture or Pawn move.",
    pushCheck: (loser) => `${loser}'s push put their own King in check.`,
  },
  init(s) {
    s.half = 0;
    s.turns = 0;
    s.moveLast = null;   // the turn's move's squares, once it has a push
  },
  moves: (s, player) => (s.half === 1 ? pushes(s, player) : legalMoves(s, player, null)),
  play(s, move) {
    if (s.half === 0) s.moveLast = null;
    const info = playMove(s, move);
    s.ep = -1;
    s.epPawn = -1;
    return info;
  },
  // A push after the move, except on White's first turn.
  again(s) {
    if (s.half === 1 || firstTurn(s)) return false;
    s.half = 1;
    s.moveLast = s.last;
    return true;
  },
  afterMove(s) {
    const pushed = s.half === 1;
    s.half = 0;
    s.turns++;
    return pushed && inCheck(s, s.turn) ? { winner: other(s.turn), reason: "pushCheck" } : null;
  },
  // The turn's move is tinted too, and before the push a check it gives
  // shows on the opponent's King.
  markers(s) {
    const out = s.moveLast ? s.moveLast.map((id) => ({ id, kind: "tint" })) : [];
    if (s.winner === null && s.half === 1 && s.phase === "move" && inCheck(s, other(s.turn))) {
      out.push({ id: s.royal[other(s.turn)], kind: "check" });
    }
    return out;
  },
  alphaBeta: {
    key: (s) => s.half + (s.turns ? "" : "f"),
  },
});

// Whose choice a promotion is: a pushed Pawn's owner's.
const pushPromotion = (s) => s.phase === "promote" && s.half === 1;

const game = {
  ...base,
  refresh(s) {
    s.half = 0;
    s.moveLast = null;
    return base.refresh(s);
  },
  toMove: (s) => (pushPromotion(s) ? other(s.turn) : base.toMove(s)),

  // A move that checks before the push is marked "+" too.
  moveText(s, move) {
    const text = base.moveText(s, move);
    if (s.half !== 0 || !Array.isArray(move)) return text;
    const after = base.clone(s);
    base.applyMove(after, move);
    const pushing = after.winner === null && after.turn === s.turn && after.half === 1 && after.phase === "move";
    return pushing && inCheck(after, other(s.turn)) ? text + "+" : text;
  },

  // "White to move.", "White to push a Black Pawn. Check!", "Black: choose
  // a piece to promote to.", and the fifty-turn countdown near its end.
  turnHint(s, scheme) {
    if (s.winner !== null) return "";
    const names = (scheme && scheme.players) || base.players;
    if (s.phase === "promote") return `${names[game.toMove(s)].name}: choose a piece to promote to.`;
    if (s.half === 0) return base.turnHint(s, scheme).replace("move each", "turn each").replace("moves each", "turns each");
    const parts = [`${names[s.turn].name} to push a ${names[other(s.turn)].name} Pawn.`];
    if (inCheck(s, other(s.turn))) parts.push("Check!");
    return parts.join(" ");
  },
};

export default game;
