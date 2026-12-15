// Pair Switch: chess in which every move ends with a swap. After you move a
// piece, it trades squares with another of your pieces (the King included).
// Pure: no DOM; the chess comes from common/chess.
//
// A move is [from, to, partner]: the piece on `from` makes a chess move to
// `to` (castling is the King's move, and the King then swaps), and then it
// and the piece on `partner` (another of the mover's pieces, as they stand
// after the move) trade squares. The swap is part of the move: no move may
// leave the mover's King attacked once the swap is made, so a King may not
// be swapped into check, and a move may be legal only for its swap (e.g.
// one that swaps the King out of check). A player with no other piece moves
// without a swap, as [from, to].
//
// After the swap: a Pawn standing on its last rank promotes (whether it
// moved or was swapped there; at most one can); a double step leaves an en
// passant square only while a Pawn of the mover's still stands where the
// double step landed; castling rights go for any square the swap touched;
// the fifty-move clock restarts when either piece is a Pawn.

import { chessGame } from "../../common/chess/game.js";
import {
  attacked, pseudoMoves, castlingMoves, castleOf, isEnPassant, playMove, notation, ownerOf, typeOf, other,
  WHITE, standardTypes, STANDARD_CASTLING, STANDARD_SETUP,
} from "../../common/chess/rules.js";

const RULES = {
  types: standardTypes(),
  castling: STANDARD_CASTLING,
};

// Make the chess move [from, to] on the cells only, call fn(landing), and
// take it back. landing: the square the moving piece ends on (the King's,
// for castling).
function trial(s, from, to, castle, fn) {
  const cells = s.cells;
  if (castle) {
    const king = cells[castle.king], rook = cells[castle.rook];
    cells[castle.king] = 0;
    cells[castle.rook] = 0;
    cells[castle.kingTo] = king;
    cells[castle.rookTo] = rook;
    fn(castle.kingTo);
    cells[castle.kingTo] = 0;
    cells[castle.rookTo] = 0;
    cells[castle.king] = king;
    cells[castle.rook] = rook;
    return;
  }
  const moving = cells[from], captured = cells[to];
  let epSq = -1, epPiece = 0;
  if (isEnPassant(s, [from, to])) {
    const r = s.board.chess;
    epSq = s.epPawn >= 0 ? s.epPawn : s.board.at(r.col[to], r.row[from]);
    epPiece = cells[epSq];
    cells[epSq] = 0;
  }
  cells[to] = moving;
  cells[from] = 0;
  fn(to);
  cells[from] = moving;
  cells[to] = captured;
  if (epSq >= 0) cells[epSq] = epPiece;
}

// The legal moves of `player`: every chess move (ignoring check) with every
// swap that leaves the King safe.
function moves(s, player) {
  const cells = s.cells, enemy = other(player), royal = s.royal[player];
  const base = castlingMoves(s, player);
  pseudoMoves(s, player, base);
  let own = 0;
  for (let sq = 0; sq < cells.length; sq++) if (cells[sq] && ownerOf(cells[sq]) === player) own++;
  const out = [];
  for (const [from, to] of base) {
    const castle = from === royal ? castleOf(s, [from, to]) : null;
    trial(s, from, to, castle, (landing) => {
      const king = from === royal ? landing : royal;
      if (own === 1) {
        if (!attacked(s, king, enemy)) out.push([from, to]);
        return;
      }
      const moved = cells[landing];
      for (let q = 0; q < cells.length; q++) {
        const y = cells[q];
        if (q === landing || !y || ownerOf(y) !== player) continue;
        cells[landing] = y;
        cells[q] = moved;
        const k = king === landing ? q : king === q ? landing : king;
        if (!attacked(s, k, enemy)) out.push([from, to, q]);
        cells[q] = y;
        cells[landing] = moved;
      }
    });
  }
  return out;
}

function play(s, move) {
  const [from, to, q] = move;
  const info = playMove(s, [from, to]);
  if (q === undefined) return info;
  const r = s.board.chess, cells = s.cells, player = ownerOf(cells[info.landing]);
  const a = cells[info.landing], b = cells[q];
  cells[info.landing] = b;
  cells[q] = a;
  if (s.royal[player] === info.landing) s.royal[player] = q;
  else if (s.royal[player] === q) s.royal[player] = info.landing;
  if (s.castling) {
    for (const def of r.castling) if (def.king === q || def.rook === q) s.castling &= ~def.bit;
  }
  if (s.epPawn >= 0 && !r.types[typeOf(cells[s.epPawn])].pawn) {
    s.ep = -1;
    s.epPawn = -1;
  }
  if (r.types[typeOf(b)].pawn) s.clock = 0;
  s.last = [...s.last, q];
  const lastRow = player === WHITE ? r.rows - 1 : 0;
  s.pending = -1;
  for (const sq of [info.landing, q]) {
    const type = r.types[typeOf(cells[sq])];
    if (type.pawn && type.promote && r.row[sq] === lastRow) s.pending = sq;
  }
  return { ...info, promote: s.pending >= 0 };
}

// Chess notation for the move, then the partner it swapped with: "Nf3/Qd1",
// "e4/Ke1", "O-O/Rf1".
function notate(s, move, legal) {
  const text = notation(s, [move[0], move[1]], legal);
  if (move.length < 3) return text;
  const x = s.cells[move[2]], type = s.board.chess.types[typeOf(x)];
  return `${text}/${type.letter || "P"}${s.board.cells[move[2]].tags.name}`;
}

// The partner the AI's quiescence search follows a capture with: a piece of
// the mover's type (the swap then changes nothing), else the first of the
// mover's other pieces. Following every swap after every capture multiplies
// the quiescence search by the number of pieces.
function plainPartner(s, from) {
  const cells = s.cells, x = cells[from], player = ownerOf(x);
  let first = -1;
  for (let q = 0; q < cells.length; q++) {
    const y = cells[q];
    if (q === from || !y || ownerOf(y) !== player) continue;
    if (y === x) return q;
    if (first < 0) first = q;
  }
  return first;
}

const base = chessGame({
  id: "pair-switch",
  title: "Pair Switch",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => STANDARD_SETUP,
  moves,
  play,
  notation: notate,
  repetition: 3,
  alphaBeta: true,
});

// Captures and promotions are noisy only with their plain partner (see
// plainPartner).
const noisy = base.alphaBeta.noisy;
const game = {
  ...base,
  alphaBeta: {
    ...base.alphaBeta,
    noisy: (s, move) => noisy(s, move) && (typeof move === "string" || move.length < 3 || move[2] === plainPartner(s, move[0])),
  },
};

export default game;

// For tests.
export const internals = { RULES };
