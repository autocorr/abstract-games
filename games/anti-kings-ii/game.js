// Anti-Kings II (Peter Aaronson): chess in which each side also has an
// Anti-King, a King that is in check whenever it is NOT attacked by enemy
// pieces. A move must leave the mover's King unattacked and its Anti-King
// attacked; a player with no such move is checkmated if either is in check,
// and otherwise stalemated (a draw). Pure: no DOM; the chess comes from
// common/chess.
//
// The Anti-King steps like a King but may capture only friendly pieces
// (never the friendly King), and it is never captured. It attacks nothing of
// the enemy's, so it gives no check, and enemy Kings do not attack it: only
// enemy pieces other than the King and Anti-King keep it out of check. Its
// type moves without capturing ("m"), so the compiled attack index ignores
// it; its friendly captures are added here.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, leap, pawn } from "../../common/chess/movement.js";
import {
  other, ownerOf, typeOf, attacked, castlingMoves, pseudoMoves, playMove, notation as chessNotation,
} from "../../common/chess/rules.js";

const RULES = {
  types: [
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
    { key: "A", name: "Anti-King", letter: "A", image: "K", rotate: 180, value: 0, moves: [leap(1, 0, { mode: "m" }), leap(1, 1, { mode: "m" })] },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK, castler: true },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), promote: ["Q", "R", "B", "N"], pawn: true },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
};
// Type indexes (from 1, in RULES.types order).
const KING_T = 1, ANTI_T = 2;

const isAnti = (x) => x && typeOf(x) === ANTI_T;

// The square of `player`'s Anti-King, or -1.
export function antiSquare(s, player) {
  for (let sq = 0; sq < s.cells.length; sq++) {
    const x = s.cells[sq];
    if (isAnti(x) && ownerOf(x) === player) return sq;
  }
  return -1;
}

// How many pieces of `by` (other than its King: Anti-Kings attack nothing
// of the enemy's) attack square `sq`.
export function attackers(s, sq, by, limit = Infinity) {
  const r = s.board.chess, cells = s.cells;
  let n = 0;
  for (const { rv, reach } of r.attack[by]) {
    const ray = r.rays[rv][sq];
    for (let i = 0; i < ray.length; i++) {
      const x = cells[ray[i]];
      if (!x) continue;
      if (ownerOf(x) === by && typeOf(x) !== KING_T && reach[typeOf(x)] > i && ++n >= limit) return n;
      break;
    }
  }
  return n;
}

// Is `player`'s Anti-King in check (attacked by no enemy piece)?
export function antiInCheck(s, player) {
  const sq = antiSquare(s, player);
  return sq >= 0 && attackers(s, sq, other(player), 1) === 0;
}

const kingInCheck = (s, player) => s.royal[player] >= 0 && attacked(s, s.royal[player], other(player));

const inCheck = (s, player) => kingInCheck(s, player) || antiInCheck(s, player);

// The mover's legal moves: chess moves that capture no Anti-King, and the
// Anti-King's steps onto friendly pieces other than the King, that leave the
// King unattacked and the Anti-King attacked.
function moves(s, player) {
  const r = s.board.chess, cells = s.cells, enemy = other(player);
  const candidates = castlingMoves(s, player);
  pseudoMoves(s, player, candidates);
  const anti = antiSquare(s, player);
  if (anti >= 0) {
    for (const v of r.moves[player][ANTI_T]) {
      const to = r.rays[v.v][anti][0], y = to === undefined ? 0 : cells[to];
      if (y && ownerOf(y) === player && typeOf(y) !== KING_T) candidates.push([anti, to]);
    }
  }
  const out = [];
  for (const move of candidates) {
    if (isAnti(cells[move[1]])) continue;   // Anti-Kings are never captured
    const after = { ...s, cells: cells.slice(), royal: s.royal.slice() };
    playMove(after, move);
    if (kingInCheck(after, player)) continue;
    const antiTo = move[0] === anti ? move[1] : anti;
    if (antiTo >= 0 && attackers(after, antiTo, enemy, 1) === 0) continue;
    out.push(move);
  }
  return out;
}

// Algebraic notation; the Anti-King's friendly captures are written "Axd2".
function notation(s, move, legal) {
  const [from, to] = move;
  if (isAnti(s.cells[from]) && s.cells[to]) return "Ax" + s.board.cells[to].tags.name;
  return chessNotation(s, move, legal);
}

// The AI: an Anti-King kept in check by only one enemy piece is in danger
// (take or block that piece and it is mated), two is better.
const antiSafety = (n) => (n === 1 ? -60 : n === 2 ? -15 : 0);
function evaluate(s, player) {
  const score = (p) => {
    const sq = antiSquare(s, p);
    return sq < 0 ? 0 : antiSafety(attackers(s, sq, other(p), 3));
  };
  return score(player) - score(other(player));
}

const base = chessGame({
  id: "anti-kings-ii",
  title: "Anti-Kings II",
  url: import.meta.url,
  rules: () => RULES,
  // White's ranks from rank 1; Black mirrors them (Black's Anti-King on d3).
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
    [], [], [],
    [null, null, null, "A"],
  ],
  repetition: 3,
  moves,
  inCheck,
  notation,
  alphaBeta: { evaluate },
});

const game = {
  ...base,

  // The last move, and a King attacked or an Anti-King unattacked (or
  // checkmated), glowing red.
  markers(s) {
    const out = (s.last || []).map((id) => ({ id, kind: "tint" }));
    for (const p of [1, 2]) {
      const live = s.winner === null && p === s.turn && s.phase === "move";
      const mated = s.winner === other(p) && s.reason === "checkmate";
      if (!live && !mated) continue;
      if (kingInCheck(s, p)) out.push({ id: s.royal[p], kind: "check" });
      if (antiInCheck(s, p)) out.push({ id: antiSquare(s, p), kind: "check" });
    }
    return out;
  },

  // "Check!" says which royal is in check.
  turnHint(s, scheme) {
    const hint = base.turnHint(s, scheme);
    if (!hint || s.phase !== "move" || !antiInCheck(s, s.turn)) return hint;
    return hint.replace("Check!", kingInCheck(s, s.turn) ? "Check to the King and Anti-King!" : "Anti-King in check!");
  },
};

export default game;
