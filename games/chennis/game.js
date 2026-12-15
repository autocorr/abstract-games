// Chennis (Daniel Lee, "Couch Tomato", 2021): a drop game on a 7x7 tennis court. Every
// piece but the King has two faces and turns over each time it moves:
// Pawn / Rook, Soldier / Bishop, Mayor / Knight and Ferz / Cannon. A
// captured piece goes to the capturer's hand, and a piece in hand may be
// dropped onto any empty square, either face up. The Kings are confined to
// their courts: files b-f, White's on ranks 1-4 and Black's on ranks 4-7,
// so both may stand on the net (rank 4) and neither on the sidelines (files
// a and g). Stalemate loses. Rules as in pychess-variants and
// Fairy-Stockfish's [chennis]. Pure: no DOM; the chess comes from
// common/chess.
//
// A Pawn moves one square straight forward and captures one diagonally
// forward (no double step, no promotion); a Soldier moves and captures one
// square forward or sideways; a Mayor moves as a King; a Ferz one square
// diagonally; a Cannon moves as a Rook and captures as a Xiangqi Cannon,
// hopping exactly one piece. A Pawn may be dropped anywhere, even on its
// last rank.
//
// A King attacks only squares in its own court, so one King may check the
// other on the net from below or above, while the other cannot answer in
// kind. rules.js's attack index knows nothing of courts, so the King has no
// compiled moves here: its moves and attacks are added by hand (moves,
// inCheck).
//
// A drop is two plies: the drop of the pair ([hand slot, to], placing its
// first face; "P/R@d4" in the log), then the face ("promote:R", "=R"),
// using chessGame's promotion phase. Positions draw after 50 moves each without a capture or drop, or
// on the third occurrence of a position (Fairy-Stockfish's defaults).
//
// Pieces are pychess-variants' Chennis set (Cburnett pieces showing their
// other face behind them), with that indicator recolored for each color
// scheme; see pieces/README.md. The board is pychess-variants' court
// redrawn as vector decor: a chessboard, white sidelines and a netted rank
// 4, in pale grass (the default), pychess's grass or chalk.

import { chennisPiece } from "./pieces.js";
import { chessGame, chessEvaluation, PROMOTE } from "../../common/chess/game.js";
import { squareBoard } from "../../common/board/square.js";
import { leap, ride, cannon, KNIGHT, ROOK, BISHOP } from "../../common/chess/movement.js";
import {
  WHITE, BLACK, other, attacked, pseudoMoves, dropMoves, playMove, pieceCode, ownerOf, typeOf,
  handIndex, handCount, dropSlot, isDrop, slotOf, findRoyals,
} from "../../common/chess/rules.js";

// The two-faced pieces: [key, name, value, moves] for the face the pair
// is held in hand as, then the other face.
const PAIRS = [
  [["P", "Pawn", 1.5, [
    leap(0, 1, { dirs: [[0, 1]], relative: true, mode: "m" }),
    leap(1, 1, { dirs: [[-1, 1], [1, 1]], relative: true, mode: "c" }),
  ]], ["R", "Rook", 3.5, ROOK]],
  [["S", "Soldier", 2, [leap(0, 1, { dirs: [[0, 1], [-1, 0], [1, 0]], relative: true })]], ["B", "Bishop", 3.5, BISHOP]],
  [["M", "Mayor", 4.5, [leap(1, 0), leap(1, 1)]], ["N", "Knight", 4, KNIGHT]],
  [["F", "Ferz", 1.5, [leap(1, 1)]], ["C", "Cannon", 3, [ride(1, 0, { mode: "m" }), cannon(1, 0, { mode: "c" })]]],
];
const HELD = PAIRS.map(([[key]]) => key);

const RULES = {
  types: [
    // No compiled moves: see the header.
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: [], royal: true },
    ...PAIRS.flatMap(([a, b]) => [[a, b], [b, a]].map(([[key, name, value, moves], [flip]], i) => ({
      key, name, letter: key, value, moves, becomes: flip,
      pair: a[0],
      // The faces a dropped pair may take (the promotion phase's choices).
      ...(i === 0 ? { promote: [a[0], b[0]] } : {}),
    }))),
  ],
  stalemate: "loss",
  drops: HELD,
};

// A hand's piece is worth its better face.
const HAND_VALUE = Object.fromEntries(PAIRS.map(([a, b]) => [a[0], Math.max(a[2], b[2])]));

// ---- the court ----

// court[player][sq]: 1 where that player's King may stand.
function addCourt(board) {
  board.court = { [WHITE]: new Uint8Array(board.size), [BLACK]: new Uint8Array(board.size) };
  for (const c of board.cells) {
    const { col, row } = c.coord;
    if (col < 1 || col > 5) continue;
    if (row <= 3) board.court[WHITE][c.id] = 1;
    if (row >= 3) board.court[BLACK][c.id] = 1;
  }
  return board;
}

const KING_STEPS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

// Does `by`'s King attack sq? Only within its own court.
function kingAttacks(s, sq, by) {
  const k = s.royal[by];
  if (k < 0 || !s.board.court[by][sq]) return false;
  const r = s.board.chess;
  return k !== sq && Math.abs(r.col[k] - r.col[sq]) <= 1 && Math.abs(r.row[k] - r.row[sq]) <= 1;
}

const attackedBy = (s, sq, by) => attacked(s, sq, by) || kingAttacks(s, sq, by);

export function inCheck(s, player) {
  const k = s.royal[player];
  return k >= 0 && attackedBy(s, k, other(player));
}

// The King's steps within its court, appended to out.
function kingMoves(s, player, out) {
  const k = s.royal[player];
  if (k < 0) return out;
  const r = s.board.chess, court = s.board.court[player];
  for (const [dc, dr] of KING_STEPS) {
    const to = s.board.at(r.col[k] + dc, r.row[k] + dr);
    if (to < 0 || !court[to]) continue;
    const y = s.cells[to];
    if (!y || ownerOf(y) !== player) out.push([k, to]);
  }
  return out;
}

// Legal moves for `player`: piece moves, King steps, then drops (last, as
// chessGame's playouts expect). None may leave the King attacked.
export function chennisMoves(s, player) {
  const cells = s.cells, enemy = other(player);
  const candidates = kingMoves(s, player, pseudoMoves(s, player, []));
  dropMoves(s, player, candidates);
  const out = [];
  for (const move of candidates) {
    const [from, to] = move;
    const slot = slotOf(s, from);
    if (slot) {
      cells[to] = pieceCode(slot.t, player);
      if (!inCheckBy(s, player, enemy)) out.push(move);
      cells[to] = 0;
      continue;
    }
    const moving = cells[from], captured = cells[to], royal = s.royal[player];
    cells[to] = moving;
    cells[from] = 0;
    if (from === royal) s.royal[player] = to;
    if (!inCheckBy(s, player, enemy)) out.push(move);
    s.royal[player] = royal;
    cells[from] = moving;
    cells[to] = captured;
  }
  return out;
}

function inCheckBy(s, player, enemy) {
  const k = s.royal[player];
  return k >= 0 && attackedBy(s, k, enemy);
}

// Play a move: a capture goes to the mover's hand as its pair; a drop
// leaves the dropped piece pending for its face to be chosen. Pieces
// reaching the last rank do not promote.
function play(s, move) {
  const r = s.board.chess;
  const drop = isDrop(s, move);
  const info = playMove(s, move);
  if (info.captured) {
    const t = r.byKey[r.types[typeOf(info.captured)].pair];
    s.hand[handIndex(r, ownerOf(s.cells[move[1]]), t)]++;
  }
  if (drop) {
    s.pending = move[1];
    s.clock = 0;   // drops are irreversible
    info.promote = true;
  } else if (info.promote) {
    s.pending = -1;
    info.promote = false;
  }
  return info;
}

// Centipawns of `player`'s hand.
function handValue(s, player) {
  const r = s.board.chess;
  let v = 0;
  for (const t of r.drops) v += HAND_VALUE[r.types[t].key] * handCount(s, player, t);
  return 100 * v;
}

// ---- colors and images ----

// Courts, each with the colors of the indicators (each piece's other face
// behind it: White's, Black's). Each indicator differs from both squares in
// lightness, so it shows under color blindness too. A light court edges
// its white sidelines in a darker shade. The first is the default.
const EDGE = "rgba(0, 0, 0, 0.3)";
const COURTS = {
  pale: ["Pale grass", "#c7d3c2", "#a9b8a3", "#d55e00", "#0072b2", EDGE],   // Okabe-Ito vermilion and blue
  grass: ["Grass", "#648361", "#4a6948", "#ffc04d", "#a9dcff", null],       // pychess-variants' court
  chalk: ["Chalk", "#d9d9d9", "#bdbdbd", "#e66100", "#2457c5", EDGE],
};

// Each face's image: its key, then its other face's ("PR").
const FACE_FILES = Object.fromEntries(PAIRS.flatMap(([a, b]) => [[a[0], a[0] + b[0]], [b[0], b[0] + a[0]]]));
const KINGS = {
  [WHITE]: new URL("../../common/pieces/cburnett/wK.svg", import.meta.url).href,
  [BLACK]: new URL("../../common/pieces/cburnett/bK.svg", import.meta.url).href,
};

export const COLOR_SCHEMES = Object.fromEntries(Object.entries(COURTS).map(([key, [name, light, dark, w, b, edge]]) => {
  const indicators = [w, b];
  const images = Object.fromEntries([WHITE, BLACK].map((p, i) => {
    const c = p === WHITE ? "w" : "b";
    const urls = { K: KINGS[p] };
    for (const [face, file] of Object.entries(FACE_FILES)) urls[face] = chennisPiece(c + file, indicators[i]);
    return [p, urls];
  }));
  return [key, { name, images, edge, cellFill: (cell) => (cell.tags.dark ? dark : light) }];
}));
const DEFAULT_SCHEME = Object.values(COLOR_SCHEMES)[0];

const imagesOf = (scheme) => (scheme && scheme.images) || DEFAULT_SCHEME.images;

const FIFTY = 100;   // plies without a capture or drop

const base = chessGame({
  id: "chennis",
  title: "Chennis",
  url: import.meta.url,
  board: () => addCourt(squareBoard({ cols: 7, look: "lichess" })),
  colorSchemes: COLOR_SCHEMES,
  rules: () => RULES,
  setup: () => [
    [null, null, null, "M", "K", "F", null],
    [null, null, null, "S", null, "P", null],
  ],
  // Black's pieces are White's turned half round (setupCells only mirrors
  // the ranks): Black's King starts on c7.
  init(s) {
    const board = s.board, n = board.size;
    for (let sq = 0; sq < n; sq++) if (s.cells[sq] && ownerOf(s.cells[sq]) === BLACK) s.cells[sq] = 0;
    const white = s.cells.slice();
    for (let sq = 0; sq < n; sq++) if (white[sq]) s.cells[n - 1 - sq] = pieceCode(typeOf(white[sq]), BLACK);
    s.royal = findRoyals(board, s.cells);
  },
  moves: chennisMoves,
  inCheck,
  play,
  fiftyMoves: 0,   // counted here instead: drops reset it, Pawn moves do not
  afterMove: (s) => (s.clock >= FIFTY ? { winner: 0, reason: "fifty" } : null),
  repetition: 3,
  reasons: {
    fifty: () => "50 moves each without a capture or drop.",
  },
  alphaBeta: {
    evaluate: (s, player) => handValue(s, player) - handValue(s, other(player)),
  },
});

// ---- the court as decor ----

const SIDELINE = "#ffffff";
const NET = "#000000";

function courtDecor(board, scheme) {
  const edge = (scheme || DEFAULT_SCHEME).edge;
  const at = (col, row) => board.cells[board.at(col, row)];
  const { minY, maxY } = board.bounds;
  const lineX = (col) => (at(col - 1, 0).x + at(col, 0).x) / 2;
  const sidelines = [1, 6].map((col) => [[lineX(col), minY], [lineX(col), maxY]]);
  // The net: rank 4 from b to f, a mesh 7 cells across and 5 down per square.
  const left = lineX(1), right = lineX(6);
  const top = at(1, 3).y - 0.5 * board.unit, bottom = at(1, 3).y + 0.5 * board.unit;
  const mesh = [];
  for (let i = 0; i <= 35; i++) {
    const x = left + ((right - left) * i) / 35;
    mesh.push([[x, top], [x, bottom]]);
  }
  for (let j = 0; j <= 5; j++) {
    const y = top + ((bottom - top) * j) / 5;
    mesh.push([[left, y], [right, y]]);
  }
  return [
    { segments: mesh, stroke: NET, width: 0.012 },
    { segments: sidelines, stroke: SIDELINE, width: 0.04, ...(edge ? { halo: edge } : {}) },
  ];
}

// ---- the game ----

const name = (s, sq) => s.board.cells[sq].tags.name;
const faceOf = (s, move) => s.board.chess.types[s.board.chess.byKey[move.slice(PROMOTE.length)]];

const game = {
  ...base,

  boardDecor: (board, scheme) => courtDecor(board, scheme),

  piecesOf(s, style, scheme) {
    const images = imagesOf(scheme), types = s.board.chess.types, out = [];
    for (let id = 0; id < s.cells.length; id++) {
      const x = s.cells[id];
      if (x) out.push({ id, player: ownerOf(x), image: images[ownerOf(x)][types[typeOf(x)].key] });
    }
    return out;
  },

  // Hands show each pair by the face it is held as.
  hands(s, scheme) {
    const r = s.board.chess, images = imagesOf(scheme);
    return [BLACK, WHITE].map((player) => ({
      player,
      side: player === BLACK ? "top" : "bottom",
      slots: r.drops.map((t) => ({
        id: dropSlot(s, player, t),
        image: images[player][r.types[t].key],
        name: PAIRS.find(([a]) => a[0] === r.types[t].key).map(([, n]) => n).join(" / "),
        count: handCount(s, player, t),
      })),
    }));
  },

  moveLabel(s, move) {
    return move.startsWith(PROMOTE) ? `Drop as ${faceOf(s, move).name}` : null;
  },

  // A drop names the pair, then its face: "P/R@d4", "=R+".
  moveText(s, move, info, scheme) {
    if (Array.isArray(move) && isDrop(s, move)) {
      const r = s.board.chess, [a, b] = r.types[slotOf(s, move[0]).t].promote;
      return `${a}/${b}@${name(s, move[1])}`;
    }
    return base.moveText(s, move, info, scheme);
  },

  turnHint(s, scheme) {
    if (s.winner === null && s.phase === "promote") {
      const [a, b] = s.board.chess.types[typeOf(s.cells[s.pending])].promote.map((k) => s.board.chess.types[s.board.chess.byKey[k]].name);
      return `${base.players[s.turn].name}: drop it as a ${a} or a ${b}.`;
    }
    const hint = base.turnHint(s, scheme);
    if (!hint) return hint;
    const left = Math.ceil((FIFTY - s.clock) / 2);
    return left <= 10 ? `${hint} Draw in ${left} ${left === 1 ? "move" : "moves"} each without a capture or drop.` : hint;
  },
};

export default game;
