// Benedict Chess, by W. D. Troyka: chess without capturing. Pure: no DOM;
// the chess comes from common/chess.
//
// Pieces move as in chess but only to empty squares: there are no captures,
// so no en passant, and Pawns never move diagonally. At the end of a move,
// every enemy piece the moved piece attacks (as it would capture in chess,
// along each line up to the first piece) changes color. You win by turning
// the enemy King. There is no check: a King may stand attacked and may
// castle out of, through or into attack. In castling only the King flips
// pieces (as SchemingMind plays it), and a Rook that has changed color, even
// if it later changed back, may no longer castle. A promoted Pawn flips as
// the piece it promotes to. Stalemate draws, as do 50 moves each without a
// Pawn move and threefold repetition. The AI is always the alpha-beta search.
//
// Two Kings (an optional setup): a King stands in place of each Queen, and
// you win when the enemy has no King left, having flipped both. A flipped
// King may be flipped back. A King that has changed color, like such a
// Rook, may no longer castle. s.royal (the one royal square per side the
// chess rules track) points to the King that may still castle, if any.
//
// Swap (pie rule, common/swap.js, optional, off by default, not in the
// rules text): with "1 move", after White's first move Black may swap
// instead of moving. With "3 moves", the first player plays White's first
// move, Black's first move and White's second move, and then the second
// player (Black) may swap. Swapping reflects the position across the
// middle of the board and exchanges its colors (pieces and castling
// rights), so each player keeps their color and side of the board, and
// White moves next. In the 3-move opening no move may flip a King (the
// first player, moving for both sides, could otherwise simply win). The
// search sees the swap as a move like any other, so
// the first player's AI plays an opening it is content to have swapped.

import { chessGame, PROMOTE } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn, CAN_CAPTURE } from "../../common/chess/movement.js";
import { legalMoves, playMove, notation, ownerOf, typeOf, other, findRoyals, WHITE, BLACK } from "../../common/chess/rules.js";
import { withSwap } from "../../common/swap.js";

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
  check: false,
};

const FLIPPED = "#e8a20c";   // the outline on a square whose piece changed color

// The squares of the enemy pieces the piece on `sq` attacks.
export function attackedBy(s, sq) {
  const r = s.board.chess, cells = s.cells, x = cells[sq], player = ownerOf(x);
  const out = [];
  for (const { v, can, max } of r.moves[player][typeOf(x)]) {
    if (!(can & CAN_CAPTURE)) continue;
    const ray = r.rays[v][sq], reach = Math.min(ray.length, max);
    for (let i = 0; i < reach; i++) {
      const y = cells[ray[i]];
      if (!y) continue;
      if (ownerOf(y) !== player && !out.includes(ray[i])) out.push(ray[i]);
      break;
    }
  }
  return out;
}

// Turn the pieces the piece on `sq` attacks; returns whether one was a King.
function flipFrom(s, sq) {
  const r = s.board.chess, cells = s.cells;
  const flipped = attackedBy(s, sq);
  let king = false;
  for (const at of flipped) {
    if (r.types[typeOf(cells[at])].royal) king = true;
    cells[at] ^= 1;   // the owner bit of the piece code
    for (const def of r.castling) if (def.rook === at || def.king === at) s.castling &= ~def.bit;
  }
  s.flipped = flipped;
  if (king && s.twoKings) pointRoyals(s);
  return king;
}

// The number of Kings `player` has.
function kingsOf(s, player) {
  const types = s.board.chess.types;
  let n = 0;
  for (const x of s.cells) if (x && ownerOf(x) === player && types[typeOf(x)].royal) n++;
  return n;
}

// With two Kings a side, point each side's royal square to the King on its
// castling square while that King may castle, else to any King it has.
function pointRoyals(s) {
  const r = s.board.chess;
  s.royal = findRoyals(s.board, s.cells);
  for (const def of r.castling) if (s.castling & def.bit) s.royal[def.player] = def.king;
}

// Whether `move` would turn the enemy King.
function flipsKing(s, move) {
  const after = base.clone(s);
  const { landing } = playMove(after, move);
  const r = s.board.chess;
  return attackedBy(after, landing).some((at) => r.types[typeOf(after.cells[at])].royal);
}

// For the AI, from `player`'s view: enemy pieces close to a King (the
// first piece within two squares along each line from it) threaten to
// turn it with their next move.
function kingDanger(s, player) {
  const r = s.board.chess, cells = s.cells;
  let danger = 0;
  for (let sq = 0; sq < cells.length; sq++) {
    const x = cells[sq];
    if (!x || !r.types[typeOf(x)].royal) continue;
    const owner = ownerOf(x);
    let near = 0;
    for (const { v } of r.moves[owner][typeOf(x)]) {
      const ray = r.rays[v][sq];
      for (let i = 0; i < Math.min(2, ray.length); i++) {
        const y = cells[ray[i]];
        if (!y) continue;
        if (ownerOf(y) !== owner) near++;
        break;
      }
    }
    danger += owner === player ? -40 * near : 40 * near;
  }
  // With two Kings, the side with more Kings is closer to winning.
  if (s.twoKings) danger += 500 * (kingsOf(s, player) - kingsOf(s, other(player)));
  return danger;
}

// The turn (counting each player's move) at which Black may swap, by the
// swap option; under "3 moves" White plays the turns before it, Black's too.
const SWAP_TURN = { off: -1, 1: 1, 3: 3 };
const playsForBlack = (s) => s.swapRule === "3" && s.ply === 1;

const base = chessGame({
  id: "benedict-chess",
  title: "Benedict Chess",
  url: import.meta.url,
  options: {
    setup: {
      label: "Setup",
      choices: [{ value: "standard", label: "Standard" }, { value: "twoKings", label: "Two Kings" }],
      default: "standard",
    },
    swap: {
      label: "Swap rule",
      choices: [{ value: "off", label: "Off" }, { value: "1", label: "1 move" }, { value: "3", label: "3 moves" }],
      default: "off",
    },
  },
  rules: () => RULES,
  setup: (opts) => [
    ["R", "N", "B", opts.setup === "twoKings" ? "K" : "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  repetition: 3,
  init(s, { swap, setup }) {
    s.flipped = [];
    s.twoKings = setup === "twoKings";
    if (s.twoKings) pointRoyals(s);
    s.swapRule = swap in SWAP_TURN ? swap : "off";
    s.ply = 0;   // turns played (each player's move counts one)
  },

  // Chess moves to empty squares only: no captures; and none that flips a
  // King in the 3-move swap opening.
  moves(s, player) {
    const moves = legalMoves(s, player).filter(([, to]) => !s.cells[to]);
    return s.swapRule === "3" && s.ply < 3 ? moves.filter((m) => !flipsKing(s, m)) : moves;
  },

  // No en passant: a double step leaves no target.
  play(s, move) {
    const info = playMove(s, move);
    s.ep = -1;
    return info;
  },

  // The moved piece (the King, after castling; the new piece, after a
  // promotion) turns the enemy pieces it attacks. With two Kings, the enemy
  // must have none left.
  afterMove(s, landing) {
    s.ply++;
    if (!flipFrom(s, landing)) return null;
    if (!s.twoKings) return { winner: s.turn, reason: "flipped" };
    return kingsOf(s, other(s.turn)) ? null : { winner: s.turn, reason: "flippedBoth" };
  },

  markers: (s) => (s.flipped || []).map((id) => ({ id, kind: "square", color: FLIPPED })),

  // In the swap opening, the turn count and whether the swap has been
  // decided matter too.
  alphaBeta: { evaluate: kingDanger, key: (s) => (s.ply <= SWAP_TURN[s.swapRule] ? `${s.ply},${s.swapClosed ? 1 : 0}` : "") },
  reasons: {
    flipped: (loser) => `${loser}'s King changed color.`,
    flippedBoth: (loser) => `${loser} has no King left.`,
    fifty: () => "50 moves each without a Pawn move.",
  },
});

// The swap: reflect the position across the middle rank and exchange its
// colors, then start the new mover's turn.
function swapColours(s) {
  const b = s.board, r = b.chess;
  const mirror = (sq) => (sq < 0 ? -1 : b.at(r.col[sq], r.rows - 1 - r.row[sq]));
  const cells = new Uint8Array(s.cells.length);
  s.cells.forEach((x, sq) => { if (x) cells[mirror(sq)] = x ^ 1; });   // the owner is the low bit
  s.cells = cells;
  // Rights are White's bits, then Black's, in the same order.
  const half = r.castling.length / 2, mask = (1 << half) - 1;
  s.castling = ((s.castling & mask) << half) | ((s.castling >> half) & mask);
  s.royal = findRoyals(b, cells);
  if (s.twoKings) pointRoyals(s);
  s.ep = -1;
  s.flipped = s.flipped.map(mirror);
  if (s.last) s.last = s.last.map(mirror);
  s.turn = other(s.turn);
  base.refresh(s);
}

// Under "3 moves", White plays Black's first move.
const toMove = (s) => (playsForBlack(s) && s.winner === null ? WHITE : base.toMove(s));

const game = withSwap(
  { ...base, swapColours, toMove, currentPlayer: (s) => (playsForBlack(s) ? WHITE : base.currentPlayer(s)) },
  { offer: (s) => s.ply === SWAP_TURN[s.swapRule] && s.turn === BLACK && s.phase === "move" },
);

// Notation without check marks (there is no check), and "#" for the move
// that turns the King.
game.moveText = (s, move) => {
  if (typeof move === "string") {
    if (!move.startsWith(PROMOTE)) return null;
    const letter = s.board.chess.types[s.board.chess.byKey[move.slice(move.indexOf(":") + 1)]].letter;
    return "=" + letter + (wins(s, move) ? "#" : "");
  }
  return notation(s, move, s.moves || []) + (wins(s, move) ? "#" : "");
};

function wins(s, move) {
  const after = game.clone(s);
  game.applyMove(after, move);
  return after.reason === "flipped" || after.reason === "flippedBoth";
}

// "Fifty moves" in the status line counts Pawn moves only; under "3
// moves", White is told to move for Black.
const turnHint = game.turnHint;
game.turnHint = (s, scheme) => {
  const hint = turnHint(s, scheme).replace("without a capture or pawn move", "without a Pawn move");
  if (!playsForBlack(s) || s.winner !== null) return hint;
  const names = (scheme && scheme.players) || game.players;
  return `${names[WHITE].name} to move for ${names[BLACK].name}.`;
};

export default game;
