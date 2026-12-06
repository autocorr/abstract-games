// Los Alamos Bughouse: two-player Bughouse on two Los Alamos Chess boards
// (6x6), shown side by side. Pure: no DOM. The chess and the drops come
// from common/chess.
//
// Los Alamos Chess (Paul Stein and Mark Wells, 1956) is chess on 6x6
// without Bishops: R N Q K N R on the first rank, a row of Pawns on the
// second, no Pawn double step (so no en passant), no castling, and Pawns
// promote to a Queen, Rook or Knight. Stalemate draws.
//
// Here each player plays one color on both boards: White sits at the bottom
// of both. The right board is a Los Alamos board as usual; the left is its
// mirror image across the gap between them, files lettered F..A from the
// left in capitals (so its King also starts on D1, third from the left).
// Each turn is one move or drop on either board. A piece you capture goes
// into your hand for the other board (a promoted piece as a Pawn), as in
// Bughouse, where it would pass to your partner; you may drop it there
// instead of moving, by Crazyhouse's rules (a Pawn not on the first or last
// rank; a drop may give check or mate but not leave your King in check).
// If you are in check on a board, you must answer it there; checkmating
// either King wins. Stalemate (no move on either board) draws, as does
// threefold repetition, counting positions across captures and drops (the
// position includes the hands); there is no fifty-move rule.
//
// One board holds both: cells 0..35 are the left board, 36..71 the right,
// at grid columns 0..5 and 8..13, so that no ray or Knight leap crosses the
// gap. Each board has its own piece types (keys "LP" ... on the left, "RP"
// ... on the right), so each has its own hand slots; promoted pieces are
// types of their own (keys "LPQ" ...) that go back to hand as Pawns.
// rules.js keeps one royal square per player in s.royal: s.kings holds one
// such array per board, and s.royal points at a board's while its moves
// are generated or played.

import { chessGame, BOARD_SCHEMES } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, KNIGHT, pawn } from "../../common/chess/movement.js";
import { makeBoard, attachGrid } from "../../common/board/graph.js";
import { DIRS8 } from "../../common/board/square.js";
import {
  WHITE, BLACK, other, attacked, legalMoves, playMove, notation, addToHand, isDrop, handCount,
  ownerOf, typeOf, slotOf,
} from "../../common/chess/rules.js";

export const LEFT = 0, RIGHT = 1;
const SIDES = ["L", "R"];
const N = 6;          // squares per side of a board
const GAP_COLS = 2;   // grid columns between the boards (more than a Knight's reach)
const GAP = 0.5;      // drawn gap between the boards, in squares
const FILES = "abcdef";

const BASE = [
  { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn({ double: false }), pawn: true },
  { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
  { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK },
  { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
  { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
];
const PROMOTE_TO = ["Q", "R", "N"];
const HELD = ["P", "N", "R", "Q"];   // the types a hand holds, in display order

const RULES = {
  types: [LEFT, RIGHT].flatMap((side) => {
    const k = (key) => SIDES[side] + key;
    return [
      ...BASE.map((t) => ({
        ...t, key: k(t.key), side, base: t.key,
        ...(t.pawn ? { promote: PROMOTE_TO.map((p) => k("P" + p)) } : {}),
      })),
      ...BASE.filter((t) => PROMOTE_TO.includes(t.key)).map((t) => ({ ...t, key: k("P" + t.key), side, base: "P" })),
    ];
  }),
  drops: [LEFT, RIGHT].flatMap((side) => HELD.map((key) => SIDES[side] + key)),
};

// The two boards as one: the left board's file letters run F..A from the
// left in capitals, the right board's a..f; a1 and A1 (the squares beside
// the gap) are dark.
function createBoard() {
  const specs = [];
  for (const side of [LEFT, RIGHT]) {
    for (let row = 0; row < N; row++) {
      for (let i = 0; i < N; i++) {
        const file = side === LEFT ? N - 1 - i : i;   // 0 = a
        const x = side === LEFT ? i : N + GAP + i, y = N - 1 - row;
        const name = (side === LEFT ? FILES[file].toUpperCase() : FILES[file]) + (row + 1);
        specs.push({
          x, y,
          poly: [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]],
          coord: { col: side === LEFT ? i : N + GAP_COLS + i, row },
          tags: { name, dark: (file + row) % 2 === 0, side, file },
        });
      }
    }
  }
  const board = makeBoard(specs, { pad: 0 });
  board.cols = 2 * N + GAP_COLS;
  board.rows = N;
  board.grid = false;
  board.look = "lichess";
  attachGrid(board, DIRS8,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.col},${c.row}`),
    (c, [dc, dr]) => [c.col + dc, c.row + dr]);
  board.side = board.cells.map((c) => c.tags.side);
  return board;
}

// White's first rank across both boards (Black's mirrors it): R N K Q N R
// on the left, read from the left, and R N Q K N R on the right.
const backRank = (side) => {
  const keys = ["R", "N", "Q", "K", "N", "R"].map((k) => SIDES[side] + k);
  return side === LEFT ? keys.reverse() : keys;
};
const SETUP = [
  [...backRank(LEFT), ...Array(GAP_COLS).fill(null), ...backRank(RIGHT)],
  [...Array(N).fill("LP"), ...Array(GAP_COLS).fill(null), ...Array(N).fill("RP")],
];

const NONE = Object.freeze([-1, -1, -1]);

// The board a move is played on.
export function sideOf(s, move) {
  const slot = slotOf(s, move[0]);
  return slot ? s.board.chess.types[slot.t].side : s.board.side[move[0]];
}

// Is `player`'s King on board `side` attacked?
function kingAttacked(s, side, player) {
  const sq = s.kings[side][player];
  return sq >= 0 && attacked(s, sq, other(player));
}

// Board and drop moves on board `side` only.
const ALLOW = [LEFT, RIGHT].map((side) => (s, move, { drop }) =>
  (drop ? s.board.chess.types[drop].side === side : true) && s.board.side[drop ? move[1] : move[0]] === side);

// The mover's legal moves: on both boards, or only on a board where the
// King is in check. Board moves first, drops last (as playouts expect).
export function bughouseMoves(s, player) {
  const checked = [LEFT, RIGHT].filter((side) => kingAttacked(s, side, player));
  const sides = checked.length ? (checked.length === 1 ? checked : []) : [LEFT, RIGHT];
  const moves = [], drops = [];
  for (const side of sides) {
    s.royal = s.kings[side];
    for (const m of legalMoves(s, player, ALLOW[side])) (isDrop(s, m) ? drops : moves).push(m);
    s.royal = NONE;
  }
  return moves.concat(drops);
}

export function inCheck(s, player) {
  return kingAttacked(s, LEFT, player) || kingAttacked(s, RIGHT, player);
}

// Play the move on its board; a capture goes to the capturer's hand for
// the other board, a promoted piece as a Pawn. s.clock counts every ply, so
// that repetition (which forgets positions before a clock reset) spans
// captures and drops.
function play(s, move) {
  const side = sideOf(s, move), clock = s.clock;
  s.royal = s.kings[side];
  const info = playMove(s, move);
  s.royal = NONE;
  if (info.captured) {
    const type = s.board.chess.types[typeOf(info.captured)];
    addToHand(s, s.turn, SIDES[1 - side] + type.base);
  }
  s.clock = clock + 1;
  return info;
}

// For notation: the board (with its rules attached) with lowercase square
// names, since rules.js reads files as lowercase letters.
const lowered = new WeakMap();
function lowerBoard(board) {
  if (!lowered.has(board)) {
    lowered.set(board, { ...board, cells: board.cells.map((c) => ({ ...c, tags: { ...c.tags, name: c.tags.name.toLowerCase() } })) });
  }
  return lowered.get(board);
}

// Notation with the board's own square names: capitals on the left board.
function notate(s, move, legal) {
  const text = notation({ ...s, board: lowerBoard(s.board) }, move, legal);
  return sideOf(s, move) === LEFT ? text.replace(/[a-f]/g, (c) => c.toUpperCase()) : text;
}

// ---- evaluation (alpha-beta) ----

// Centipawns for `player`: material on the boards and in hand (pieces in
// hand a little more), Pawns forward, Knights toward the centre, and each
// King's open neighbours, weighed by what the opponent holds to drop there.
function evaluate(s, player) {
  const r = s.board.chess, types = r.types, cells = s.cells, board = s.board;
  let score = s.turn === player ? 10 : -10;
  for (let sq = 0; sq < cells.length; sq++) {
    const x = cells[sq];
    if (!x) continue;
    const owner = ownerOf(x), type = types[typeOf(x)];
    if (type.royal) continue;
    const row = r.row[sq], rank = owner === WHITE ? row : N - 1 - row;
    const file = board.cells[sq].tags.file;
    let v = 100 * type.value;
    if (type.pawn) v += 8 * Math.max(0, rank - 1) + (rank === N - 2 ? 25 : 0);
    else if (type.base === "N") v += 6 * (Math.min(file, N - 1 - file) + Math.min(row, N - 1 - row));
    score += owner === player ? v : -v;
  }
  for (const p of [WHITE, BLACK]) {
    let held = 0;
    const threat = [0, 0];   // what p's opponent could drop, per board
    for (const t of r.drops) {
      const type = types[t];
      held += 115 * type.value * handCount(s, p, t);
      threat[type.side] += type.value * handCount(s, other(p), t);
    }
    let danger = 0;
    for (const side of [LEFT, RIGHT]) {
      const k = s.kings[side][p];
      if (k < 0) continue;
      let open = 0;
      for (const n of board.neighbours[k]) if (!cells[n] || ownerOf(cells[n]) !== p) open++;
      danger += open * (6 + 4 * threat[side]);
    }
    score += p === player ? held - danger : danger - held;
  }
  return score;
}

const game = chessGame({
  id: "los-alamos-bughouse",
  title: "Los Alamos Bughouse",
  url: import.meta.url,
  colorSchemes: BOARD_SCHEMES,
  board: createBoard,
  rules: () => RULES,
  setup: () => SETUP,
  init(s) {
    s.kings = [LEFT, RIGHT].map((side) => {
      const k = [-1, -1, -1];
      s.cells.forEach((x, sq) => {
        if (x && s.board.side[sq] === side && s.board.chess.types[typeOf(x)].royal) k[ownerOf(x)] = sq;
      });
      return k;
    });
    s.royal = NONE;
  },
  clone(copy) {
    copy.kings = copy.kings.map((k) => k.slice());
    copy.royal = NONE;
  },
  fiftyMoves: 0,
  repetition: 3,
  alphaBeta: true,
  moves: bughouseMoves,
  inCheck,
  play,
  notation: notate,
  markers(s) {
    const out = [];
    for (const p of [WHITE, BLACK]) {
      for (const side of [LEFT, RIGHT]) {
        if (!kingAttacked(s, side, p)) continue;
        if ((s.winner === null && p === s.turn && s.phase === "move") || (s.winner === other(p) && s.reason === "checkmate")) {
          out.push({ id: s.kings[side][p], kind: "check" });
        }
      }
    }
    return out;
  },
});

game.alphaBeta.evaluate = evaluate;

export default game;

// For tests.
export const internals = { RULES, SETUP };
