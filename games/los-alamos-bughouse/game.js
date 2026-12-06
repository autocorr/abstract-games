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
// either King wins. Stalemate (no move on either board) draws, as do 50
// moves each without a capture or Pawn move (or Pawn drop) on either board,
// and threefold repetition, counting positions across captures and drops
// (the position includes the hands).
//
// One board holds both, and the hands: cells 0..35 are the left board,
// 36..71 the right, at grid columns 0..5 and 8..13, so that no ray or
// Knight leap crosses the gap; cells 72..87 are the hands' slots ("pockets",
// one per player, board and piece), drawn beside their board, far off the
// grid. Each board has its own piece types (keys "LP" ... on the left, "RP"
// ... on the right), so each has its own hand in rules.js; promoted pieces
// are types of their own (keys "LPQ" ...) that go back to hand as Pawns.
// rules.js keeps one royal square per player in s.royal: s.kings holds one
// such array per board, and s.royal points at a board's while its moves
// are generated or played.
//
// Inside, a drop is rules.js's [hand slot, to], with the slot an id past
// the board's cells; the game's moves name the pocket cell instead
// ([pocket, to]), so a drop is played by clicking a pocket and a square.
//
// Two layouts (see game.layouts): the boards side by side with each hand
// in a row above or below its board, or stacked, the left board on top,
// with each hand as a 2x2 block beside its board.

import { chessGame, BOARD_SCHEMES, pieceImage, positionKey } from "../../common/chess/game.js";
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
const POCKET_GAP = 0.25;   // drawn gap between a board and its hands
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

const typeIndex = (key) => RULES.types.findIndex((t) => t.key === key) + 1;
const TYPE_COUNT = RULES.types.length + 1;   // rules.js's types, with null at 0
const SQUARES = 2 * N * N;

// The cells in id order: each board's squares by rank, then the pockets.
const SQUARE_CELLS = [LEFT, RIGHT].flatMap((side) =>
  Array.from({ length: N * N }, (_, j) => ({ side, row: Math.floor(j / N), i: j % N })));
const POCKET_CELLS = [LEFT, RIGHT].flatMap((side) =>
  [WHITE, BLACK].flatMap((player) => HELD.map((key, k) => ({ side, player, key, k }))));

// Cell centres in each layout. Wide: the boards side by side, each hand a
// row of four above (Black's) or below (White's) its board. Tall: the left
// board above the right, each hand a 2x2 block to the right of its board,
// Black's at the top.
const PLACE = {
  wide: {
    square: ({ side, row, i }) => [side * (N + GAP) + i, N - 1 - row],
    pocket: ({ side, player, k }) => [side * (N + GAP) + 1 + k, player === BLACK ? -1 - POCKET_GAP : N + POCKET_GAP],
  },
  tall: {
    square: ({ side, row, i }) => [i, side * (N + GAP) + N - 1 - row],
    pocket: ({ side, player, k }) => [N + POCKET_GAP + (k % 2), side * (N + GAP) + (player === BLACK ? 0 : N - 2) + Math.floor(k / 2)],
  },
};

const square = (x, y) => [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]];

// Cell tags, shared by both layouts. Squares: the left board's file letters
// run F..A from the left in capitals, the right board's a..f; a1 and A1
// (the squares beside the gap) are dark; rank numbers on each board's first
// column. Pockets: pocket (the slot's player, board and type).
const TAGS = [
  ...SQUARE_CELLS.map(({ side, row, i }) => {
    const file = side === LEFT ? N - 1 - i : i;   // 0 = a
    const name = (side === LEFT ? FILES[file].toUpperCase() : FILES[file]) + (row + 1);
    return { name, dark: (file + row) % 2 === 0, side, file, rankLabel: i === 0 ? String(row + 1) : null, part: side };
  }),
  ...POCKET_CELLS.map(({ side, player, key }) => ({
    name: `${player === WHITE ? "White" : "Black"} ${SIDES[side]}${key} in hand`, side: -1, pocket: { side, player, key },
    rankLabel: null, fileLabel: null, part: `${side}${player}`,
  })),
];

// The cells of a layout, ids in order; `coord` places them on the rules'
// grid (pockets far off it).
function specs(layout) {
  const place = PLACE[layout];
  return [
    ...SQUARE_CELLS.map((c, id) => {
      const [x, y] = place.square(c);
      return { x, y, poly: square(x, y), coord: { col: c.side === LEFT ? c.i : N + GAP_COLS + c.i, row: c.row }, tags: TAGS[id] };
    }),
    ...POCKET_CELLS.map((c, j) => {
      const [x, y] = place.pocket(c), id = SQUARES + j;
      return { x, y, poly: square(x, y), coord: { col: 100 + 10 * id, row: 100 }, tags: TAGS[id] };
    }),
  ];
}

// Lichess look, with rounded corners on each board and each hand.
function dress(board) {
  board.grid = false;
  board.look = "lichess";
  const parts = new Map();
  for (const c of board.cells) {
    const b = parts.get(c.tags.part) || { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [x, y] of c.poly) {
      b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y);
      b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y);
    }
    parts.set(c.tags.part, b);
  }
  board.parts = [...parts.values()];
  return board;
}

function createBoard() {
  const board = dress(makeBoard(specs("wide"), { pad: 0 }));
  board.cols = 2 * N + GAP_COLS;
  board.rows = N;
  attachGrid(board, DIRS8,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.col},${c.row}`),
    (c, [dc, dr]) => [c.col + dc, c.row + dr]);
  board.side = board.cells.map((c) => c.tags.side);
  // Pocket cell <-> rules.js hand slot (board.size + its hand index).
  board.slotOfPocket = {};
  board.pocketOfSlot = {};
  POCKET_CELLS.forEach(({ side, player, key }, j) => {
    const slot = board.size + (player - 1) * TYPE_COUNT + typeIndex(SIDES[side] + key);
    board.slotOfPocket[SQUARES + j] = slot;
    board.pocketOfSlot[slot] = SQUARES + j;
  });
  return board;
}

// The layouts: the board itself (wide) and the stacked arrangement.
const layoutCache = new WeakMap();
function layouts(board) {
  if (!layoutCache.has(board)) {
    layoutCache.set(board, [board, dress(makeBoard(specs("tall"), { neighbours: board.neighbours, pad: 0 }))]);
  }
  return layoutCache.get(board);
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
// the other board, a promoted piece as a Pawn. s.clock, the fifty-move
// count, is reset by a capture or Pawn move (or Pawn drop) on either board.
function play(s, move) {
  const side = sideOf(s, move);
  s.royal = s.kings[side];
  const info = playMove(s, move);
  s.royal = NONE;
  if (info.captured) {
    const type = s.board.chess.types[typeOf(info.captured)];
    addToHand(s, s.turn, SIDES[1 - side] + type.base);
  }
  return info;
}

// Threefold repetition over the whole game: with drops, a position can
// recur after captures and Pawn moves, so (unlike chessGame's rule) the
// history is never cut. s.seen is a list { key, prev } of the positions
// after each turn, shared by clones.
function repeated(s) {
  s.turn = other(s.turn);   // the position as the next player sees it
  const key = positionKey(s);
  s.turn = other(s.turn);
  s.seen = { key, prev: s.seen };
  let n = 0;
  for (let p = s.seen; p; p = p.prev) if (p.key === key) n++;
  return n >= 3 ? { winner: 0, reason: "repetition" } : null;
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

// The board colors, with the pockets in a shade between the squares'.
const POCKET_FILLS = { brown: "#d9c4a2", blue: "#c3ccd2" };
const COLOR_SCHEMES = Object.fromEntries(Object.entries(BOARD_SCHEMES).map(([key, scheme]) => [key, {
  ...scheme, cellFill: (cell) => (cell.tags.pocket ? POCKET_FILLS[key] : scheme.cellFill(cell)),
}]));

const inner = chessGame({
  id: "los-alamos-bughouse",
  title: "Los Alamos Bughouse",
  url: import.meta.url,
  colorSchemes: COLOR_SCHEMES,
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
    s.seen = { key: positionKey(s), prev: null };
  },
  clone(copy) {
    copy.kings = copy.kings.map((k) => k.slice());
    copy.royal = NONE;
  },
  repetition: 0,
  afterMove: repeated,
  reasons: { repetition: () => "The same position occurred three times." },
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

// Drops between the game's form [pocket, to] and rules.js's [slot, to].
const outward = (s, m) => (Array.isArray(m) && m[0] >= s.board.size ? [s.board.pocketOfSlot[m[0]], m[1]] : m);
const inward = (s, m) => (Array.isArray(m) && s.board.slotOfPocket[m[0]] !== undefined ? [s.board.slotOfPocket[m[0]], m[1]] : m);

const game = {
  ...inner,
  layouts,
  legalMoves: (s) => inner.legalMoves(s).map((m) => outward(s, m)),
  applyMove: (s, m) => inner.applyMove(s, inward(s, m)),
  moveText: (s, m, info, scheme) => inner.moveText(s, inward(s, m), info, scheme),
  alphaBeta: {
    ...inner.alphaBeta,
    evaluate,
    noisy: (s, m) => inner.alphaBeta.noisy(s, inward(s, m)),
    order: (s, m) => inner.alphaBeta.order(s, inward(s, m)),
  },
  // The pieces on the boards, and in each pocket its piece (faded when
  // none is held) with the count held.
  // A position edited by hand starts the repetition history afresh.
  refresh(s) {
    s.seen = { key: positionKey(s), prev: null };
    return inner.refresh(s);
  },
  piecesOf(s) {
    const out = inner.piecesOf(s);
    POCKET_CELLS.forEach(({ side, player, key }, j) => {
      const n = handCount(s, player, typeIndex(SIDES[side] + key));
      const piece = { id: SQUARES + j, player, image: pieceImage(player, key) };
      out.push(n ? (n > 1 ? { ...piece, label: String(n) } : piece) : { ...piece, opacity: 0.25 });
    });
    return out;
  },
};
delete game.hands;   // the hands are pockets on the board

export default game;

// For tests.
export const internals = { RULES, SETUP, SQUARES, POCKET_CELLS };
