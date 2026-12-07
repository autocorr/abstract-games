// Knight Relay Chess (Mannis Charosh, 1972): chess in which Knights relay
// their power. Pure: no DOM; the chess comes from common/chess.
//
// Any piece but a King or Knight that a friendly Knight defends (stands a
// Knight's move from) may also move or capture as a Knight, for as long as
// it stays defended. Knights cannot capture, cannot be captured and so never
// give check. A Pawn may not use relayed power to move or capture onto its
// first or last rank (so it never promotes that way, and gives no check to
// a King on either rank that way); a Pawn relayed back to its starting rank
// may double-step again. There is no en passant. Otherwise the rules of
// chess: castling (not out of, through or into check, relayed attacks
// included), promotion, checkmate, stalemate draws, the fifty-move rule and
// threefold repetition.
//
// Move generation is rules.js's pseudo-moves (Knights as move-only leapers,
// so its attack index ignores them) plus the relayed Knight moves, less
// captures of Knights, tested for check against attacks that include
// relayed ones.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, leap, pawn } from "../../common/chess/movement.js";
import {
  attacked, pseudoMoves, castlingMoves, castleOf, playMove, notation, ownerOf, typeOf, pieceCode, other,
} from "../../common/chess/rules.js";

const RULES = {
  types: [
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK, castler: true },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: [leap(1, 2, { mode: "m" })] },
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), promote: ["Q", "R", "B", "N"], pawn: true },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
};

const KING_T = 1, KNIGHT_T = 5;   // type indices (from 1, in RULES.types order)

// The squares a Knight's move from each square, per board.
const JUMPS = new WeakMap();
function jumps(board) {
  let out = JUMPS.get(board);
  if (!out) {
    out = board.cells.map(({ coord: { col, row } }) =>
      [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
        .map(([dc, dr]) => board.at(col + dc, row + dr)).filter((id) => id >= 0));
    JUMPS.set(board, out);
  }
  return out;
}

// Does a Knight of `player` defend square `sq`?
export function relayed(s, sq, player) {
  const knight = pieceCode(KNIGHT_T, player);
  return jumps(s.board)[sq].some((q) => s.cells[q] === knight);
}

// Is the piece on `sq` (of `player`) one that takes relayed power, and is it
// relayed now?
function hasRelay(s, sq, player) {
  const t = typeOf(s.cells[sq]);
  return t !== KING_T && t !== KNIGHT_T && relayed(s, sq, player);
}

// Is `sq` attacked by `by`, by ordinary moves or relayed Knight power?
export function relayAttacked(s, sq, by) {
  if (attacked(s, sq, by)) return true;
  const r = s.board.chess, cells = s.cells;
  const edge = r.row[sq] === 0 || r.row[sq] === r.rows - 1;
  for (const p of jumps(s.board)[sq]) {
    const x = cells[p];
    if (!x || ownerOf(x) !== by) continue;
    if (edge && r.types[typeOf(x)].pawn) continue;
    if (hasRelay(s, p, by)) return true;
  }
  return false;
}

const inCheck = (s, player) => s.royal[player] >= 0 && relayAttacked(s, s.royal[player], other(player));

// Would `move` leave `player`'s King attacked?
function leavesInCheck(s, move, player) {
  const cells = s.cells, [from, to] = move, enemy = other(player);
  const royal = s.royal[player];
  const castle = from === royal ? castleOf(s, move) : null;
  if (castle) {
    const k = cells[castle.king], rook = cells[castle.rook];
    cells[castle.king] = 0;
    cells[castle.rook] = 0;
    cells[castle.kingTo] = k;
    cells[castle.rookTo] = rook;
    const bad = relayAttacked(s, castle.kingTo, enemy);
    cells[castle.kingTo] = 0;
    cells[castle.rookTo] = 0;
    cells[castle.king] = k;
    cells[castle.rook] = rook;
    return bad;
  }
  const moving = cells[from], captured = cells[to];
  cells[to] = moving;
  cells[from] = 0;
  const bad = relayAttacked(s, from === royal ? to : royal, enemy);
  cells[from] = moving;
  cells[to] = captured;
  return bad;
}

// The legal moves of `player`.
function moves(s, player) {
  const r = s.board.chess, cells = s.cells, enemy = other(player);
  const candidates = castlingMoves(s, player)
    .filter((m) => !castleOf(s, m).pass.some((sq) => relayAttacked(s, sq, enemy)));
  pseudoMoves(s, player, candidates);
  const J = jumps(s.board), lastRow = r.rows - 1;
  for (let from = 0; from < cells.length; from++) {
    const x = cells[from];
    if (!x || ownerOf(x) !== player || !hasRelay(s, from, player)) continue;
    const isPawn = r.types[typeOf(x)].pawn;
    for (const to of J[from]) {
      if (isPawn && (r.row[to] === 0 || r.row[to] === lastRow)) continue;
      const y = cells[to];
      if (!y || ownerOf(y) !== player) candidates.push([from, to]);
    }
  }
  return candidates.filter((m) => {
    const y = cells[m[1]];
    if (y && ownerOf(y) !== player && typeOf(y) === KNIGHT_T) return false;   // immune
    return !leavesInCheck(s, m, player);
  });
}

// No en passant: forget the square a double step passed.
function play(s, move) {
  const info = playMove(s, move);
  s.ep = -1;
  s.epPawn = -1;
  return info;
}

// A Pawn's relayed move to an empty square names its file ("ec7"), as a
// capture does, so it does not read as an ordinary Pawn move.
function notate(s, move, legal) {
  const text = notation(s, move, legal);
  const r = s.board.chess, [from, to] = move;
  const name = (sq) => s.board.cells[sq].tags.name;
  if (r.types[typeOf(s.cells[from])].pawn && r.col[from] !== r.col[to] && text === name(to)) {
    return name(from).match(/^[a-z]+/)[0] + text;
  }
  return text;
}

// Knights' squares hatched (they cannot capture or be captured), and an L
// at each corner of the square of a piece with relayed power.
function positionMarkers(s) {
  const out = [];
  s.cells.forEach((x, sq) => {
    if (!x) return;
    if (typeOf(x) === KNIGHT_T) out.push({ id: sq, kind: "shade", fine: true });
    else if (hasRelay(s, sq, ownerOf(x))) out.push({ id: sq, kind: "corners" });
  });
  return out;
}

// A relayed move: a Knight's move by any piece but a Knight.
function relayMove(s, move) {
  if (!Array.isArray(move) || move.length !== 2) return false;
  const [from, to] = move, r = s.board.chess, x = s.cells[from];
  if (!x || typeOf(x) === KNIGHT_T) return false;
  const dc = Math.abs(r.col[to] - r.col[from]), dr = Math.abs(r.row[to] - r.row[from]);
  return dc * dr === 2;
}

const base = chessGame({
  id: "knight-relay-chess",
  title: "Knight Relay Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  moves,
  inCheck,
  play,
  notation: notate,
  positionMarkers,
  repetition: 3,
  alphaBeta: true,
});

// Relayed moves' targets are drawn in a darker green.
const game = { ...base, strongTarget: relayMove };

export default game;
