// Aperture: chess in which every move leaves a portal on the square it
// vacates. Pure: no DOM; the chess comes from common/chess.
//
// There are two portals: White's move puts the blue portal on the square
// White's piece left (removing it from where it was), Black's the vermilion
// portal. A portal is always an empty square, and no piece may stop on one.
// A piece whose step (one square of a line, or a Knight's leap) lands on a
// portal comes out of the other portal and goes on by the same step from
// there; the portals themselves don't count as squares moved. So a King
// stepping onto one lands one square past the other, a Rook may go on
// sliding from it, and a Knight leaps once more from it. A step whose way
// on from the far portal is off the board can't be taken. Until both
// portals are on the board (Black's first move), the lone portal can't be
// entered at all. A line that comes back around to the moving piece's own
// square ends there.
//
// Attacks follow the same paths, so check and checkmate work through the
// portals, and a move may not leave the mover's King attacked with its new
// portal in place. Pawns step, double-step, capture and promote through
// portals too: en passant is open on the square a double step passed over,
// and takes the pawn that made it. Castling is as in chess, but no portal
// may stand between the King and the Rook or on their destinations;
// castling leaves the portal on the King's square. Castling is entered as
// the King's move onto its own Rook: through a portal the King may reach
// its castling square by an ordinary move. Stalemate loses; 50
// moves each without a capture or pawn move draw.
//
// Swap (pie rule, common/swap.js, optional, off by default): after White's
// first move, Black may swap instead of moving. The position is reflected
// across the middle of the board and its colors exchanged (pieces, portals,
// castling rights, en passant), so White's opening move becomes Black's,
// and White moves next.

import { chessGame, BOARD_SCHEMES } from "../../common/chess/game.js";
import { withSwap } from "../../common/swap.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn, CAN_MOVE, CAN_CAPTURE } from "../../common/chess/movement.js";
import { WHITE, BLACK, other, ownerOf, typeOf, playMove, notation, castleOf, findRoyals } from "../../common/chess/rules.js";

export const PORTALS = {
  [WHITE]: { name: "blue", color: "#0072b2", tint: "rgba(0, 114, 178, 0.45)" },
  [BLACK]: { name: "vermilion", color: "#d55e00", tint: "rgba(213, 94, 0, 0.45)" },
};

const RULES = {
  types: [
    { key: "P", name: "Pawn", letter: "", image: "P", value: 1, moves: pawn(), pawn: true, promote: ["Q", "R", "B", "N"] },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 3, moves: KNIGHT },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 3, moves: BISHOP },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 5, moves: ROOK, castler: true },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 9, moves: QUEEN },
    { key: "K", name: "King", letter: "K", image: "K", value: 0, moves: KING, royal: true },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
  castleMove: "rook",
  stalemate: "loss",
};

// The longest path any line can take: every square once.
const MAX_PATH = 64;

const isPortal = (s, sq) => sq >= 0 && (sq === s.portals[WHITE] || sq === s.portals[BLACK]);

// Per board, per vector index of board.chess.vecs: the square one step
// from each square, or -1 off the board.
const NEXT = new WeakMap();
function nextOf(board) {
  let next = NEXT.get(board);
  if (!next) {
    const r = board.chess;
    next = r.vecs.map(([dx, dy]) => Int16Array.from(board.cells, (c, sq) => board.at(r.col[sq] + dx, r.row[sq] + dy)));
    NEXT.set(board, next);
  }
  return next;
}

// Per board, per attacking player: board.chess.attack with each entry's
// NEXT table and the farthest any type reaches along it (at most MAX_PATH),
// so a walk stops there rather than at the next piece.
const ATTACKS = new WeakMap();
function attacksOf(board) {
  let table = ATTACKS.get(board);
  if (!table) {
    const r = board.chess, next = nextOf(board);
    table = [];
    for (const p of [WHITE, BLACK]) {
      table[p] = r.attack[p].map(({ rv, reach }) => ({ nv: next[rv], reach, max: Math.min(MAX_PATH, Math.max(...reach)) }));
    }
    ATTACKS.set(board, table);
  }
  return table;
}

// The square one step along `nv` (a NEXT table) from `sq`, through a
// portal if the step lands on one, or -1 if the step can't be taken (off
// the board, or onto a portal with no partner or whose way on is off the
// board). Taken backwards, a step retraces itself, so attacks can walk out
// from the attacked square.
function stepAlong(s, sq, nv) {
  const to = nv[sq];
  const pw = s.portals[WHITE], pb = s.portals[BLACK];
  if (to < 0 || (to !== pw && to !== pb)) return to;
  const exit = to === pw ? pb : pw;
  if (exit < 0) return -1;
  const out = nv[exit];
  return out >= 0 && (out === pw || out === pb) ? -1 : out;
}

// The same step by (dx, dy).
export function step(s, sq, dx, dy) {
  const r = s.board.chess;
  const v = r.vecs.findIndex(([x, y]) => x === dx && y === dy);
  if (v >= 0) return stepAlong(s, sq, nextOf(s.board)[v]);
  const b = s.board, to = b.at(r.col[sq] + dx, r.row[sq] + dy);
  if (!isPortal(s, to)) return to;
  const exit = to === s.portals[WHITE] ? s.portals[BLACK] : s.portals[WHITE];
  if (exit < 0) return -1;
  const out = b.at(r.col[exit] + dx, r.row[exit] + dy);
  return isPortal(s, out) ? -1 : out;
}

// Is `sq` attacked by `by`? Walks out from sq along the reverse of each
// vector `by` captures along.
// The step is stepAlong's, written out: this is the search's inner loop.
export function attacked(s, sq, by) {
  const cells = s.cells, pw = s.portals[WHITE], pb = s.portals[BLACK];
  for (const { nv, reach, max } of attacksOf(s.board)[by]) {
    let at = sq;
    for (let i = 0; i < max; i++) {
      at = nv[at];
      if (at < 0) break;
      if (at === pw || at === pb) {
        const exit = at === pw ? pb : pw;
        if (exit < 0) break;
        at = nv[exit];
        if (at < 0 || at === pw || at === pb) break;
      }
      if (at === sq) break;
      const x = cells[at];
      if (!x) continue;
      if (ownerOf(x) === by && reach[typeOf(x)] > i) return true;
      break;
    }
  }
  return false;
}

const inCheck = (s, player) => s.royal[player] >= 0 && attacked(s, s.royal[player], other(player));

const forward = (player) => (player === WHITE ? 1 : -1);

// Whether the pawn on `from` captures onto `to` in one diagonal step.
function capturesTo(s, from, to) {
  const dy = forward(ownerOf(s.cells[from]));
  return step(s, from, -1, dy) === to || step(s, from, 1, dy) === to;
}

// The en passant capture `move` makes: the square of the pawn it takes, or -1.
function epVictim(s, [from, to]) {
  if (to !== s.ep || s.cells[to] || !s.board.chess.types[typeOf(s.cells[from])].pawn) return -1;
  return capturesTo(s, from, to) ? s.epPawn : -1;
}

// Moves of `player`'s pieces ignoring check, without repeats (two paths to
// the same square, through the portals, are one move). seen: a Uint8Array
// of from * size + to. Only the pieces on squares first to last - 1. The
// step is stepAlong's, written out.
function pseudoMoves(s, player, out, seen, first = 0, last = s.cells.length) {
  const r = s.board.chess, cells = s.cells, size = cells.length, next = nextOf(s.board);
  const pw = s.portals[WHITE], pb = s.portals[BLACK];
  const add = (from, to) => {
    const key = from * size + to;
    if (seen[key]) return;
    seen[key] = 1;
    out.push([from, to]);
  };
  for (let from = first; from < last; from++) {
    const x = cells[from];
    if (!x || ownerOf(x) !== player) continue;
    const t = typeOf(x), isPawn = r.types[t].pawn;
    const homeRow = player === WHITE ? r.home[t] : r.rows - 1 - r.home[t];
    for (const { v, can, max, initial } of r.moves[player][t]) {
      const nv = next[v];
      const reach = Math.min(MAX_PATH, initial && r.row[from] === homeRow ? initial : max);
      let at = from;
      for (let i = 0; i < reach; i++) {
        at = nv[at];
        if (at < 0) break;
        if (at === pw || at === pb) {
          const exit = at === pw ? pb : pw;
          if (exit < 0) break;
          at = nv[exit];
          if (at < 0 || at === pw || at === pb) break;
        }
        if (at === from) break;
        const y = cells[at];
        if (!y) {
          if (can & CAN_MOVE) add(from, at);
          else if (at === s.ep && can & CAN_CAPTURE && isPawn) add(from, at);
          continue;
        }
        if (can & CAN_CAPTURE && ownerOf(y) !== player) add(from, at);
        break;
      }
    }
  }
  return out;
}

// Castling as in chess, with no portal between the King and the Rook or on
// their destinations.
function castlingMoves(s, player, out, seen) {
  const r = s.board.chess, cells = s.cells, enemy = other(player);
  for (const def of r.castling) {
    if (def.player !== player || !(s.castling & def.bit)) continue;
    const k = cells[def.king], c = cells[def.rook];
    if (!k || ownerOf(k) !== player || !r.types[typeOf(k)].royal) continue;
    if (!c || ownerOf(c) !== player || !r.types[typeOf(c)].castler) continue;
    if (def.clear.some((sq) => cells[sq] || isPortal(s, sq))) continue;
    if (isPortal(s, def.kingTo) || isPortal(s, def.rookTo)) continue;
    if (def.pass.some((sq) => attacked(s, sq, enemy))) continue;   // includes the start
    seen[def.king * cells.length + def.rook] = 1;
    out.push([def.king, def.rook]);
  }
}

// Make `move` on the cells, with the mover's portal moved to its origin,
// run fn(royal square), and take it all back.
function trial(s, move, castle, fn) {
  const cells = s.cells, [from, to] = move;
  const moving = cells[from], player = ownerOf(moving);
  const royal = s.royal[player], portal = s.portals[player];
  s.portals[player] = from;
  let result;
  if (castle) {
    const rook = cells[castle.rook];
    cells[castle.king] = 0;
    cells[castle.rook] = 0;
    cells[castle.kingTo] = moving;
    cells[castle.rookTo] = rook;
    s.royal[player] = castle.kingTo;
    result = fn(castle.kingTo);
    cells[castle.kingTo] = 0;
    cells[castle.rookTo] = 0;
    cells[castle.king] = moving;
    cells[castle.rook] = rook;
  } else {
    const captured = cells[to], ep = epVictim(s, move), epPiece = ep >= 0 ? cells[ep] : 0;
    if (ep >= 0) cells[ep] = 0;
    cells[to] = moving;
    cells[from] = 0;
    if (from === royal) s.royal[player] = to;
    result = fn(s.royal[player]);
    cells[from] = moving;
    cells[to] = captured;
    if (ep >= 0) cells[ep] = epPiece;
  }
  s.royal[player] = royal;
  s.portals[player] = portal;
  return result;
}

// Walk out from `player`'s royal on `royal` as attacked() does, marking in
// `marks` every square the walks reach. Returns whether the royal is safe
// from all but a move off a marked square: false if it is attacked, or if
// a walk reached a portal (moving the mover's portal can then change any
// path).
function watch(s, player, royal, marks) {
  const cells = s.cells, by = other(player);
  const pw = s.portals[WHITE], pb = s.portals[BLACK];
  for (const { nv, reach, max } of attacksOf(s.board)[by]) {
    let at = royal;
    for (let i = 0; i < max; i++) {
      at = nv[at];
      if (at < 0) break;
      if (at === pw || at === pb) return false;
      marks[at] = 1;
      const x = cells[at];
      if (!x) continue;
      if (ownerOf(x) === by && reach[typeOf(x)] > i) return false;
      break;
    }
  }
  return true;
}

// The test of whether a move of `player`'s leaves its royal safe. Trying
// each move is the slow part. When the royal isn't in check and no path to
// it meets a portal, a move needs trying only if it is the royal's own,
// starts on a square of those paths, or is en passant: any other changes
// only squares off them (its origin becomes the mover's portal, its
// destination holds the mover's piece) and the old portal, which none
// reached. Otherwise, a move that isn't the royal's or en passant is
// tested first with its piece lifted off: what it leaves behind (an empty
// square, now the mover's portal) is the same for every move from that
// square, and its destination, not a portal, can only block a path or
// take the piece at its end. So one test per square settles every move
// from it that leaves the royal safe; only the rest need trying.
function legality(s, player) {
  const royal = s.royal[player], size = s.cells.length;
  if (royal < 0) return () => true;
  const enemy = other(player), marks = new Uint8Array(size);
  const safe = watch(s, player, royal, marks);
  const lifted = new Uint8Array(size);   // per origin: 0 untested, 1 safe, 2 not
  return (move) => {
    const [from, to] = move;
    if (from !== royal && to !== s.ep) {
      if (safe && !marks[from]) return true;
      if (!lifted[from]) lifted[from] = liftSafe(s, player, from, royal) ? 1 : 2;
      if (lifted[from] === 1) return true;
    }
    const castle = from === royal ? castleOf(s, move) : null;
    return !trial(s, move, castle, (royal) => royal >= 0 && attacked(s, royal, enemy));
  };
}

// The `seen` table pseudoMoves fills, kept between calls and cleared
// after each by its moves (clearing it all would cost more).
let SEEN = new Uint8Array(0);

function legalMoves(s, player) {
  const candidates = [], size = s.cells.length;
  if (SEEN.length < size * size) SEEN = new Uint8Array(size * size);
  castlingMoves(s, player, candidates, SEEN);
  pseudoMoves(s, player, candidates, SEEN);
  for (const [from, to] of candidates) SEEN[from * size + to] = 0;
  return candidates.filter(legality(s, player));
}

// Whether `player` has a legal move: legalMoves, a piece at a time,
// stopping at the first. The royal's moves (each needing a trial) and
// castling come last.
function anyMove(s, player) {
  const size = s.cells.length, royal = s.royal[player], legal = legality(s, player);
  if (SEEN.length < size * size) SEEN = new Uint8Array(size * size);
  const some = (moves) => {
    for (const [from, to] of moves) SEEN[from * size + to] = 0;
    return moves.some(legal);
  };
  for (let from = 0; from < size; from++) {
    if (from !== royal && some(pseudoMoves(s, player, [], SEEN, from, from + 1))) return true;
  }
  if (royal >= 0 && some(pseudoMoves(s, player, [], SEEN, royal, royal + 1))) return true;
  const castles = [];
  castlingMoves(s, player, castles, SEEN);
  return some(castles);
}

// Whether `player`'s royal on `royal` is safe with the piece on `from`
// lifted off and the mover's portal moved there.
function liftSafe(s, player, from, royal) {
  const cells = s.cells, piece = cells[from], portal = s.portals[player];
  cells[from] = 0;
  s.portals[player] = from;
  const safe = !attacked(s, royal, other(player));
  cells[from] = piece;
  s.portals[player] = portal;
  return safe;
}

// Play a move: rules.js plays it, but en passant and double steps are
// worked out here, along portal paths; then the mover's portal moves to
// the square the move left.
function play(s, move) {
  const [from, to] = move, r = s.board.chess;
  const moving = s.cells[from], player = ownerOf(moving);
  const isPawn = r.types[typeOf(moving)].pawn;
  const ep = epVictim(s, move);
  let victim = 0;
  if (ep >= 0) {
    victim = s.cells[ep];
    s.cells[ep] = 0;
  }
  // A double step: a pawn move onto an empty square that one step doesn't reach.
  const one = isPawn ? step(s, from, 0, forward(player)) : -1;
  const double = isPawn && ep < 0 && !s.cells[to] && to !== one && !capturesTo(s, from, to);
  s.ep = -1;   // rules.js's en passant is by geometry: keep it out
  const info = playMove(s, move);
  if (victim) info.captured = victim;
  s.ep = double ? one : -1;
  s.epPawn = double ? to : -1;
  s.portals = s.portals.slice();
  s.portals[player] = from;
  return info;
}

function moveNotation(s, move, legal) {
  if (epVictim(s, move) >= 0) {
    const name = (sq) => s.board.cells[sq].tags.name;
    return name(move[0])[0] + "x" + name(move[1]);
  }
  const ep = s.ep;
  s.ep = -1;
  const text = notation(s, move, legal);
  s.ep = ep;
  return text;
}

// Grounded Chess's neutral gray board first, then the Lichess boards.
const GRAY = ["#e4e1da", "#a8a49c"];   // [light, dark]
const COLOR_SCHEMES = {
  gray: { name: "Gray", cellFill: (cell) => GRAY[cell.tags.dark ? 1 : 0] },
  ...BOARD_SCHEMES,
};

// The swap: reflect the position across the middle rank and exchange its
// colors, then start the new mover's turn.
function swapColours(s) {
  const b = s.board, r = b.chess;
  const mirror = (sq) => (sq < 0 ? -1 : b.at(r.col[sq], r.rows - 1 - r.row[sq]));
  const cells = new Uint8Array(s.cells.length);
  s.cells.forEach((x, sq) => { if (x) cells[mirror(sq)] = x ^ 1; });   // the owner is the low bit
  s.cells = cells;
  s.royal = findRoyals(b, cells);
  // Rights are White's bits, then Black's, in the same order.
  const half = r.castling.length / 2, mask = (1 << half) - 1;
  s.castling = ((s.castling & mask) << half) | ((s.castling >> half) & mask);
  s.ep = mirror(s.ep);
  s.epPawn = mirror(s.epPawn);
  s.portals = [-1, mirror(s.portals[BLACK]), mirror(s.portals[WHITE])];
  if (s.last) s.last = s.last.map(mirror);
  s.turn = other(s.turn);
  base.refresh(s);
}

const base = chessGame({
  id: "aperture",
  title: "Aperture",
  url: import.meta.url,
  options: {
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "off",
    },
  },
  colorSchemes: COLOR_SCHEMES,
  rules: () => RULES,
  setup: () => [
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  init(s, { swap }) {
    s.swapRule = swap === "on";
    s.portals = [-1, -1, -1];   // [, blue (White's), vermilion (Black's)]
    s.epPawn = -1;              // the pawn that double-stepped past s.ep
  },
  clone(copy) {
    copy.portals = copy.portals.slice();
  },
  moves: legalMoves,
  anyMove,
  inCheck,
  play,
  notation: moveNotation,
  reasons: { stalemate: (loser) => `${loser} is stalemated.` },
  alphaBeta: { key: (s) => `${s.portals[WHITE]},${s.portals[BLACK]},${s.epPawn}` },
  // Each portal: its square tinted in its color, and a ring.
  positionMarkers(s) {
    const out = [];
    for (const p of [WHITE, BLACK]) {
      const sq = s.portals[p];
      if (sq < 0) continue;
      out.push({ id: sq, kind: "tint", color: PORTALS[p].tint }, { id: sq, kind: "ring", color: PORTALS[p].color, size: 0.7 });
    }
    return out;
  },
});

const game = withSwap({ ...base, swapColours }, { offer: (s) => s.swapRule && s.turn === BLACK && s.phase === "move" });

export default game;
