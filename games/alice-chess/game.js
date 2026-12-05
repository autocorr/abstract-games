// Alice Chess, by V. R. Parton (1953): chess on two boards, A and B, named
// for Lewis Carroll's Through the Looking-Glass. Pure: no DOM; the chess
// comes from common/chess.
//
// All pieces start on board A. A piece moves as in chess on the board it
// stands on, where pieces on the other board neither block nor can be
// captured, and then passes "through the looking glass" to the same square
// on the other board, which must be empty. A capture takes a piece on the
// mover's board only. As Wikipedia states the rules: you may not be in
// check on the board you move on after the move but before the transfer
// (so a King cannot step into check and transfer out of it, and a piece
// pinned on its board stays pinned), nor on either board after the
// transfer. Check is only by pieces on the King's board. Castling is played
// on board A as in chess (not out of, through or into check there), and
// both King and Rook transfer, so their squares on board B must be empty.
// En passant is excluded (the usual choice). A Pawn promotes on reaching
// the last rank and the new piece transfers. Stalemate draws, as do 50
// moves each without a capture or pawn move and threefold repetition.
//
// One board shows both: a square never holds a piece on each board, since
// a move empties its square on the board it is played on and needs the
// square on the other board empty. Board B is a second set of piece types
// (keys "AP" etc. on A, "BP" etc. on B) that each turn into the other when
// they move (`becomes`), so the piece codes alone hold the whole position.
//
// The color schemes show which board a piece is on: "Translucent" (the
// default) draws the usual pieces on a Lichess board, those on board B
// translucent; "Colored" draws the outline Cburnett pieces in a dark shade
// of their player's color on board A and a light shade on board B, on a
// neutral gray board (Grounded Chess's palette), and names the players
// after their colors.

import { chessGame, BOARD_SCHEMES } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn } from "../../common/chess/movement.js";
import { pieceSvg } from "../../common/pieces/cburnett/outline.js";
import {
  WHITE, other, ownerOf, typeOf, attacked, pseudoMoves, castlingMoves, castleOf, playMove, turnedOver,
} from "../../common/chess/rules.js";

export const A = 0, B = 1;
const BOARDS = { [A]: "A", [B]: "B" };

const BASE = [
  { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true },
  { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
  { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
  { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK },
  { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
  { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
];
const PROMOTE_TO = ["Q", "R", "B", "N"];

// Each type on each board. A Pawn's promotion list is for the type it has
// become on landing, so names the pieces of its own board.
const RULES = {
  types: [A, B].flatMap((on) => BASE.map((t) => ({
    ...t,
    key: BOARDS[on] + t.key,
    glass: on,
    becomes: BOARDS[1 - on] + t.key,
    ...(t.pawn ? { promote: PROMOTE_TO.map((k) => BOARDS[on] + k) } : {}),
    ...(on === A && t.key === "R" ? { castler: true } : {}),
  }))),
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
};

// The board a piece code stands on.
export const boardOf = (s, x) => s.board.chess.types[typeOf(x)].glass;

// The pieces on board `on` alone, as a state for rules.js's move and
// attack tests (which read only board, cells, ep and castling).
function view(s, on, cells = s.cells) {
  const only = cells.map((x) => (x && s.board.chess.types[typeOf(x)].glass === on ? x : 0));
  return { board: s.board, cells: only, ep: -1, castling: s.castling };
}

// Is `player`'s King on `cells` attacked on its own board?
function kingAttacked(s, cells, player, sq) {
  return attacked(view(s, boardOf(s, cells[sq]), cells), sq, other(player));
}

// Whether `move`, from board `on`, is legal: its square on the other
// board is empty, and the mover is not in check on board `on` before the
// transfer, nor on either board after it.
function legal(s, on, move, castle) {
  const r = s.board.chess, cells = s.cells, [from, to] = move;
  const moving = cells[from], player = ownerOf(moving);
  const before = cells.slice(), after = cells.slice();
  let king = s.royal[player];
  if (castle) {
    const rook = cells[castle.rook];
    if (cells[castle.kingTo] || cells[castle.rookTo]) return false;   // empty on board B
    for (const c of [before, after]) c[castle.king] = c[castle.rook] = 0;
    before[castle.kingTo] = moving;
    before[castle.rookTo] = rook;
    after[castle.kingTo] = turnedOver(r, moving);
    after[castle.rookTo] = turnedOver(r, rook);
    king = castle.kingTo;
  } else {
    const y = cells[to];
    if (y && boardOf(s, y) !== on) return false;   // occupied on the other board
    before[from] = after[from] = 0;
    before[to] = moving;
    after[to] = turnedOver(r, moving);
    if (from === king) king = to;
  }
  if (king < 0) return true;
  if (boardOf(s, before[king]) === on && kingAttacked(s, before, player, king)) return false;
  return !kingAttacked(s, after, player, king);
}

export function legalMoves(s, player) {
  const out = [];
  for (const on of [A, B]) {
    const v = view(s, on);
    for (const move of castlingMoves(v, player)) {
      if (legal(s, on, move, castleOf(s, move))) out.push(move);
    }
    for (const move of pseudoMoves(v, player)) {
      if (legal(s, on, move, null)) out.push(move);
    }
  }
  return out;
}

export function inCheck(s, player) {
  const sq = s.royal[player];
  return sq >= 0 && kingAttacked(s, s.cells, player, sq);
}

// rules.js plays the move (the piece turns into its other-board type); en
// passant is excluded, so no square is left open to it.
function play(s, move) {
  const info = playMove(s, move);
  s.ep = -1;
  return info;
}

// Pieces on board B are drawn translucent in the default scheme.
const B_OPACITY = 0.5;

// The Colored scheme: each player's color in a dark shade (board A) and a
// light one (board B), on a neutral "stone" board: [light, dark].
const SIDES = [["Vermilion", "#d55e00", "#f7c09a"], ["Blue", "#0072b2", "#a6d3f0"]];
const STONE = ["#e4e1da", "#a8a49c"];

function coloredScheme() {
  const players = {}, images = {};
  SIDES.forEach(([name, dark, light], i) => {
    const p = i + 1;
    players[p] = { name, fill: dark, mark: "#ffffff" };
    images[p] = {};
    for (const t of BASE) {
      images[p][BOARDS[A] + t.key] = pieceSvg(t.image, dark);
      images[p][BOARDS[B] + t.key] = pieceSvg(t.image, light);
    }
  });
  return { name: "Colored", players, images, cellFill: (cell) => STONE[cell.tags.dark ? 1 : 0] };
}

export const COLOR_SCHEMES = {
  translucent: { ...BOARD_SCHEMES.brown, name: "Translucent" },
  colored: coloredScheme(),
};

const game = chessGame({
  id: "alice-chess",
  title: "Alice Chess",
  url: import.meta.url,
  colorSchemes: COLOR_SCHEMES,
  rules: () => RULES,
  setup: () => [
    ["AR", "AN", "AB", "AQ", "AK", "AB", "AN", "AR"],
    Array(8).fill("AP"),
  ],
  repetition: 3,
  alphaBeta: true,
  moves: legalMoves,
  inCheck,
  play,
});

const piecesOf = game.piecesOf;
game.piecesOf = (s, style, scheme) => {
  const images = scheme && scheme.images;
  if (!images) return piecesOf(s).map((p) => (boardOf(s, s.cells[p.id]) === B ? { ...p, opacity: B_OPACITY } : p));
  const types = s.board.chess.types;
  return piecesOf(s).map((p) => ({ ...p, image: images[p.player][types[typeOf(s.cells[p.id])].key] }));
};

export default game;

// For tests.
export const internals = { RULES };
