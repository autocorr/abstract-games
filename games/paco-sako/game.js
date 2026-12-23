// Paco Ŝako, by Felix Albers: chess in which pieces are never captured but
// united. Pure: no DOM. The rules are in rules.js, after the library behind
// pacoplay.com, with these decisions where a page or the library leaves
// something open:
//
// - A chain must be finished, so a move into a union is only legal if the
//   released piece, or one it releases in turn, can come to rest.
// - A chain may not return to a position it has already been through this
//   turn, which would let a turn go on for ever. Nothing is lost by it: any
//   end of the chain could have been reached without the loop.
// - A right to castle also goes when a chain releases the Rook from its
//   square; the library lets whichever piece took its place castle instead.
// - A player with no legal move draws. The library does not say.
//
// As in the library, nobody has to answer Ŝako, and a King may move into it.
// 50 moves each without a new union or a promotion draw, as does a position
// that occurs three times.

import { squareBoard } from "../../common/board/square.js";
import { BOARD_SCHEMES, PLAYERS, PROMOTE, pieceImage } from "../../common/chess/game.js";
import { cachedBoards } from "../../common/engine.js";
import {
  WHITE, BLACK, P, LETTERS, other, pieceOf, startPosition, clonePosition, kingSquare, positionKey, plyKey,
  plies, playPly, describePly, canFinish, inSako,
} from "./rules.js";
import { chooseMove } from "./ai.js";

const DRAW_TURNS = 100;   // turns without progress, counting each player's
const REPEATS = 3;
const NAMES = { Q: "Queen", R: "Rook", B: "Bishop", N: "Knight" };

// A union's pieces side by side, White's on the left. A released piece
// stands over the union it leaves, faded meanwhile, a little above it and
// outlined in gold.
const UNION = { size: 0.74, x: 0.19, y: 0.05, faded: 0.5 };
const RELEASED = { size: 0.94, y: 0.14, halo: "#ffc62e" };

function legalPlies(s) {
  return plies(s).filter((move) => {
    // Only a chain can fail to finish.
    if (s.phase === "move" && !describePly(s, move).releases) return true;
    const next = clonePosition(s);
    playPly(next, move);
    return next.turn !== s.turn || canFinish(next, s.seen);
  });
}

// A position between turns: is the game over, and if not, what are the
// mover's plies?
function settle(s) {
  s.seen = [];
  const key = positionKey(s);
  // Nothing before a new union or a promotion can occur again.
  s.history = s.clock ? [...s.history, key] : [key];
  if (s.won) end(s, s.won, "paco");
  else if (s.clock >= DRAW_TURNS) end(s, 0, "progress");
  else if (s.history.filter((k) => k === key).length >= REPEATS) end(s, 0, "repetition");
  else {
    s.moves = legalPlies(s);
    if (!s.moves.length) end(s, 0, "stuck");
  }
}

function end(s, winner, reason) {
  s.winner = winner;
  s.reason = reason;
  s.moves = [];
}

function applyMove(s, move) {
  if (Array.isArray(move)) s.last = s.phase === "chain" ? [...s.last, move[1]] : move.slice();
  const mover = s.turn;
  playPly(s, move);
  if (s.won || s.phase === "move") settle(s);
  else {
    s.seen = s.turn === mover ? [...s.seen, plyKey(s)] : [];
    s.moves = legalPlies(s);
  }
  return null;
}

const name = (s, sq) => s.board.cells[sq].tags.name;
const letter = (t) => (t === P ? "" : LETTERS[t]);

// The library's notation: "e2>e4", "Ng1xe5" and "Ng1xRe5" for a new union
// with a Pawn and a Rook, "NPe5>f7" for a union moved by its Knight, and
// "Ng1>Pe5" then ">e6" for a chain that releases a Pawn.
function plyText(s, move) {
  if (typeof move === "string") return "=" + move.slice(PROMOTE.length);
  const d = describePly(s, move), [from, to] = move;
  if (d.castle) return d.castle.name;
  const start = s.phase === "chain" ? ""
    : (d.partner ? LETTERS[d.t] + LETTERS[d.partner] : letter(d.t)) + name(s, from);
  if (d.unites) return `${start}x${letter(d.unites)}${name(s, to)}`;
  return `${start}>${d.releases ? LETTERS[d.releases] : ""}${name(s, to)}`;
}

const nameOf = (scheme, player) => ((scheme && scheme.players) || PLAYERS)[player].name;

const game = {
  id: "paco-sako",
  title: "Paco Ŝako",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: BOARD_SCHEMES,
  schemesInText: false,

  createBoard: cachedBoards(() => "", () => squareBoard({ cols: 8, look: "lichess" })),

  initialState(board) {
    const s = { board, ...startPosition(), last: [], history: [], seen: [], moves: [], winner: null, reason: null };
    settle(s);
    return s;
  },

  clone: clonePosition,   // the arrays in a state are replaced, never changed

  // Take up a position edited by hand (tests).
  refresh(s) {
    s.winner = null;
    s.reason = null;
    s.history = [];
    settle(s);
    return s;
  },

  toMove: (s) => s.turn,
  legalMoves: (s) => s.moves,
  applyMove,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  aiMove: chooseMove,

  // A released piece moves on from where it stands.
  forcedCell: (s) => (s.phase === "chain" ? s.at : null),

  piecesOf(s) {
    const out = [];
    s.cells.forEach((x, id) => {
      const white = pieceOf(x, WHITE), black = pieceOf(x, BLACK);
      const piece = (player, t, more) => out.push({ id, player, image: pieceImage(player, LETTERS[t]), ...more });
      if (white && black) {
        const look = { imageSize: [UNION.size, UNION.size], ...(s.hand && id === s.at ? { opacity: UNION.faded } : {}) };
        piece(BLACK, black, { ...look, offset: [UNION.x, -UNION.y] });
        piece(WHITE, white, { ...look, offset: [-UNION.x, UNION.y] });
      } else if (white) piece(WHITE, white);
      else if (black) piece(BLACK, black);
    });
    if (s.hand) {
      const y = s.board.cells[s.at].coord.row === 7 ? RELEASED.y : -RELEASED.y;
      out.push({
        id: s.at, player: s.turn, image: pieceImage(s.turn, LETTERS[s.hand]),
        imageSize: [RELEASED.size, RELEASED.size], offset: [0, y], halo: RELEASED.halo,
      });
    }
    return out;
  },

  // The squares of the last move, and a King in Ŝako (or united) in red.
  markers(s) {
    const out = [...new Set(s.last)].map((id) => ({ id, kind: "tint" }));
    if (s.winner) out.push({ id: kingSquare(s.cells, other(s.winner)), kind: "check" });
    else if (s.winner === null && s.phase === "move" && inSako(s, s.turn)) {
      out.push({ id: kingSquare(s.cells, s.turn), kind: "check" });
    }
    return out;
  },

  moveLabel: (s, move) => (move.startsWith(PROMOTE) ? `Promote to ${NAMES[move.slice(PROMOTE.length)]}` : null),

  // With "+" for Ŝako and "#" for uniting with the King.
  moveText(s, move) {
    const next = clonePosition(s);
    playPly(next, move);
    const ended = next.won || next.turn !== s.turn;
    return plyText(s, move) + (next.won ? "#" : ended && next.phase === "move" && inSako(next, next.turn) ? "+" : "");
  },

  turnHint(s, scheme) {
    if (s.winner !== null) return "";
    const mover = nameOf(scheme, s.turn);
    if (s.phase === "promote") return `${mover}: choose a piece to promote to.`;
    if (s.phase === "chain") return `${mover}: move the released ${s.hand === P ? "Pawn" : NAMES[LETTERS[s.hand]]}.`;
    const parts = [`${mover} to move.`];
    if (inSako(s, s.turn)) parts.push("Ŝako!");
    const left = Math.ceil((DRAW_TURNS - s.clock) / 2);
    if (left <= 10) parts.push(`Draw in ${left} ${left === 1 ? "move" : "moves"} each without a new union or a promotion.`);
    return parts.join(" ");
  },

  outcomeLines(s, result, scheme) {
    return [{
      paco: () => `${nameOf(scheme, s.winner)} united with the enemy King: Paco Ŝako!`,
      progress: () => "50 moves each without a new union or a promotion.",
      repetition: () => "The same position occurred three times.",
      stuck: () => `${nameOf(scheme, s.turn)} has no legal move.`,
    }[s.reason]()];
  },
};
export default game;
