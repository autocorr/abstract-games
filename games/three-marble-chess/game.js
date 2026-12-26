// Three-Marble Chess (working title): chess in which every piece but the
// Pawns and the King is a Hybrid, and a marble drawn each turn says how the
// Hybrids move. Pure: no DOM; the chess comes from common/chess.
//
// One shared bag holds three marbles: red (Hybrids move as Rooks), yellow
// (Knights) and blue (Bishops). A turn is a draw ("draw:R") and then the
// player's move. Drawn marbles stay out until the bag is empty, and it is
// refilled before the next draw; so the third marble of every three is
// known beforehand, and falls to each player in turn. Pawns and the King
// move as in chess whatever is drawn.
//
// Decisions the idea leaves open:
// - No check: what attacks a King depends on the next draw, so a King may
//   stand or move where it can be captured, and capturing it wins. A King
//   that the next draw could let the opponent capture glows red.
// - Castling is a King move, so any draw allows it, with the Hybrid in the
//   corner; without check, attacked squares don't matter.
// - Pawns promote to a Hybrid (there is nothing to choose, so it is part of
//   the move).
// - No legal move after the draw is a draw, as is the fifty-move rule. No
//   draw by repetition.
//
// The three ways of moving share no moves, so a Hybrid is one type with all
// of them, and allow() keeps those of the drawn color.

import { makeBag, cloneBag, drawOutcomes, drawMarble, returnDrawn, isEmpty, totalCounts, bagPanel } from "../../common/bag.js";
import { chessGame, fiftyHint, PLAYERS } from "../../common/chess/game.js";
import { ROOK, KNIGHT, BISHOP } from "../../common/chess/movement.js";
import { other, ownerOf, typeOf, notation, playMove, promotePending, STANDARD, STANDARD_CASTLING } from "../../common/chess/rules.js";
import { hybridImage } from "./piece.js";
import { winChance } from "./evaluate.js";

const BAG = { R: 1, Y: 1, B: 1 };
const MARBLES = {
  R: { name: "Red", fill: "#d8432e", moves: "Rooks" },
  Y: { name: "Yellow", fill: "#f4c430", moves: "Knights" },
  B: { name: "Blue", fill: "#2f7fd0", moves: "Bishops" },
};

const RULES = {
  types: [
    { ...STANDARD.P, promote: ["H"] },
    { key: "H", name: "Hybrid", letter: "H", value: 4, moves: [...ROOK, ...KNIGHT, ...BISHOP], castler: true, hybrid: true },
    STANDARD.K,
  ],
  castling: STANDARD_CASTLING,
  check: false,
};

// The marble a Hybrid's step by (dx, dy) needs.
export function colourOf(dx, dy) {
  if (!dx || !dy) return "R";
  return Math.abs(dx) === Math.abs(dy) ? "B" : "Y";
}

const isHybrid = (s, x) => Boolean(s.board.chess.types[typeOf(x)].hybrid);

// The bag the next draw is from: refilled if it is empty.
const nextBag = (s) => (isEmpty(s.bag) ? makeBag(totalCounts(s.bag)) : s.bag);

// The chance (0 to 1) that the next draw lets `by` capture on `sq`.
export function captureChance(s, sq, by) {
  const r = s.board.chess, bag = nextBag(s).counts;
  const colours = new Set();
  for (const { rv, reach } of r.attack[by]) {
    const ray = r.rays[rv][sq];
    const i = ray.findIndex((at) => s.cells[at]);
    if (i < 0) continue;
    const x = s.cells[ray[i]];
    if (ownerOf(x) !== by || reach[typeOf(x)] <= i) continue;
    if (!isHybrid(s, x)) return 1;
    colours.add(colourOf(...r.vecs[rv]));
  }
  let hit = 0, all = 0;
  for (const [c, n] of Object.entries(bag)) {
    all += n;
    if (colours.has(c)) hit += n;
  }
  return hit / all;
}

// The mover's King's danger while they choose their move.
const danger = (s) => (s.winner === null && s.phase === "move" ? captureChance(s, s.royal[s.turn], other(s.turn)) : 0);

const base = chessGame({
  id: "three-marble-chess",
  title: "Three-Marble Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [["H", "H", "H", "H", "K", "H", "H", "H"], Array(8).fill("P")],
  init(s) {
    s.bag = makeBag(BAG);
    s.colour = null;   // the last marble drawn
  },
  clone(copy) {
    copy.bag = cloneBag(copy.bag);
  },
  drawPly: {
    chances: (s) => drawOutcomes(nextBag(s)),
    apply(s, move) {
      if (isEmpty(s.bag)) returnDrawn(s.bag);
      s.colour = drawMarble(s.bag, move);
    },
  },
  allow(s, [from, to]) {
    if (!isHybrid(s, s.cells[from])) return true;
    const r = s.board.chess;
    return colourOf(r.col[to] - r.col[from], r.row[to] - r.row[from]) === s.colour;
  },
  play(s, move) {
    const info = playMove(s, move);
    if (info.promote) {
      promotePending(s, "H");
      info.promote = false;
    }
    return info;
  },
  notation(s, move, legal) {
    const r = s.board.chess, x = s.cells[move[0]];
    const promotes = r.types[typeOf(x)].pawn && (r.row[move[1]] === 0 || r.row[move[1]] === r.rows - 1);
    return notation(s, move, legal) + (promotes ? "=H" : "");
  },
  markers: (s) => (danger(s) ? [{ id: s.royal[s.turn], kind: "check" }] : []),
  reasons: {
    royal: (loser) => `${loser}'s King was captured.`,
    stalemate: () => "No legal move.",
  },
});

const game = {
  ...base,
  marbles: MARBLES,
  winChance: (s) => winChance(s, nextBag),
  exploration: 0.3,

  // A Hybrid's marble shows the color it moves by.
  piecesOf(s) {
    const fill = s.colour && MARBLES[s.colour].fill;
    return base.piecesOf(s).map((p) => (isHybrid(s, s.cells[p.id]) ? { ...p, image: hybridImage(p.player, fill) } : p));
  },

  chanceView(s) {
    return [bagPanel(s.bag, { active: s.winner === null && s.phase === "draw" })];
  },

  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    if (s.phase === "draw") return `${name} draws a marble…`;
    const { name: colour, moves } = MARBLES[s.colour];
    const parts = [`${name} drew ${colour.toLowerCase()}: Hybrids move as ${moves}.`];
    const p = danger(s);
    if (p) parts.push(p === 1 ? "The King can be captured next turn!" : `The King can be captured on ${Math.round(p * 100)}% of draws!`);
    const countdown = fiftyHint(s);
    if (countdown) parts.push(countdown);
    return parts.join(" ");
  },
};

export default game;
