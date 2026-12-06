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
// Pawn move and threefold repetition. An optional setup leaves out both
// Queens. The AI is always the alpha-beta search.

import { chessGame } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, pawn, CAN_CAPTURE } from "../../common/chess/movement.js";
import { legalMoves, playMove, notation, ownerOf, typeOf } from "../../common/chess/rules.js";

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
    for (const def of r.castling) if (def.rook === at) s.castling &= ~def.bit;
  }
  s.flipped = flipped;
  return king;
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
  return danger;
}

const game = chessGame({
  id: "benedict-chess",
  title: "Benedict Chess",
  url: import.meta.url,
  options: {
    setup: {
      label: "Setup",
      choices: [{ value: "standard", label: "Standard" }, { value: "noQueens", label: "No Queens" }],
      default: "standard",
    },
  },
  rules: () => RULES,
  setup: (opts) => [
    ["R", "N", "B", opts.setup === "noQueens" ? null : "Q", "K", "B", "N", "R"],
    Array(8).fill("P"),
  ],
  repetition: 3,
  init(s) {
    s.flipped = [];
  },

  // Chess moves to empty squares only: no captures.
  moves(s, player) {
    return legalMoves(s, player).filter(([, to]) => !s.cells[to]);
  },

  // No en passant: a double step leaves no target.
  play(s, move) {
    const info = playMove(s, move);
    s.ep = -1;
    return info;
  },

  // The moved piece (the King, after castling; the new piece, after a
  // promotion) turns the enemy pieces it attacks.
  afterMove(s, landing) {
    return flipFrom(s, landing) ? { winner: s.turn, reason: "flipped" } : null;
  },

  markers: (s) => (s.flipped || []).map((id) => ({ id, kind: "square", color: FLIPPED })),

  alphaBeta: { evaluate: kingDanger },
  reasons: {
    flipped: (loser) => `${loser}'s King changed color.`,
    fifty: () => "50 moves each without a Pawn move.",
  },
});

// Alpha-beta only: no choice of AI in Setup.
delete game.options.ai;

// Notation without check marks (there is no check), and "#" for the move
// that turns the King.
game.moveText = (s, move) => {
  if (typeof move === "string") {
    const letter = s.board.chess.types[s.board.chess.byKey[move.slice(move.indexOf(":") + 1)]].letter;
    return "=" + letter + (wins(s, move) ? "#" : "");
  }
  return notation(s, move, s.moves || []) + (wins(s, move) ? "#" : "");
};

function wins(s, move) {
  const after = game.clone(s);
  game.applyMove(after, move);
  return after.reason === "flipped";
}

// "Fifty moves" in the status line counts Pawn moves only.
const turnHint = game.turnHint;
game.turnHint = (s, scheme) => turnHint(s, scheme).replace("without a capture or pawn move", "without a Pawn move");

export default game;
