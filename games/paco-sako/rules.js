// Paco Ŝako's positions and plies, apart from the Game contract (game.js),
// so that the AI (ai.js) can play them out cheaply. Pure: no DOM.
//
// The rules follow the Rust library of pacoplay.com
// (https://github.com/kreibaum/pacosako, lib/src). A turn is one or more
// plies:
//   [from, to]    move a piece, or a union with the enemy piece in it; or
//                 the King's castling move. A piece moved into a union that
//                 already holds one of the mover's pieces releases that
//                 piece, which must then move on from there:
//   [at, to]      the released piece's move, which may release another
//   "promote:Q"   a Pawn's promotion: at the end of its owner's turn, in the
//                 middle of a chain, or at the start of its owner's turn
//                 when the opponent moved it to its last rank in a union
//
// A position:
//   cells     Uint8Array(64), a1 = 0, h8 = 63: White's piece type in the low
//             three bits, Black's in the next three; both set for a union
//   turn      1 White, 2 Black
//   phase     "move", "chain" (a released piece is in hand) or "promote"
//   hand, at  the released piece's type and the square it moves from
//   pending   the Pawn to promote (-1: none), and then: the phase after it
//             ("move", "chain", or "end" for the end of the turn)
//   ep        the square a double-stepped Pawn passed over, or -1
//   castling  rights: 1 White's O-O, 2 White's O-O-O, 4 and 8 Black's
//   clock     turns since the last new union or promotion
//   won       the player who has united with the enemy King, or 0

import { seededRng } from "../../common/rng.js";

export const WHITE = 1, BLACK = 2;
export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
export const LETTERS = ["", "P", "N", "B", "R", "Q", "K"];
export const PROMOTE = "promote:";
const PROMOTIONS = [Q, R, B, N].map((t) => PROMOTE + LETTERS[t]);

export const other = (p) => 3 - p;
// The piece type of `player` in cell value `x` (0: none), and that type as
// a cell value.
export const pieceOf = (x, player) => (player === WHITE ? x & 7 : x >> 3);
export const asCell = (t, player) => (player === WHITE ? t : t << 3);
const isUnion = (x) => (x & 7) !== 0 && x > 7;

const col = (sq) => sq & 7, row = (sq) => sq >> 3;
const forward = (player) => (player === WHITE ? 8 : -8);
const lastRow = (player) => (player === WHITE ? 7 : 0);

// ---- tables ------------------------------------------------------------------

const ORTH = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const DIAG = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
const HOPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const SQUARES = Array.from({ length: 64 }, (_, sq) => sq);

function ray(sq, [dc, dr], max = 8) {
  const out = [];
  for (let c = col(sq) + dc, r = row(sq) + dr; out.length < max && c >= 0 && c < 8 && r >= 0 && r < 8; c += dc, r += dr) {
    out.push(8 * r + c);
  }
  return out;
}
// Rays by type and square: Knights and Kings have rays of one square.
const raysOf = (dirs, max) => SQUARES.map((sq) => dirs.map((d) => ray(sq, d, max)).filter((r) => r.length));
const RAYS = [];
RAYS[N] = raysOf(HOPS, 1);
RAYS[B] = raysOf(DIAG);
RAYS[R] = raysOf(ORTH);
RAYS[Q] = raysOf([...ORTH, ...DIAG]);
RAYS[K] = raysOf([...ORTH, ...DIAG], 1);
// The squares a player's Pawn unites on, one step diagonally forward.
const STRIKES = [null, ...[WHITE, BLACK].map((p) =>
  SQUARES.map((sq) => [[-1, forward(p) / 8], [1, forward(p) / 8]].flatMap((d) => ray(sq, d, 1))))];

const CASTLES = [
  { player: WHITE, bit: 1, name: "0-0", king: 4, rook: 7, kingTo: 6, rookTo: 5, clear: [5, 6], safe: [4, 5, 6] },
  { player: WHITE, bit: 2, name: "0-0-0", king: 4, rook: 0, kingTo: 2, rookTo: 3, clear: [1, 2, 3], safe: [2, 3, 4] },
  { player: BLACK, bit: 4, name: "0-0", king: 60, rook: 63, kingTo: 62, rookTo: 61, clear: [61, 62], safe: [60, 61, 62] },
  { player: BLACK, bit: 8, name: "0-0-0", king: 60, rook: 56, kingTo: 58, rookTo: 59, clear: [57, 58, 59], safe: [58, 59, 60] },
];

// ---- positions ---------------------------------------------------------------

export function startPosition() {
  const cells = new Uint8Array(64);
  [R, N, B, Q, K, B, N, R].forEach((t, c) => {
    cells[c] = asCell(t, WHITE);
    cells[8 + c] = asCell(P, WHITE);
    cells[48 + c] = asCell(P, BLACK);
    cells[56 + c] = asCell(t, BLACK);
  });
  return {
    cells, turn: WHITE, phase: "move", hand: 0, at: -1, pending: -1, then: null,
    ep: -1, castling: 15, clock: 0, won: 0,
  };
}

export const clonePosition = (s) => ({ ...s, cells: s.cells.slice() });

export function kingSquare(cells, player) {
  for (let sq = 0; sq < 64; sq++) if (pieceOf(cells[sq], player) === K) return sq;
  return -1;
}

const cellsKey = (cells) => String.fromCharCode(...cells);
// A position between turns, for the repetition rule.
export const positionKey = (s) => `${cellsKey(s.cells)}|${s.turn}|${s.castling}|${s.ep}`;
// A position within a turn.
export const plyKey = (s) => `${positionKey(s)}|${s.phase}|${s.hand}|${s.at}|${s.pending}`;

// Two 32-bit Zobrist keys for each cell value on each square, and a number for
// a position within a turn, made from them: quicker than plyKey, and as good
// for a search.
const keyRng = seededRng(1);
export const CELL_KEYS = [0, 1].map(() => Int32Array.from({ length: 64 * 64 }, (_, i) => (i % 64 ? keyRng() * 4294967296 : 0)));
export function plyHash(s) {
  const [keys1, keys2] = CELL_KEYS;
  let h1 = Math.imul(((s.hand * 65 + s.at + 1) * 65 + s.pending + 1) * 4 + s.turn, 0x9e3779b1);
  let h2 = Math.imul((s.ep + 1) * 16 + s.castling + 1, 0x85ebca6b);
  for (let sq = 0; sq < 64; sq++) {
    const i = sq * 64 + s.cells[sq];
    h1 ^= keys1[i];
    h2 ^= keys2[i];
  }
  return (h1 >>> 0) * 2097152 + (h2 >>> 11);
}

// ---- moves -------------------------------------------------------------------

// The squares a piece of `player` may move to from `from`: alone, to empty
// squares, onto single enemy pieces and into unions; with a partner (`pair`)
// to empty squares only. Castling is left to castleMoves().
function targets(cells, player, t, from, pair, ep, out) {
  if (t === P) {
    if (!pair) {
      for (const to of STRIKES[player][from]) {
        if (pieceOf(cells[to], other(player)) || to === ep) out.push(to);
      }
    }
    const step = from + forward(player);
    if (step < 0 || step > 63 || cells[step]) return out;
    out.push(step);
    // Two steps from the second rank, or from the first, where an opponent
    // may have taken the Pawn in a union.
    const rank = player === WHITE ? row(from) : 7 - row(from);
    if (rank <= 1 && !cells[step + forward(player)]) out.push(step + forward(player));
    return out;
  }
  const alone = pair || t === K;   // needs an empty square
  for (const line of RAYS[t][from]) {
    for (const to of line) {
      const x = cells[to];
      if (!x) { out.push(to); continue; }
      if (!alone && pieceOf(x, other(player))) out.push(to);
      break;
    }
  }
  return out;
}

export function castleOf(s, [from, to]) {
  if (s.phase !== "move" || pieceOf(s.cells[from], s.turn) !== K) return null;
  return CASTLES.find((c) => c.player === s.turn && c.bit & s.castling && c.king === from && c.kingTo === to) || null;
}

function castleMoves(s, out) {
  let without = null;   // the board with the King lifted
  for (const c of CASTLES) {
    if (c.player !== s.turn || !(c.bit & s.castling) || c.clear.some((sq) => s.cells[sq])) continue;
    if (!without) {
      without = s.cells.slice();
      without[c.king] = 0;
    }
    if (!threatens(without, other(s.turn), c.safe)) out.push([c.king, c.kingTo]);
  }
}

// Every ply open to the mover, including those into a chain that cannot be
// finished (see game.js's legalMoves).
export function plies(s) {
  if (s.won) return [];
  if (s.phase === "promote") return PROMOTIONS;
  if (s.phase === "chain") return targets(s.cells, s.turn, s.hand, s.at, false, s.ep, []).map((to) => [s.at, to]);
  const out = [];
  for (let from = 0; from < 64; from++) {
    const x = s.cells[from], t = pieceOf(x, s.turn);
    if (!t) continue;
    for (const to of targets(s.cells, s.turn, t, from, isUnion(x), s.ep, [])) out.push([from, to]);
  }
  if (s.castling) castleMoves(s, out);
  return out;
}

const isEnPassant = (s, t, from, to) => t === P && to === s.ep && col(from) !== col(to);

// What `move` does: { t, partner, unites, releases, castle }: the type
// moved, the enemy piece moved along with it, the enemy piece it unites with
// and the friendly piece it releases (types, 0 for none).
export function describePly(s, move) {
  const [from, to] = move;
  const chain = s.phase === "chain";
  const t = chain ? s.hand : pieceOf(s.cells[from], s.turn);
  const partner = chain ? 0 : pieceOf(s.cells[from], other(s.turn));
  const y = s.cells[isEnPassant(s, t, from, to) ? to - forward(s.turn) : to];
  const releases = pieceOf(y, s.turn);
  return { t, partner, releases, unites: releases ? 0 : pieceOf(y, other(s.turn)), castle: castleOf(s, move) };
}

function endTurn(s) {
  s.turn = other(s.turn);
  s.phase = "move";
}

// A right to castle goes when the Rook leaves its square, for whatever
// reason, or the King moves.
function forfeit(s, sq) {
  for (const c of CASTLES) if (c.rook === sq || c.king === sq) s.castling &= ~c.bit;
}

// Play `move`, one of plies(s).
export function playPly(s, move) {
  const cells = s.cells, player = s.turn;
  if (s.phase === "promote") {
    const t = LETTERS.indexOf(move.slice(PROMOTE.length));
    cells[s.pending] += asCell(t - P, player);
    s.pending = -1;
    s.clock = 0;
    const next = s.then;
    s.then = null;
    if (next === "end") endTurn(s);
    else s.phase = next;
    return;
  }

  const [from, to] = move;
  const castle = s.castling ? castleOf(s, move) : null;
  let t = s.hand;
  if (s.phase === "move") {
    s.clock++;
    const x = cells[from];
    t = pieceOf(x, player);
    cells[from] = 0;
    forfeit(s, from);
    if (castle) {
      // A union on the Rook's square moves with the Rook.
      cells[castle.rookTo] = cells[castle.rook];
      cells[castle.rook] = 0;
    }
    if (isUnion(x)) {
      cells[to] = x;
      s.ep = doubleStep(t, player, from, to);
      if (t === P && row(to) === lastRow(player)) promote(s, to, "end");
      else {
        endTurn(s);
        if (pieceOf(x, s.turn) === P && row(to) === lastRow(s.turn)) promote(s, to, "move");
      }
      return;
    }
  }
  s.hand = 0;
  s.at = -1;

  if (isEnPassant(s, t, from, to)) {
    // The Pawn, and any partner, steps back to be met on the square it passed.
    const victim = to - forward(player);
    cells[to] = cells[victim];
    cells[victim] = 0;
    s.ep = -1;
  }
  const released = pieceOf(cells[to], player), partner = pieceOf(cells[to], other(player));
  cells[to] = asCell(partner, other(player)) | asCell(t, player);
  const promotes = t === P && row(to) === lastRow(player);
  if (released) {
    forfeit(s, to);
    s.hand = released;
    s.at = to;
    s.phase = "chain";
    if (promotes) promote(s, to, "chain");
    return;
  }
  s.ep = doubleStep(t, player, from, to);
  if (partner) s.clock = 0;
  if (partner === K) {
    s.won = player;
    endTurn(s);
  } else if (promotes) promote(s, to, "end");
  else endTurn(s);
}

function promote(s, sq, then) {
  s.phase = "promote";
  s.pending = sq;
  s.then = then;
}

function doubleStep(t, player, from, to) {
  const home = player === WHITE ? 1 : 6;
  return t === P && row(from) === home && Math.abs(to - from) === 16 ? (from + to) / 2 : -1;
}

// ---- threats -----------------------------------------------------------------

// The squares a lone piece bears on: where it could move, and for a Pawn
// only the squares it could unite on.
function bears(cells, player, t, from, see) {
  if (t === P) {
    for (const to of STRIKES[player][from]) if (see(to)) return true;
    return false;
  }
  for (const line of RAYS[t][from]) {
    for (const to of line) {
      if (see(to)) return true;
      if (cells[to]) break;
    }
  }
  return false;
}

// Spread `player`'s threats from `queue` (piece types and the squares they
// move from, [type, square, ...]; it grows) through unions, calling
// see(square) for each square borne on until it returns true. A union once
// entered is taken to release every piece that may have entered it, so this
// sees at least every square a chain could reach, short of en passant
// against a union, which moves it.
const residents = new Uint8Array(64);
export function spread(cells, player, queue, see) {
  residents.fill(0);
  const enter = (t, sq) => {
    const own = pieceOf(cells[sq], player);
    if (!own || !isUnion(cells[sq])) return;
    // A Pawn may promote: to a Queen or a Knight for all it matters here.
    const mask = 1 << own | (t === P && row(sq) === lastRow(player) ? 1 << Q | 1 << N : 1 << t);
    for (let r = P; r <= Q; r++) {
      if (!(mask & 1 << r) || residents[sq] & 1 << r) continue;
      residents[sq] |= 1 << r;
      queue.push(r, sq);
    }
  };
  for (let i = 0; i < queue.length; i += 2) {
    const t = queue[i];
    if (bears(cells, player, t, queue[i + 1], (to) => see(to) || (enter(t, to), false))) return true;
  }
  return false;
}

// Chains followed in full before a threat is taken for granted: far more
// than positions from play need.
const CHAIN_LIMIT = 20000;

// Could `player`, to move on `cells`, move a piece onto one of `squares`
// (lone enemy pieces or empty squares), straight away or by a chain? The
// King threatens nothing, and neither does a union.
export function threatens(cells, player, squares, ep = -1) {
  const wanted = new Uint8Array(64);
  for (const sq of squares) wanted[sq] = 1;
  const hit = (sq) => wanted[sq] === 1;
  const moving = ep >= 0 && isUnion(cells[ep - forward(player)]);
  const board = cells.slice(), queue = [];
  const lone = (x) => pieceOf(x, player) && pieceOf(x, player) !== K && !isUnion(x);
  // First all the pieces at once, none in another's way, as most positions
  // hold no threat.
  for (let from = 0; from < 64; from++) {
    const x = cells[from];
    if (!lone(x)) continue;
    if (bears(cells, player, pieceOf(x, player), from, hit)) return true;
    queue.push(pieceOf(x, player), from);
    board[from] = 0;
  }
  if (!moving && !spread(board, player, queue, hit)) return false;
  board.set(cells);
  for (let from = 0; from < 64; from++) {
    const x = cells[from], t = pieceOf(x, player);
    if (!lone(x)) continue;
    board[from] = 0;
    const might = moving || spread(board, player, [t, from], hit);
    board[from] = x;
    if (might && chainReaches(cells, player, from, ep, hit)) return true;
  }
  return false;
}

// Follow the chains from the lone piece on `from` exactly.
function chainReaches(cells, player, from, ep, hit) {
  const start = {
    ...startPosition(), cells: cells.slice(), turn: player, phase: "chain",
    hand: pieceOf(cells[from], player), at: from, ep, castling: 0,
  };
  start.cells[from] = 0;
  const seen = new Set([plyHash(start)]);
  const stack = [start];
  while (stack.length) {
    const s = stack.pop();
    if (s.phase === "chain" && bears(s.cells, player, s.hand, s.at, hit)) return true;
    for (const move of plies(s)) {
      if (typeof move === "string") {
        if (move !== PROMOTE + "Q" && move !== PROMOTE + "N") continue;
      } else if (!describePly(s, move).releases) continue;
      const next = clonePosition(s);
      playPly(next, move);
      const key = plyHash(next);
      if (seen.has(key)) continue;
      if (seen.size >= CHAIN_LIMIT) return true;
      seen.add(key);
      stack.push(next);
    }
  }
  return false;
}

// Is `player`'s King in Ŝako: could the opponent unite with it if they were
// to move?
export function inSako(s, player) {
  const king = kingSquare(s.cells, player);
  return king >= 0 && threatens(s.cells, other(player), [king], s.turn === player ? -1 : s.ep);
}

// ---- finishing chains --------------------------------------------------------

// Can the mover of `s` finish the turn, without repeating a position of the
// chain in `seen` (keys by plyKey)?
export function canFinish(s, seen = []) {
  const player = s.turn;
  if (s.won || s.phase === "move") return true;
  const visited = new Set(seen);
  const start = plyKey(s);
  if (visited.has(start)) return false;
  visited.add(start);
  const stack = [s];
  while (stack.length) {
    const at = stack.pop();
    for (const move of plies(at)) {
      const next = clonePosition(at);
      playPly(next, move);
      if (next.won || next.turn !== player || next.phase === "move") return true;
      const key = plyKey(next);
      if (visited.has(key)) continue;
      visited.add(key);
      stack.push(next);
    }
  }
  return false;
}
