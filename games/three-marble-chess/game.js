// Three-Marble Chess (working title): chess in which every piece but the
// Pawns and the King is a Hybrid, and the marble you take each turn sets how
// your Hybrids move. No chance. Pure: no DOM; the chess comes from
// common/chess.
//
// One shared bag holds three marbles: red (Hybrids move as Rooks), yellow
// (Knights) and blue (Bishops). A turn is a marble chosen from those left
// ("take:R") and then the player's move. Taken marbles stay out until the
// bag is empty, when all three go back. So the third marble of every three
// is forced, for each player in turn: it is taken for them, without a ply.
// Pawns and the King move as in chess whatever is taken.
//
// Decisions the idea leaves open:
// - No check: a King may stand or move where it can be captured, and
//   capturing it wins.
// - A marble that allows no legal move may not be taken; a player whom no
//   marble in the bag allows one loses (stalemate).
// - No castling.
// - Pawns promote to a Hybrid (there is nothing to choose, so it is part of
//   the move).
// - Fifty-move rule and threefold repetition; the bag is part of a position.
//
// The three ways of moving share no moves, so a Hybrid is one type with all
// of them, and allow() keeps those of the taken color. Each side's Hybrids
// show the last marble that side took, until it takes another.

import { makeBag, cloneBag, drawMarble, returnDrawn, isEmpty, bagPanel } from "../../common/bag.js";
import { chessGame, fiftyHint, positionKey, PLAYERS } from "../../common/chess/game.js";
import { ROOK, KNIGHT, BISHOP } from "../../common/chess/movement.js";
import {
  other, typeOf, notation, playMove, promotePending, pseudoMoves, STANDARD,
} from "../../common/chess/rules.js";
import { hybridImage } from "./piece.js";

const TAKE = "take:";
const BAG = { R: 1, Y: 1, B: 1 };
const COLOURS = Object.keys(BAG);
const MARBLES = {
  R: { name: "Red", fill: "#d8432e", moves: "Rooks" },
  Y: { name: "Yellow", fill: "#f4c430", moves: "Knights" },
  B: { name: "Blue", fill: "#2f7fd0", moves: "Bishops" },
};

const RULES = {
  types: [
    { ...STANDARD.P, promote: ["H"] },
    { key: "H", name: "Hybrid", letter: "H", value: 4, moves: [...ROOK, ...KNIGHT, ...BISHOP], hybrid: true },
    STANDARD.K,
  ],
  check: false,
  stalemate: "loss",
};

// The marble a Hybrid's step by (dx, dy) needs.
export function colourOf(dx, dy) {
  if (!dx || !dy) return "R";
  return Math.abs(dx) === Math.abs(dy) ? "B" : "Y";
}

const isHybrid = (s, x) => Boolean(s.board.chess.types[typeOf(x)].hybrid);
const left = (s) => COLOURS.filter((c) => s.bag.counts[c]);

// The marble the mover has taken this turn (before that, their last one).
const taken = (s) => s.colours[s.turn];

// Whether the mover may make `move` having taken the marble `colour`.
function allowed(s, [from, to], colour) {
  if (!isHybrid(s, s.cells[from])) return true;
  const r = s.board.chess;
  return colourOf(r.col[to] - r.col[from], r.row[to] - r.row[from]) === colour;
}

const bagKey = (s) => left(s).join("");

// Start the turn of s.turn: refill the bag if it is empty, find the marbles
// they may take, and take the last one for them. Returns the game's end, if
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
    s.colours[s.turn] = drawMarble(s.bag, s.choices[0]);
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
    s.colours = [null, null, null];   // the last marble each player took
    s.choices = null;   // the marbles the mover may take
    s.forced = false;   // whether this turn's marble was the last one
    s.seen = [];        // positions since a capture or Pawn move
    beginTurn(s);
  },
  clone(copy) {
    copy.bag = cloneBag(copy.bag);
    copy.colours = copy.colours.slice();
  },
  // The choice of marble, as a ply of the mover's (see toMove below).
  drawPly: {
    chances: (s) => s.choices.map((c) => ({ move: TAKE + c, p: 1 / s.choices.length })),
    apply(s, move) {
      s.colours[s.turn] = drawMarble(s.bag, move.slice(TAKE.length));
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
const took = (colour) => `took ${MARBLES[colour].name.toLowerCase()}`;

const game = {
  ...base,
  marbles: MARBLES,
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

  // A capture may lie behind any marble, so the search's quiet positions
  // look at them all.
  alphaBeta: {
    ...base.alphaBeta,
    noisy: (s, move) => isTake(move) || base.alphaBeta.noisy(s, move),
    order: (s, move) => (!isTake(move) && move[1] === s.royal[other(s.turn)] ? 1000 : base.alphaBeta.order(s, move)),
  },

  // A Hybrid's marble shows the color its owner last took.
  piecesOf(s) {
    const fill = (player) => s.colours[player] && MARBLES[s.colours[player]].fill;
    return base.piecesOf(s).map((p) => (isHybrid(s, s.cells[p.id]) ? { ...p, image: hybridImage(p.player, fill(p.player)) } : p));
  },

  moveLabel(s, move) {
    const { name, moves } = MARBLES[move.slice(TAKE.length)];
    return `${name}: ${moves}`;
  },
  // "took red", then "Hd4"; the forced last marble is told with the move.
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
      parts.push(`${name}: take a marble.`);
    } else {
      const { name: colour, moves } = MARBLES[taken(s)];
      parts.push(`${name} ${s.forced ? "takes the last marble" : "took"}${s.forced ? "," : ""} ${colour.toLowerCase()}: Hybrids move as ${moves}.`);
    }
    const countdown = fiftyHint(s);
    if (countdown) parts.push(countdown);
    return parts.join(" ");
  },
};

export default game;
