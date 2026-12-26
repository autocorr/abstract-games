// Three-Marble Chess (working title, from when the figurines were marbles):
// chess in which every piece but the Pawns and the King is a Hybrid, and the
// figurine you take each turn sets how your Hybrids move. No chance. Pure:
// no DOM; the chess comes from common/chess.
//
// One shared bag holds three gray figurines, a Rook, a Knight and a Bishop.
// A turn is a figurine chosen from those left ("take:R") and then the
// player's move, in which their Hybrids move as that piece. Taken figurines
// stay out until the bag is empty, when all three go back. So the third of
// every three is forced, for each player in turn: it is taken for them,
// without a ply.
// Pawns and the King move as in chess whatever is taken.
//
// Decisions the idea leaves open:
// - No check: a King may stand or move where it can be captured, and
//   capturing it wins.
// - A figurine that allows no legal move may not be taken; a player whom no
//   figurine in the bag allows one loses (stalemate).
// - No castling.
// - Pawns promote to a Hybrid (there is nothing to choose, so it is part of
//   the move).
// - Fifty-move rule and threefold repetition; the bag is part of a position.
//
// The three ways of moving share no moves, so a Hybrid is one type with all
// of them, and allow() keeps those of the taken figurine. Each side's Hybrids
// are drawn as the last figurine that side took, until it takes another.

import { makeBag, cloneBag, drawMarble, returnDrawn, isEmpty, bagPanel } from "../../common/bag.js";
import { chessGame, fiftyHint, pieceImage, positionKey, PLAYERS } from "../../common/chess/game.js";
import { ROOK, KNIGHT, BISHOP } from "../../common/chess/movement.js";
import {
  other, typeOf, notation, playMove, promotePending, pseudoMoves, STANDARD,
} from "../../common/chess/rules.js";
import { pieceSvg } from "../../common/pieces/cburnett/outline.js";
import { BLANK } from "./piece.js";

const TAKE = "take:";
const BAG = { R: 1, N: 1, B: 1 };
const FIGURINES = Object.keys(BAG);
const GRAY = "#a3a6ab";
const NAMES = { R: "Rook", N: "Knight", B: "Bishop" };

const RULES = {
  types: [
    { ...STANDARD.P, promote: ["H"] },
    { key: "H", name: "Hybrid", letter: "H", value: 4, moves: [...ROOK, ...KNIGHT, ...BISHOP], hybrid: true },
    STANDARD.K,
  ],
  check: false,
  stalemate: "loss",
};

// The figurine a Hybrid's step by (dx, dy) needs.
export function figurineOf(dx, dy) {
  if (!dx || !dy) return "R";
  return Math.abs(dx) === Math.abs(dy) ? "B" : "N";
}

const isHybrid = (s, x) => Boolean(s.board.chess.types[typeOf(x)].hybrid);
const left = (s) => FIGURINES.filter((c) => s.bag.counts[c]);

// The figurine the mover has taken this turn (before that, their last one).
const taken = (s) => s.figurines[s.turn];

// Whether the mover may make `move` having taken `figurine`.
function allowed(s, [from, to], figurine) {
  if (!isHybrid(s, s.cells[from])) return true;
  const r = s.board.chess;
  return figurineOf(r.col[to] - r.col[from], r.row[to] - r.row[from]) === figurine;
}

const bagKey = (s) => left(s).join("");

// Start the turn of s.turn: refill the bag if it is empty, find the
// figurines they may take, and take the last one for them. Returns the game's end, if
// there is none to take or the position is a third repetition.
function beginTurn(s) {
  s.phase = "draw";
  if (isEmpty(s.bag)) returnDrawn(s.bag);
  const moves = pseudoMoves(s, s.turn);
  s.choices = left(s).filter((c) => moves.some((m) => allowed(s, m, c)));
  s.forced = false;
  if (!s.choices.length) return { winner: other(s.turn), reason: "stalemate" };
  const key = positionKey(s) + "|" + bagKey(s);
  s.seen = s.clock ? [...s.seen, key] : [key];   // replaced, so clones may share it
  if (s.seen.filter((k) => k === key).length >= 3) return { winner: 0, reason: "repetition" };
  if (left(s).length === 1) {
    s.figurines[s.turn] = drawMarble(s.bag, s.choices[0]);
    s.forced = true;
  }
  return null;
}

const base = chessGame({
  id: "three-marble-chess",
  title: "Three-Marble Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [["H", "H", "H", "H", "K", "H", "H", "H"], Array(8).fill("P")],
  init(s) {
    s.bag = makeBag(BAG);
    s.figurines = [null, null, null];   // the last figurine each player took
    s.choices = null;   // the figurines the mover may take
    s.forced = false;   // whether this turn's figurine was the last one
    s.seen = [];        // positions since a capture or Pawn move
    beginTurn(s);
  },
  clone(copy) {
    copy.bag = cloneBag(copy.bag);
    copy.figurines = copy.figurines.slice();
  },
  // The choice of figurine, as a ply of the mover's (see toMove below).
  drawPly: {
    chances: (s) => s.choices.map((c) => ({ move: TAKE + c, p: 1 / s.choices.length })),
    apply(s, move) {
      s.figurines[s.turn] = drawMarble(s.bag, move.slice(TAKE.length));
    },
    skip: (s) => s.forced,
  },
  allow: (s, move) => allowed(s, move, taken(s)),
  play(s, move) {
    const info = playMove(s, move);
    if (info.promote) {
      promotePending(s, "H");
      info.promote = false;
    }
    return info;
  },
  afterMove(s) {
    if (s.royal[other(s.turn)] < 0) return null;   // chessGame ends the game
    s.turn = other(s.turn);
    const end = beginTurn(s);
    s.turn = other(s.turn);   // chessGame passes the turn
    return end;
  },
  notation(s, move, legal) {
    const r = s.board.chess, x = s.cells[move[0]];
    const promotes = r.types[typeOf(x)].pawn && (r.row[move[1]] === 0 || r.row[move[1]] === r.rows - 1);
    return notation(s, move, legal) + (promotes ? "=H" : "");
  },
  reasons: {
    royal: (loser) => `${loser}'s King was captured.`,
    stalemate: (loser) => `${loser} has no legal move.`,
    repetition: () => "The same position occurred three times.",
  },
  alphaBeta: { key: (s) => bagKey(s) + (s.phase === "move" ? taken(s) : "") },
});

const isTake = (move) => typeof move === "string" && move.startsWith(TAKE);
const took = (figurine) => `took ${NAMES[figurine].toLowerCase()}`;

const game = {
  ...base,
  marbles: Object.fromEntries(FIGURINES.map((f) => [f, { name: NAMES[f], image: pieceSvg(f, GRAY) }])),
  toMove: (s) => s.turn,
  // Start the turn afresh on a position edited by hand.
  refresh(s) {
    s.winner = null;
    s.reason = null;
    s.seen = [];
    const end = beginTurn(s);
    if (end) Object.assign(s, end);
    else if (s.forced) base.refresh(s);
    return s;
  },

  // A capture may lie behind any figurine, so the search's quiet positions
  // look at them all.
  alphaBeta: {
    ...base.alphaBeta,
    noisy: (s, move) => isTake(move) || base.alphaBeta.noisy(s, move),
    order: (s, move) => (!isTake(move) && move[1] === s.royal[other(s.turn)] ? 1000 : base.alphaBeta.order(s, move)),
  },

  // A Hybrid is drawn as the figurine its owner last took.
  piecesOf(s) {
    const image = (player) => (s.figurines[player] ? pieceImage(player, s.figurines[player]) : BLANK[player]);
    return base.piecesOf(s).map((p) => (isHybrid(s, s.cells[p.id]) ? { ...p, image: image(p.player) } : p));
  },

  moveLabel: (s, move) => `Take ${NAMES[move.slice(TAKE.length)]}`,
  // "took rook", then "Hd4"; the forced last figurine is told with the move.
  moveText(s, move) {
    if (isTake(move)) return took(move.slice(TAKE.length));
    return (s.forced ? `${took(taken(s))} · ` : "") + base.moveText(s, move);
  },

  chanceView(s) {
    return [bagPanel(s.bag, { active: s.winner === null && s.phase === "draw" })];
  },

  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    const parts = [];
    if (s.phase === "draw") {
      parts.push(`${name}: take a figurine.`);
    } else {
      const figurine = NAMES[taken(s)];
      parts.push(`${name} ${s.forced ? "takes the last figurine, the" : "took the"} ${figurine}: Hybrids move as ${figurine}s.`);
    }
    const countdown = fiftyHint(s);
    if (countdown) parts.push(countdown);
    return parts.join(" ");
  },
};

export default game;
