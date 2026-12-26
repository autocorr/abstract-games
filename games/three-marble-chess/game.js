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
// - Check: after your move, your King may not stand where the opponent could
//   capture it with a marble they could then take. So taking a marble also
//   denies it to them, and may be the answer to a check. At the start of a
//   turn the King is in check if it is attacked under any marble that the
//   mover could leave the opponent.
// - No marble that allows a legal move: checkmate in check, else stalemate
//   (a draw). A marble that allows no legal move may not be taken.
// - Castling is a King move, so any marble allows it, with the Hybrid in the
//   corner; not out of, through or into attack under the marbles left.
// - Pawns promote to a Hybrid (there is nothing to choose, so it is part of
//   the move).
// - Fifty-move rule and threefold repetition; the bag is part of a position.
//
// The three ways of moving share no moves, so a Hybrid is one type with all
// of them, and allow() keeps those of the taken color. The rules spec has no
// check of its own (check: false), as attacks depend on the marbles.

import { makeBag, cloneBag, drawMarble, returnDrawn, isEmpty, bagPanel } from "../../common/bag.js";
import { chessGame, fiftyHint, positionKey, PLAYERS } from "../../common/chess/game.js";
import { ROOK, KNIGHT, BISHOP } from "../../common/chess/movement.js";
import {
  other, ownerOf, typeOf, notation, playMove, promotePending, pseudoMoves, isEnPassant, STANDARD, STANDARD_CASTLING,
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
const left = (s) => COLOURS.filter((c) => s.bag.counts[c]);

// The marbles the mover's opponent may have next turn: those left once the
// mover has taken one (all three after the last), or, before that, those
// the mover could leave.
function replies(s) {
  const colours = left(s);
  if (s.phase === "move") return colours.length ? colours : COLOURS;
  return colours.length === 2 ? colours : COLOURS;
}

// Could `by` capture on `sq` with one of the marbles `colours`?
export function attackedWith(s, sq, by, colours) {
  const r = s.board.chess, cells = s.cells;
  for (const { rv, reach } of r.attack[by]) {
    const ray = r.rays[rv][sq];
    for (let i = 0; i < ray.length; i++) {
      const x = cells[ray[i]];
      if (!x) continue;
      if (ownerOf(x) === by && reach[typeOf(x)] > i &&
          (!isHybrid(s, x) || colours.includes(colourOf(...r.vecs[rv])))) return true;
      break;
    }
  }
  return false;
}

// Whether the mover, having taken s.colour, may make `move`.
function allow(s, move, { royalTo, castle }) {
  const r = s.board.chess, cells = s.cells, [from, to] = move;
  const x = cells[from], foe = other(ownerOf(x)), colours = replies(s);
  if (isHybrid(s, x) && colourOf(r.col[to] - r.col[from], r.row[to] - r.row[from]) !== s.colour) return false;
  if (castle && castle.pass.some((sq) => attackedWith(s, sq, foe, colours))) return false;
  // Make the move on the cells, look at the King, and take it back.
  const undo = [];
  const put = (sq, y) => {
    undo.push(sq, cells[sq]);
    cells[sq] = y;
  };
  if (castle) {
    const rook = cells[castle.rook];
    put(castle.king, 0);
    put(castle.rook, 0);
    put(castle.kingTo, x);
    put(castle.rookTo, rook);
  } else {
    if (isEnPassant(s, move)) put(s.epPawn, 0);
    put(to, x);
    put(from, 0);
  }
  const safe = !attackedWith(s, royalTo, foe, colours);
  for (let i = undo.length - 2; i >= 0; i -= 2) cells[undo[i]] = undo[i + 1];
  return safe;
}

const inCheck = (s, player) => attackedWith(s, s.royal[player], other(player), replies(s));

// Would taking `colour` leave the mover a legal move? (Castling is never the
// only one: the King could step onto the square it crosses.)
function playable(s, colour) {
  const { phase, colour: before } = s;
  s.phase = "move";
  s.colour = colour;
  s.bag.counts[colour]--;
  const king = s.royal[s.turn];
  const found = pseudoMoves(s, s.turn).some((m) => allow(s, m, { royalTo: m[0] === king ? m[1] : king, castle: null }));
  s.bag.counts[colour]++;
  s.phase = phase;
  s.colour = before;
  return found;
}

const bagKey = (s) => left(s).join("");

// Start the turn of s.turn: refill the bag if it is empty, find the marbles
// they may take, and take the last one for them. Returns the game's end, if
// there is none.
function beginTurn(s) {
  s.phase = "draw";
  if (isEmpty(s.bag)) returnDrawn(s.bag);
  s.choices = left(s).filter((c) => playable(s, c));
  s.forced = false;
  if (!s.choices.length) {
    return inCheck(s, s.turn) ? { winner: other(s.turn), reason: "checkmate" } : { winner: 0, reason: "stalemate" };
  }
  const key = positionKey(s) + "|" + bagKey(s);
  s.seen = s.clock ? [...s.seen, key] : [key];   // replaced, so clones may share it
  if (s.seen.filter((k) => k === key).length >= 3) return { winner: 0, reason: "repetition" };
  if (left(s).length === 1) {
    s.colour = drawMarble(s.bag, s.choices[0]);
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
    s.colour = null;    // the last marble taken
    s.choices = null;   // the marbles the mover may take
    s.forced = false;   // whether this turn's marble was the last one
    s.seen = [];        // positions since a capture or Pawn move
    beginTurn(s);
  },
  clone(copy) {
    copy.bag = cloneBag(copy.bag);
  },
  // The choice of marble, as a ply of the mover's (see toMove below).
  drawPly: {
    chances: (s) => s.choices.map((c) => ({ move: TAKE + c, p: 1 / s.choices.length })),
    apply(s, move) {
      s.colour = drawMarble(s.bag, move.slice(TAKE.length));
    },
    skip: (s) => s.forced,
  },
  allow,
  inCheck,
  play(s, move) {
    const info = playMove(s, move);
    if (info.promote) {
      promotePending(s, "H");
      info.promote = false;
    }
    return info;
  },
  afterMove(s) {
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
  // chessGame marks check once the marble is taken; this is before.
  markers: (s) => (s.winner === null && s.phase === "draw" && inCheck(s, s.turn) ? [{ id: s.royal[s.turn], kind: "check" }] : []),
  reasons: {
    repetition: () => "The same position occurred three times.",
  },
  alphaBeta: { key: (s) => bagKey(s) + s.colour },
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
  },

  // A Hybrid's marble shows the color it moves by, once one is taken.
  piecesOf(s) {
    const fill = s.colour && (s.phase === "move" || s.winner !== null) ? MARBLES[s.colour].fill : null;
    return base.piecesOf(s).map((p) => (isHybrid(s, s.cells[p.id]) ? { ...p, image: hybridImage(p.player, fill) } : p));
  },

  moveLabel(s, move) {
    const { name, moves } = MARBLES[move.slice(TAKE.length)];
    return `${name}: ${moves}`;
  },
  // "took red", then "Hd4"; the forced last marble is told with the move.
  moveText(s, move) {
    if (isTake(move)) return took(move.slice(TAKE.length));
    return (s.forced ? `${took(s.colour)} · ` : "") + base.moveText(s, move);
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
      const { name: colour, moves } = MARBLES[s.colour];
      parts.push(`${name} ${s.forced ? "takes the last marble" : "took"}${s.forced ? "," : ""} ${colour.toLowerCase()}: Hybrids move as ${moves}.`);
    }
    if (inCheck(s, s.turn)) parts.push("Check!");
    const countdown = fiftyHint(s);
    if (countdown) parts.push(countdown);
    return parts.join(" ");
  },
};

export default game;
