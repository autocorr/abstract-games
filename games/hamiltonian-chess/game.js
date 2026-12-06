// Hamiltonian Chess, by David Fisher. Pure: no DOM; the chess comes from
// common/chess.
//
// No Pawns: each player has a King, a Queen and two each of Rooks, Bishops
// and Knights. The board starts empty and the players take turns placing
// their opponent's pieces, White placing a black piece first, until all 16
// are down; then White moves first. Pieces move and capture as in chess,
// but the King is an ordinary piece: there is no check, castling or
// promotion.
//
// A chain is an order of all of a player's pieces in which each piece
// attacks (could capture, were it an enemy) the next, as the Hamiltonian
// path of the original. The original lets a player announce a chain at any
// time; here every position after a move (and after the last placement) is
// checked: if one player has a chain they win, if both do it is a draw. A
// single piece is a chain. The fifty-move rule counts captures only, and
// threefold repetition draws. The AI is always the alpha-beta search.

import { chessGame, PLAYERS } from "../../common/chess/game.js";
import { KING, QUEEN, ROOK, BISHOP, KNIGHT, CAN_CAPTURE } from "../../common/chess/movement.js";
import { WHITE, BLACK, other, legalMoves, playMove, dropMoves, ownerOf, typeOf, handIndex } from "../../common/chess/rules.js";

const RULES = {
  types: [
    { key: "K", name: "King", letter: "K", image: "K", value: 1, moves: KING },
    { key: "Q", name: "Queen", letter: "Q", image: "Q", value: 1, moves: QUEEN },
    { key: "R", name: "Rook", letter: "R", image: "R", value: 1, moves: ROOK },
    { key: "B", name: "Bishop", letter: "B", image: "B", value: 1, moves: BISHOP },
    { key: "N", name: "Knight", letter: "N", image: "N", value: 1, moves: KNIGHT },
  ],
  check: false,
  drops: ["K", "Q", "R", "B", "N"],
};
const ARMY = { K: 1, Q: 1, R: 2, B: 2, N: 2 };

const CHAIN = "#e8a20c";   // the outline on the squares of a winning chain

// The Links aid: each side's longest chain, shown by tinting squares (green
// in it, red left out), fading the pieces it leaves out, or a line through
// it, white for White's and black for Black's (a cased line shows on light
// and dark squares).
const LINKED = "rgba(40, 170, 60, 0.5)", UNLINKED = "rgba(215, 45, 35, 0.45)";
const FADED = 0.4;
const LINES = {
  [WHITE]: { color: "#f7f7f5", casing: "rgba(14, 15, 19, 0.85)" },
  [BLACK]: { color: "#16181d", casing: "rgba(255, 255, 255, 0.85)" },
};
const LAST_MOVE = "rgba(20, 85, 30, 0.8)";   // the last move's outline, with tints on

const placing = (s) => s.hand.some((n) => n > 0);

// `player`'s pieces as squares, and for each the mask of the others it
// attacks (by index into squares).
export function links(s, player) {
  const r = s.board.chess, cells = s.cells;
  const squares = [], index = new Int8Array(cells.length).fill(-1);
  for (let sq = 0; sq < cells.length; sq++) {
    if (cells[sq] && ownerOf(cells[sq]) === player) {
      index[sq] = squares.length;
      squares.push(sq);
    }
  }
  const out = squares.map((sq) => {
    let mask = 0;
    for (const { v, can, max } of r.moves[player][typeOf(cells[sq])]) {
      if (!(can & CAN_CAPTURE)) continue;
      const ray = r.rays[v][sq], reach = Math.min(ray.length, max);
      for (let i = 0; i < reach; i++) {
        const y = cells[ray[i]];
        if (!y) continue;
        if (ownerOf(y) === player) mask |= 1 << index[ray[i]];
        break;
      }
    }
    return mask;
  });
  return { squares, out };
}

const popcount = (x) => { let n = 0; for (; x; x &= x - 1) n++; return n; };

// The most pieces any chain (a path through `out`) covers, and the number
// of links: a DP over subsets, ends[mask] the pieces a path covering
// exactly `mask` can end on.
export function longestChain(out) {
  const n = out.length;
  if (n <= 1) return n;
  const ends = new Uint8Array(1 << n);
  for (let i = 0; i < n; i++) ends[1 << i] = 1 << i;
  let best = 1;
  for (let mask = 1; mask < ends.length; mask++) {
    let e = ends[mask];
    if (!e) continue;
    const size = popcount(mask);
    if (size > best) best = size;
    for (; e; e &= e - 1) {
      const v = 31 - Math.clz32(e & -e);
      for (let next = out[v] & ~mask; next; next &= next - 1) {
        const u = next & -next;
        ends[mask | u] |= u;
      }
    }
  }
  return best;
}

// The longest chain through `out` as indices ({ order, circuit }): among
// chains through every piece, a circuit (its last piece attacks its first)
// if there is one.
export function bestChain(out) {
  const n = out.length, full = (1 << n) - 1;
  if (n === 1) return { order: [0], circuit: true };
  let best = [], circuit = false;
  const order = [];
  const walk = (v, mask) => {
    order.push(v);
    if (order.length > best.length) best = order.slice();
    if (mask === full) {
      if (out[v] & (1 << order[0])) {
        best = order.slice();
        circuit = true;
        return true;
      }
    } else {
      for (let next = out[v] & ~mask; next; next &= next - 1) {
        const u = 31 - Math.clz32(next & -next);
        if (walk(u, mask | (1 << u))) return true;
      }
    }
    order.pop();
    return false;
  };
  for (let start = 0; start < n && !circuit; start++) walk(start, 1 << start);
  return { order: best, circuit };
}

// `player`'s longest chain as squares in order ({ squares, circuit,
// complete }); complete: it takes in every piece of theirs on the board.
export function longestOf(s, player) {
  const { squares, out } = links(s, player);
  const { order, circuit } = bestChain(out);
  return { squares: order.map((i) => squares[i]), circuit, complete: order.length === squares.length };
}

// `player`'s chain through all of their pieces ({ squares, circuit }), or
// null (the subset DP rules most positions out before the search).
export function chainOf(s, player) {
  const { out } = links(s, player);
  if (!out.length || longestChain(out) < out.length) return null;
  const { squares, circuit } = longestOf(s, player);
  return { squares, circuit };
}

// For the AI, from `player`'s view: how many pieces each side's longest
// chain leaves out (pieces still to be placed count as left out), then how
// many links each side has.
function evaluate(s, player) {
  let score = s.turn === player ? 10 : -10;
  for (const p of [WHITE, BLACK]) {
    const { out } = links(s, p);
    let held = 0;
    for (const t of s.board.chess.drops) held += s.hand[handIndex(s.board.chess, p, t)];
    let linked = 0;
    for (const m of out) linked += popcount(m);
    const v = -100 * (out.length + held - longestChain(out)) + 5 * Math.min(linked, 2 * out.length);
    score += p === player ? v : -v;
  }
  return score;
}

const game = chessGame({
  id: "hamiltonian-chess",
  title: "Hamiltonian Chess",
  url: import.meta.url,
  rules: () => RULES,
  setup: () => [],
  repetition: 3,
  init(s) {
    const r = s.board.chess;
    for (const p of [WHITE, BLACK]) {
      for (const [key, n] of Object.entries(ARMY)) s.hand[handIndex(r, p, r.byKey[key])] = n;
    }
    s.chains = null;
  },

  // While placing, the mover puts one of the opponent's pieces on any
  // empty square.
  moves(s, player) {
    return placing(s) ? dropMoves(s, other(player)) : legalMoves(s, player);
  },

  // A placement does not count toward the fifty moves.
  play(s, move) {
    const info = playMove(s, move);
    if (info.drop) s.clock = 0;
    return info;
  },

  // Once all the pieces are down, a chain wins; chains for both draw.
  afterMove(s) {
    if (placing(s)) return null;
    const white = chainOf(s, WHITE), black = chainOf(s, BLACK);
    if (!white && !black) return null;
    s.chains = [null, white, black];
    if (white && black) return { winner: 0, reason: "chains" };
    return { winner: white ? WHITE : BLACK, reason: "chain" };
  },

  markers(s) {
    if (!s.chains) return [];
    const winners = s.winner ? [s.winner] : [WHITE, BLACK];
    return winners.flatMap((p) => s.chains[p].squares.map((id) => ({ id, kind: "square", color: CHAIN })));
  },

  alphaBeta: true,
});

// Alpha-beta only, on chains alone (material means nothing here).
delete game.options.ai;
game.alphaBeta.evaluate = evaluate;

// The Links aid in Setup (off by default): a display setting, as piece
// styles are.
game.pieceStyles = { off: { name: "Off" }, tints: { name: "Tints" }, fade: { name: "Fade" }, lines: { name: "Lines" } };
game.pieceStylesLabel = "Links";
const chains = (s) => [WHITE, BLACK].map((p) => ({ player: p, ...longestOf(s, p) }));

const piecesOf = game.piecesOf;
game.piecesOf = (s, style) => {
  const pieces = piecesOf(s);
  if (style !== "fade") return pieces;
  const linked = new Set(chains(s).flatMap((c) => c.squares));
  return pieces.map((p) => (linked.has(p.id) ? p : { ...p, opacity: FADED }));
};

const markers = game.markers;
game.markers = (s, move, info, style) => {
  const out = markers(s);
  if (style === "tints") {
    // The last move outlined, so its green tint is not taken for a link.
    const linked = new Set(chains(s).flatMap((c) => c.squares));
    const tints = [];
    for (let id = 0; id < s.cells.length; id++) {
      if (s.cells[id]) tints.push({ id, kind: "tint", color: linked.has(id) ? LINKED : UNLINKED });
    }
    return [...tints, ...out.map((m) => (m.kind === "tint" && !m.color ? { id: m.id, kind: "square", color: LAST_MOVE } : m))];
  }
  if (style === "lines") {
    for (const c of chains(s)) {
      if (c.squares.length < 2) continue;
      out.push({ id: c.squares[0], kind: "path", ids: c.squares, closed: c.circuit, width: 0.075, ...LINES[c.player] });
    }
  }
  return out;
};

// No hand panels once every piece is on the board.
const hands = game.hands;
game.hands = (s) => (placing(s) ? hands(s) : []);

// The placing phase in the status line; fifty moves counts captures only.
const turnHint = game.turnHint;
game.turnHint = (s, scheme) => {
  if (s.winner === null && placing(s)) {
    return `${PLAYERS[s.turn].name}: place a ${PLAYERS[other(s.turn)].name.toLowerCase()} piece.`;
  }
  return turnHint(s, scheme).replace("without a capture or pawn move", "without a capture");
};

// Each chain, by its squares: "e2–d1–b3 (a path)".
function chainLine(s, player) {
  const chain = s.chains[player], name = PLAYERS[player].name;
  if (chain.squares.length === 1) return `${name} has one piece left.`;
  const names = chain.squares.map((id) => s.board.cells[id].tags.name);
  if (chain.circuit) names.push(names[0]);
  return `${name}'s ${chain.circuit ? "circuit" : "path"}: ${names.join("–")}.`;
}

const outcomeLines = game.outcomeLines;
game.outcomeLines = (s, result, scheme) => {
  if (s.reason === "chain") return [chainLine(s, s.winner)];
  if (s.reason === "chains") return ["Both players have a chain.", chainLine(s, WHITE), chainLine(s, BLACK)];
  return outcomeLines(s, result, scheme).map((line) => line.replace("without a capture or pawn move", "without a capture"));
};

// Pieces left, in place of material.
game.scoreSummary = (s, player) => {
  const name = PLAYERS[player].name;
  let n = 0;
  for (const x of s.cells) if (x && ownerOf(x) === player) n++;
  return { sub: name, title: `${name}: ${n} ${n === 1 ? "piece" : "pieces"} on the board` };
};

export default game;
