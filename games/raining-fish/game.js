// Raining Fish: chess with compulsory capture and no royal King, as in
// Losing Chess, in which every capture rains a Fish onto the board: an
// immobile piece that can neither move nor capture. Pure: no DOM. The chess
// comes from common/chess.
//
// All the rules of chess apply, except:
//   - The King is an ordinary piece: there is no check, the King may be
//     captured, there is no castling, and a Pawn may promote to a King
//     (as in Losing Chess).
//   - If you can capture (en passant included) you must, though you may
//     choose which.
//   - When you capture a piece other than a Fish, you gain a Fish and must
//     at once drop it onto any empty square, as the second ply of your turn
//     (after any promotion). A captured Fish is out of the game. A Fish
//     never moves or captures, but it blocks and can be captured.
//   - A player with no legal move wins (stalemate wins).
// Pawns promote to Queen, Rook, Bishop, Knight or King. There is no fifty-move
// rule; a position occurring three times draws. Every capture is
// irreversible (a piece that moves becomes a Fish, a Fish leaves the game).
//
// A drop is the one-cell move [to]; s.dropping is set between a capture
// and its drop. There are no hands: a Fish is never held past the turn.

import { chessGame, chessEvaluation, pieceImage } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { legalMoves, playMove, notation, isEnPassant, ownerOf, typeOf, pieceCode, WHITE, BLACK } from "../../common/chess/rules.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const RULES = {
  types: [
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true, promote: ["Q", "R", "B", "N", "K"] },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "K", name: "King", letter: "K", image: "K", value: 3, moves: KING },
    { key: "F", name: "Fish", letter: "F", value: 1, moves: [], fish: true },
  ],
  check: false,
};

// A Fish, in the Cburnett manner: two crossing arcs and a forked tail,
// drawn facing left, then tilted 45 degrees nose up and moved up and left
// to centre it optically (halfway between the centre of its bounding box
// and its centre of area, as the thin tail weighs little). A white one has
// a white body and black ink; a black one a black body with a white eye.
function fishSvg(body, ink, detail) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45">` +
    `<g transform="translate(-1.35 -1.35) rotate(45 22.5 22.5)" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">` +
    `<path d="M30,22.5 L40,14 L38,22.5 L40,31 Z" fill="${body}"/>` +
    `<path d="M5,22.5 Q19,6 34,22.5 Q19,39 5,22.5 Z" fill="${body}"/>` +
    `<circle cx="12" cy="20.5" r="1.7" fill="${detail}" stroke="none"/>` +
    `</g></svg>`;
  return svgImage(svg);
}
const FISH = { 1: fishSvg("#ffffff", "#000000", "#000000"), 2: fishSvg("#000000", "#000000", "#ffffff") };

const isFish = (s, x) => Boolean(s.board.chess.types[typeOf(x)].fish);
const imageOf = (s, player, t) => (s.board.chess.types[t].fish ? FISH[player] : pieceImage(player, s.board.chess.types[t].image));
const isDropMove = (move) => move.length === 1;

// Does `move` capture? (Drops never do.)
export function isCapture(s, move) {
  if (isDropMove(move)) return false;
  const y = s.cells[move[1]];
  return (y !== 0 && ownerOf(y) !== ownerOf(s.cells[move[0]])) || isEnPassant(s, move);
}

// The drops: every empty square.
function dropMoves(s) {
  const out = [];
  for (let to = 0; to < s.cells.length; to++) if (!s.cells[to]) out.push([to]);
  return out;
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
  init(s) { s.dropping = false; },

  // The drop after a capture; otherwise compulsory capture: the legal
  // captures if there are any.
  moves(s, player) {
    if (s.dropping) {
      s.mustCapture = false;
      return dropMoves(s);
    }
    const all = legalMoves(s, player);
    const captures = all.filter((m) => isCapture(s, m));
    s.mustCapture = captures.length > 0;
    return s.mustCapture ? captures : all;
  },

  // A capture of a piece that is not a Fish brings a drop.
  play(s, move) {
    if (isDropMove(move)) {
      const [to] = move;
      s.cells[to] = pieceCode(s.board.chess.byKey.F, s.turn);
      s.dropping = false;
      s.ep = -1;
      s.clock++;
      s.last = [...(s.last || []), to];
      s.pending = -1;
      return { castle: null, captured: 0, landing: to, promote: false, drop: s.board.chess.byKey.F };
    }
    const info = playMove(s, move);
    s.dropping = Boolean(info.captured) && !isFish(s, info.captured);
    return info;
  },
  again: (s) => s.dropping,

  notation: (s, move, legal) => (isDropMove(move) ? "F@" + s.board.cells[move[0]].tags.name : notation(s, move, legal)),

  // Having no move wins.
  noMoves: (s) => ({ winner: s.turn, reason: "stalemate" }),
  reasons: {
    stalemate: () => "Stalemate: the player with no legal move wins.",
  },

  // The AI: as in Losing Chess, material is a burden, so the chess
  // evaluation is turned around. The evaluate hook is added to the chess
  // evaluation, hence the factor 2.
  alphaBeta: {
    evaluate: (s, player) => -2 * chessEvaluation(s, player),
    key: (s) => (s.dropping ? "drop" : ""),
  },
});

// The squares of the pieces that the other side could capture, for either
// side (en passant only for the player to move, the one who could make it).
export function capturable(s) {
  const out = new Set();
  for (const p of [WHITE, BLACK]) {
    for (const m of legalMoves(s, p)) {
      if (p !== s.turn && isEnPassant(s, m)) continue;
      const y = s.cells[m[1]];
      if (y && ownerOf(y) !== p) out.add(m[1]);
      else if (isEnPassant(s, m)) {
        const r = s.board.chess;
        out.add(s.epPawn >= 0 ? s.epPawn : s.board.at(r.col[m[1]], r.row[m[0]]));
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

// No hand panels: a Fish is dropped as soon as it is won.
const { hands, ...rest } = base;

const game = {
  ...rest,

  // Drops are quiet, and come after captures in the search's move order.
  alphaBeta: {
    ...base.alphaBeta,
    noisy: (s, move) => !isDropMove(move) && base.alphaBeta.noisy(s, move),
    order: (s, move) => (isDropMove(move) ? 0 : base.alphaBeta.order(s, move)),
  },

  // "White to move. You must capture." when a capture is compulsory;
  // "White: drop your Fish." after a capture.
  turnHint(s, scheme) {
    const hint = base.turnHint(s, scheme);
    if (!hint || s.phase !== "move") return hint;
    if (s.dropping) return `${((scheme && scheme.players) || base.players)[s.turn].name}: drop your Fish on an empty square.`;
    return s.mustCapture ? `${hint} You must capture.` : hint;
  },

  // A player aid: an L at each corner of a piece's square, as in Knight
  // Relay Chess, for every piece that can be captured.
  markerAid: "Capturable pieces",
  aidMarkers: (s) => capturable(s).map((id) => ({ id, kind: "corners" })),

  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) {
      const x = s.cells[id];
      if (x) out.push({ id, player: ownerOf(x), image: imageOf(s, ownerOf(x), typeOf(x)) });
    }
    return out;
  },
};

export default game;

// For tests.
export const internals = { RULES, FISH };
