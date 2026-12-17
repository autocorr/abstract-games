// Magnetic Chess (João Pedro Neto and Claude Chaunier, 1996): every piece
// but the Kings is magnetic. Pure: no DOM; the chess comes from
// common/chess.
//
// The rules, as on the inventors' page:
// - There is no check, checkmate or stalemate: you win by capturing the
//   enemy King. A player with no legal move loses.
// - White's pieces are positive and Black's negative; the Kings are
//   neutral. When a piece other than a King ends its move, the nearest
//   piece in each of the four orthogonal directions (at any distance) is
//   moved: an enemy piece is attracted, sliding toward the mover until it
//   stands beside it; a friendly piece is repelled, sliding away until the
//   next piece or the board's edge stops it. A King is never moved, moves
//   nothing, and blocks the field: a King nearest in a direction shields
//   the pieces behind it. Displaced pieces never capture and move nothing
//   in turn. (The sample games settle the distances: after 4...f5 a Knight
//   repelled from f4 slides to f2, beside the Bishop on f1, and the next
//   move is Qf3, then Nxh1.)
// - In castling the field acts from the Rook's new square.
// - A Pawn repelled to its last rank promotes; its owner, the mover,
//   chooses the piece. (Only the mover's own Pawns can be pushed so, and
//   at most one per move.)
// - A Pawn may move two squares from its first or second rank, even if it
//   has moved before. There is no en passant.
// - A piece displaced from a castling square ends that castling right.
// - 50 moves each without a capture or Pawn move, or a position occurring
//   three times, draws.
//
// s.pulled lists the displacements of the last move, [[from, to], ...].

import { chessGame } from "../../common/chess/game.js";
import {
  WHITE, other, legalMoves, playMove, attacked, ownerOf, typeOf, standardTypes, STANDARD_CASTLING, STANDARD_SETUP,
} from "../../common/chess/rules.js";

const RULES = {
  types: [
    ...standardTypes(),
  ],
  castling: STANDARD_CASTLING,
  check: false,
  stalemate: "loss",
};

const PULL = "#e8a20c";   // the trail of a displaced piece

// The board's four orthogonal vectors, as indices into its rays.
const orthogonals = new WeakMap();
function orthoOf(r) {
  let dirs = orthogonals.get(r);
  if (!dirs) {
    dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => r.vecs.findIndex(([dx, dy]) => dx === x && dy === y));
    orthogonals.set(r, dirs);
  }
  return dirs;
}

// The magnetic field of the piece on `sq`: attract or repel the nearest
// piece in each orthogonal direction. Returns the displacements, [[from,
// to], ...].
export function magnetize(s, sq) {
  const r = s.board.chess, cells = s.cells, x = cells[sq], pulled = [];
  if (!x || r.types[typeOf(x)].royal) return pulled;
  const owner = ownerOf(x);
  for (const v of orthoOf(r)) {
    const ray = r.rays[v][sq];
    let i = 0;
    while (i < ray.length && !cells[ray[i]]) i++;
    if (i === ray.length) continue;
    const y = cells[ray[i]];
    if (r.types[typeOf(y)].royal) continue;
    let j = 0;   // attracted: to the square beside the mover
    if (ownerOf(y) === owner) {   // repelled: as far as it goes
      j = i;
      while (j + 1 < ray.length && !cells[ray[j + 1]]) j++;
    }
    if (j === i) continue;
    cells[ray[j]] = y;
    cells[ray[i]] = 0;
    pulled.push([ray[i], ray[j]]);
  }
  return pulled;
}

// Pawns of `player` on their first rank (which may double-step too): the
// extra moves, appended to `out`.
function firstRankSteps(s, player, out) {
  const r = s.board.chess, cells = s.cells, b = s.board;
  const row = player === WHITE ? 0 : r.rows - 1, dy = player === WHITE ? 1 : -1;
  for (let col = 0; col < r.cols; col++) {
    const from = b.at(col, row), x = cells[from];
    if (!x || ownerOf(x) !== player || !r.types[typeOf(x)].pawn) continue;
    const one = b.at(col, row + dy), two = b.at(col, row + 2 * dy);
    if (!cells[one] && !cells[two]) out.push([from, two]);
  }
  return out;
}

const base = chessGame({
  id: "magnetic-chess",
  title: "Magnetic Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => STANDARD_SETUP,
  repetition: 3,
  init(s) {
    s.pulled = [];
  },
  moves: (s, player) => firstRankSteps(s, player, legalMoves(s, player, null)),
  play(s, move) {
    const info = playMove(s, move);
    s.ep = -1;
    s.epPawn = -1;
    const r = s.board.chess;
    s.pulled = magnetize(s, info.castle ? info.castle.rookTo : info.landing);
    for (const [from, to] of s.pulled) {
      if (s.castling) {
        for (const def of r.castling) if (def.rook === from) s.castling &= ~def.bit;
      }
      const y = s.cells[to], owner = ownerOf(y);
      if (r.types[typeOf(y)].pawn && r.row[to] === (owner === WHITE ? r.rows - 1 : 0)) {
        s.pending = to;
        info.promote = true;
      }
    }
    return info;
  },
  // The displaced pieces' trails, and the mover's King glows red while
  // it stands attacked, as if in check.
  markers(s) {
    const out = s.pulled.map(([from, to]) => ({ id: from, kind: "path", ids: [from, to], color: PULL, width: 0.08 }));
    if (s.winner === null && s.phase === "move") {
      const king = s.royal[s.turn];
      if (king >= 0 && attacked(s, king, other(s.turn))) out.push({ id: king, kind: "check" });
    }
    return out;
  },
  alphaBeta: true,
  reasons: {
    royal: (loser) => `${loser}'s King was captured.`,
    stalemate: (loser) => `${loser} has no legal move.`,
  },
});

const game = {
  ...base,
  // The move lands first; then the field acts.
  animate(before, move) {
    if (!Array.isArray(move) || before.phase !== "move") return [];
    const after = base.clone(before);
    base.applyMove(after, move);
    if (!after.pulled.length) return [];
    const frame = base.clone(before);
    playMove(frame, move);
    frame.pulled = [];
    return [{ state: frame, markers: frame.last.map((id) => ({ id, kind: "tint" })) }];
  },
};

export default game;
