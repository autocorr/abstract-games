// Raining Fish: chess with compulsory capture and no royal King, as in
// Losing Chess, and drops, as in Crazyhouse, except that a captured piece
// goes into the capturer's hand as a Fish, which can neither move nor
// capture. Pure: no DOM. The chess and the drops come from common/chess.
//
// All the rules of chess apply, except:
//   - The King is an ordinary piece: there is no check, the King may be
//     captured, and there is no castling (as in Losing Chess).
//   - If you can capture (en passant included) you must, though you may
//     choose which. Moves and drops are then illegal.
//   - Every captured piece, whatever it was (a Fish too), goes into the
//     capturer's hand as a Fish. Instead of moving, you may drop a Fish
//     from your hand onto any empty square. A Fish on the board never
//     moves or captures, but it blocks and can be captured.
//   - A player with no legal move wins (stalemate wins). With a Fish
//     in hand there is always a move, so this happens only to a player
//     with an empty hand whose pieces are all stuck (or all gone).
// Pawns promote to Queen, Rook, Bishop or Knight. There is no fifty-move
// rule; a position occurring three times draws, counting both hands.

import { chessGame, chessEvaluation, pieceImage } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { legalMoves, playMove, addToHand, isDrop, isEnPassant, ownerOf, typeOf, dropSlot, handCount, other } from "../../common/chess/rules.js";

const RULES = {
  types: [
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true, promote: ["Q", "R", "B", "N"] },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "K", name: "King", letter: "K", image: "K", value: 3, moves: KING },
    { key: "F", name: "Fish", letter: "F", value: 1, moves: [], fish: true },
  ],
  check: false,
  drops: ["F"],
};

// A Fish facing left, in the Cburnett manner: a white one has a white body
// and black ink; a black one a black body with white details.
function fishSvg(body, ink, detail) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45">` +
    `<g stroke="${ink}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">` +
    `<path d="M30,22.5 L39.5,14.5 C37.5,19.5 37.5,25.5 39.5,30.5 Z" fill="${body}"/>` +
    `<path d="M17,14 C19,9.5 25,8.5 28.5,11.5 L25,15 Z" fill="${body}"/>` +
    `<path d="M5.5,22.5 C9.5,15 16,12 22,12 C28,12 32.5,17 32.5,22.5 C32.5,28 28,33 22,33 C16,33 9.5,30 5.5,22.5 Z" fill="${body}"/>` +
    `<path d="M18.5,16.5 C21,19.5 21,25.5 18.5,28.5" fill="none" stroke="${detail}"/>` +
    `<path d="M9,25 C10.5,25.5 12,25.5 13,25" fill="none" stroke="${detail}"/>` +
    `<circle cx="12.5" cy="20" r="1.6" fill="${detail}" stroke="none"/>` +
    `</g></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const FISH = { 1: fishSvg("#ffffff", "#000000", "#000000"), 2: fishSvg("#000000", "#000000", "#ffffff") };

const isFish = (s, x) => Boolean(s.board.chess.types[typeOf(x)].fish);
const imageOf = (s, player, t) => (s.board.chess.types[t].fish ? FISH[player] : pieceImage(player, s.board.chess.types[t].image));

// Does `move` capture? (Drops never do.)
export function isCapture(s, move) {
  if (isDrop(s, move)) return false;
  const y = s.cells[move[1]];
  return (y !== 0 && ownerOf(y) !== ownerOf(s.cells[move[0]])) || isEnPassant(s, move);
}

// Fish in `player`'s hand.
function handFish(s, player) {
  return handCount(s, player, s.board.chess.byKey.F);
}

const base = chessGame({
  id: "raining-fish",
  title: "Raining Fish",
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

  // Every captured piece goes to the capturer's hand as a Fish. Pawn moves
  // and captures of pieces that can move are irreversible, so they reset
  // s.clock (and with it the repetition history); Fish captures and drops
  // are not.
  play(s, move) {
    const clock = s.clock;
    const drop = isDrop(s, move);
    const mover = drop ? 0 : s.cells[move[0]];
    const info = playMove(s, move);
    if (info.captured) addToHand(s, s.turn, "F");
    const pawnMove = mover && s.board.chess.types[typeOf(mover)].pawn;
    const reset = pawnMove || (info.captured && !isFish(s, info.captured));
    s.clock = reset ? 0 : clock + 1;
    return info;
  },

  // Having no move wins.
  noMoves: (s) => ({ winner: s.turn, reason: "stalemate" }),
  reasons: {
    stalemate: () => "Stalemate: the player with no legal move wins.",
  },

  // The AI: as in Losing Chess, material (pieces on the board and Fish in
  // hand) is a burden, so the chess evaluation is turned around. The
  // evaluate hook is added to the chess evaluation, hence the factor 2.
  alphaBeta: {
    evaluate: (s, player) => -2 * chessEvaluation(s, player) - 100 * (handFish(s, player) - handFish(s, other(player))),
  },
});

// "White to move. You must capture." when a capture is compulsory.
const game = {
  ...base,

  turnHint(s, scheme) {
    const hint = base.turnHint(s, scheme);
    return hint && s.phase === "move" && s.mustCapture ? `${hint} You must capture.` : hint;
  },

  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) {
      const x = s.cells[id];
      if (x) out.push({ id, player: ownerOf(x), image: imageOf(s, ownerOf(x), typeOf(x)) });
    }
    return out;
  },

  hands(s) {
    const t = s.board.chess.byKey.F;
    return [2, 1].map((player) => ({
      player,
      side: player === 2 ? "top" : "bottom",
      slots: [{ id: dropSlot(s, player, t), image: FISH[player], name: "Fish", count: handCount(s, player, t) }],
    }));
  },
};

export default game;

// For tests.
export const internals = { RULES, FISH };
