// Annan Chess: Crazyhouse with the empowering rule of Annan Shogi. Pure: no
// DOM; the chess and the drops come from common/chess.
//
// Crazyhouse as Lichess plays it (see Coffeehouse): a captured piece goes
// into the capturer's hand, a promoted piece going back as a Pawn, and a
// player may drop a piece from hand onto any empty square instead of moving
// (Pawns not on the first or last rank). Checkmate wins, stalemate draws,
// threefold repetition draws (counting both hands), and there is no
// fifty-move rule.
//
// Annan's rule: a piece with a friendly piece directly behind it (one
// square toward its owner's side) moves and captures only as that piece
// does, the King included, and as a King it stays royal. Attacks, and so
// check, follow the same rule, so a move or capture that changes which
// piece stands behind another can give or answer check.
//
// - A Pawn moving as another piece may reach its first or last rank; on the
//   last it promotes. Only a Pawn promotes.
// - Only a Pawn moving as a Pawn double-steps (from its second rank), is
//   captured en passant after a double step, or captures en passant. A
//   piece moving as a Pawn steps one square forward and captures one square
//   diagonally forward.
// - The a-, d- and h-Pawns start on the third rank, so that no piece is
//   empowered by a Rook or Queen at the start; from there they have no
//   double step. Two alternate openings: every Pawn on the third rank, so
//   that nothing is empowered at the start, or every Pawn on the second as
//   in chess, so that all of them are.

import { chessGame } from "../../common/chess/game.js";
import { CAN_MOVE, CAN_CAPTURE } from "../../common/chess/movement.js";
import {
  WHITE, other, playMove, notation, addToHand, dropMoves, slotOf, handCount, pieceCode, ownerOf, typeOf, STANDARD, STANDARD_CASTLING,
  STANDARD_SETUP,
} from "../../common/chess/rules.js";

const PIECES = [..."NBRQ"].map((k) => STANDARD[k]);
const promoted = (t) => ({ ...t, key: "P" + t.key, demotes: true });

const RULES = {
  types: [
    { ...STANDARD.P, promote: ["PQ", "PR", "PB", "PN"] },
    ...PIECES.map((t) => (t.key === "R" ? { ...t, castler: true } : t)),
    STANDARD.K,
    ...PIECES.map(promoted),
  ],
  castling: STANDARD_CASTLING,
  drops: ["P", "N", "B", "R", "Q"],
};

// The square behind each square, per player (-1 off the board).
const BEHIND = new WeakMap();
function behindOf(board) {
  let out = BEHIND.get(board);
  if (!out) {
    const back = (dr) => board.cells.map(({ coord: { col, row } }) => board.at(col, row + dr));
    out = { [WHITE]: back(-1), [other(WHITE)]: back(1) };
    BEHIND.set(board, out);
  }
  return out;
}

// The type the piece of `player` on `sq` moves as: that of a friendly piece
// directly behind it, else its own.
export function powerOf(s, sq, player) {
  const b = behindOf(s.board)[player][sq];
  const y = b >= 0 ? s.cells[b] : 0;
  return y && ownerOf(y) === player ? typeOf(y) : typeOf(s.cells[sq]);
}

// Is the piece on `sq` a Pawn moving as a Pawn?
function pawnAsPawn(s, sq) {
  const x = s.cells[sq], types = s.board.chess.types;
  return types[typeOf(x)].pawn && types[powerOf(s, sq, ownerOf(x))].pawn;
}

// Is `sq` attacked by `by`? rules.js's walk out from the square, with each
// attacker taken at the type it moves as.
export function attackedBy(s, sq, by) {
  const r = s.board.chess, cells = s.cells;
  for (const { rv, reach } of r.attack[by]) {
    const ray = r.rays[rv][sq];
    for (let i = 0; i < ray.length; i++) {
      const x = cells[ray[i]];
      if (!x) continue;
      if (ownerOf(x) === by && reach[powerOf(s, ray[i], by)] > i) return true;
      break;
    }
  }
  return false;
}

const inCheck = (s, player) => s.royal[player] >= 0 && attackedBy(s, s.royal[player], other(player));

// Board moves of `player` ignoring check, appended to `out`.
function pseudoMoves(s, player, out) {
  const r = s.board.chess, cells = s.cells;
  for (let from = 0; from < cells.length; from++) {
    const x = cells[from];
    if (!x || ownerOf(x) !== player) continue;
    const t = typeOf(x), power = powerOf(s, from, player);
    const asPawn = r.types[t].pawn && r.types[power].pawn;
    const homeRow = player === WHITE ? r.home[t] : r.rows - 1 - r.home[t];
    for (const { v, can, max, initial } of r.moves[player][power]) {
      const ray = r.rays[v][from];
      const reach = Math.min(ray.length, asPawn && initial && r.row[from] === homeRow ? initial : max);
      for (let i = 0; i < reach; i++) {
        const to = ray[i], y = cells[to];
        if (!y) {
          if (can & CAN_MOVE) out.push([from, to]);
          else if (asPawn && to === s.ep && can & CAN_CAPTURE) out.push([from, to]);
          continue;
        }
        if (can & CAN_CAPTURE && ownerOf(y) !== player) out.push([from, to]);
        break;
      }
    }
  }
  return out;
}

// Castling open to `player`: as in chess, with attacks as Annan has them.
function castlingMoves(s, player) {
  const r = s.board.chess, cells = s.cells, out = [], enemy = other(player);
  if (!s.castling) return out;
  for (const def of r.castling) {
    if (def.player !== player || !(s.castling & def.bit)) continue;
    const k = cells[def.king], c = cells[def.rook];
    if (!k || ownerOf(k) !== player || !r.types[typeOf(k)].royal) continue;
    if (!c || ownerOf(c) !== player || !r.types[typeOf(c)].castler) continue;
    if (def.clear.some((sq) => cells[sq])) continue;
    if (def.pass.some((sq) => attackedBy(s, sq, enemy))) continue;   // includes the start
    out.push([def.king, def.kingTo]);
  }
  return out;
}

const castleDef = (s, [from, to]) =>
  s.board.chess.castling.find((d) => d.king === from && d.kingTo === to && s.castling & d.bit) || null;

// Is `move` an en passant capture?
function isEp(s, [from, to]) {
  return from < s.cells.length && to === s.ep && !s.cells[to] && pawnAsPawn(s, from) &&
    s.board.chess.col[from] !== s.board.chess.col[to];
}

// Would `move` leave `player`'s King attacked? Made on the cells and taken back.
function leavesInCheck(s, move, player, castle) {
  const cells = s.cells, [from, to] = move, enemy = other(player);
  const royal = s.royal[player];
  if (slotOf(s, from)) {
    const { t } = slotOf(s, from);
    cells[to] = pieceCode(t, player);
    const bad = attackedBy(s, royal, enemy);
    cells[to] = 0;
    return bad;
  }
  if (castle) {
    const k = cells[castle.king], rook = cells[castle.rook];
    cells[castle.king] = 0;
    cells[castle.rook] = 0;
    cells[castle.kingTo] = k;
    cells[castle.rookTo] = rook;
    const bad = attackedBy(s, castle.kingTo, enemy);
    cells[castle.kingTo] = 0;
    cells[castle.rookTo] = 0;
    cells[castle.king] = k;
    cells[castle.rook] = rook;
    return bad;
  }
  let epSq = -1, epPiece = 0;
  if (isEp(s, move)) {
    epSq = s.epPawn;
    epPiece = cells[epSq];
    cells[epSq] = 0;
  }
  const moving = cells[from], captured = cells[to];
  cells[to] = moving;
  cells[from] = 0;
  const bad = attackedBy(s, from === royal ? to : royal, enemy);
  cells[from] = moving;
  cells[to] = captured;
  if (epSq >= 0) cells[epSq] = epPiece;
  return bad;
}

// The legal moves of `player`, drops last.
function moves(s, player) {
  const candidates = castlingMoves(s, player);
  const castles = candidates.length;
  pseudoMoves(s, player, candidates);
  dropMoves(s, player, candidates);
  return candidates.filter((m, i) => !leavesInCheck(s, m, player, i < castles ? castleDef(s, m) : null));
}

// Run fn with en passant hidden from rules.js, unless `move` is a Pawn
// moving as a Pawn (rules.js would take a Pawn moving as a Bishop onto the
// en passant square for an en passant capture).
function epMasked(s, move, fn) {
  if (move[0] >= s.cells.length || pawnAsPawn(s, move[0])) return fn();
  const ep = s.ep, epPawn = s.epPawn;
  s.ep = -1;
  try {
    return fn();
  } finally {
    s.ep = ep;
    s.epPawn = epPawn;
  }
}

// The captured piece goes to the capturer's hand, a promoted one as a Pawn.
// Only a Pawn's double step as a Pawn leaves an en passant square. s.clock
// counts plies since castling, so that repetition (which forgets the
// positions before a clock reset) spans captures and drops.
function play(s, move) {
  const clock = s.clock;
  const asPawn = move[0] < s.cells.length && pawnAsPawn(s, move[0]);
  const info = epMasked(s, move, () => playMove(s, move));
  if (!asPawn) {
    s.ep = -1;
    s.epPawn = -1;
  }
  if (info.captured) {
    const type = s.board.chess.types[typeOf(info.captured)];
    addToHand(s, s.turn, type.demotes ? "P" : type.key);
  }
  s.clock = info.castle ? 0 : clock + 1;
  return info;
}

// A Pawn moving as another piece names its square: "e2-d2", "e2xd3".
function notate(s, move, legal) {
  const text = epMasked(s, move, () => notation(s, move, legal));
  const [from, to] = move;
  if (from >= s.cells.length || pawnAsPawn(s, from) || !s.board.chess.types[typeOf(s.cells[from])].pawn) return text;
  const name = (sq) => s.board.cells[sq].tags.name;
  return name(from) + (s.cells[to] ? "x" : "-") + name(to);
}

// Pieces in hand count as material.
function handValue(s, player) {
  const r = s.board.chess;
  let total = 0;
  for (const t of r.drops) total += handCount(s, player, t) * (r.types[t].value || 0);
  return 100 * total;
}

const [BACK_RANK] = STANDARD_SETUP;
// White's ranks from the first, per opening.
const OPENINGS = {
  standard: STANDARD_SETUP,
  three: [
    BACK_RANK,
    [null, "P", "P", null, "P", "P", "P", null],
    ["P", null, null, "P", null, null, null, "P"],
  ],
  all: [BACK_RANK, Array(8).fill(null), Array(8).fill("P")],
};

const game = chessGame({
  id: "annan-chess",
  title: "Annan Chess",
  url: import.meta.url,
  options: {
    opening: {
      label: "Opening",
      choices: [
        { value: "standard", label: "Standard" },
        { value: "three", label: "Three Pawns forward" },
        { value: "all", label: "All Pawns forward" },
      ],
      default: "three",
    },
  },
  rules: () => RULES,
  setup: ({ opening }) => OPENINGS[opening],
  fiftyMoves: 0,
  repetition: 3,
  moves,
  inCheck,
  play,
  notation: notate,
  alphaBeta: { evaluate: (s, player) => handValue(s, player) - handValue(s, other(player)) },
});

export default game;

// For tests.
export const internals = { RULES };
