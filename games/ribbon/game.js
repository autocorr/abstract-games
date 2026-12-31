// Ribbon (prototype, working title): trap the shared pawn among more of your
// stones than your opponent's. Pure: no DOM. See index.html for the rules.
//
// The board is a Cairo pentagonal patch whose cells form horizontal and
// vertical ribbons (board.js). The neutral pawn stands on an empty cell.
//
// A turn: move the pawn like a rook along either ribbon through its cell,
// over any number of empty cells, and leave a stone of your color on the
// cell it came from. A move is [cell], where the pawn goes.
//
// End: the pawn cannot move, that is, the up to four cells beside it along
// its ribbons are filled. Whoever has more stones among all its neighbors
// (up to five: the one across the short edge counts too) wins. That fifth
// neighbor may be empty, so the count can tie; then the player who made the
// last move wins, as the other cannot move.
//
// Opening: Black places the pawn on any cell. Then, by the Swap option:
//   "after"   Black also makes the first move, and White may swap
//             (common/swap.js): Black's stone becomes White's, and Black
//             moves next.
//   "before"  White chooses who makes the first move: White, by moving, or
//             Black ("yield").

import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { ribbonBoard } from "./board.js";
import { solve } from "./solve.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const YIELD = "yield";
const PAWN_RED = "#c8322b";
const SCORING = "rgba(200, 50, 43, 0.4)";

// The pawn: a red pentagon in the shape of the cell it stands on, two
// thirds its size. One image per cell of each board, made when first drawn.
const pawnImages = new WeakMap();
function pawnImage(board, id) {
  let images = pawnImages.get(board);
  if (!images) pawnImages.set(board, images = []);
  if (!images[id]) {
    const { x, y, poly } = board.cells[id], k = 66 / board.unit;
    const points = poly.map(([px, py]) => `${((px - x) * k).toFixed(2)},${((py - y) * k).toFixed(2)}`).join(" ");
    const shape = (attrs) => `<polygon points="${points}" stroke-width="3" stroke-linejoin="round" ${attrs}/>`;
    images[id] = svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="-50 -50 100 100">`
      + shape(`transform="translate(2 4)" fill="#000" stroke="#000" opacity="0.25"`)
      + shape(`fill="${PAWN_RED}" stroke="#0e0f13"`) + "</svg>");
  }
  return images[id];
}

const other = (p) => 3 - p;
const name = (p) => PLAYERS[p].name;

// The empty cells the pawn can reach from `at`, written to `out`; returns
// how many.
function destinations(board, cells, at, out) {
  let k = 0;
  for (const ray of board.rays[at]) {
    for (const id of ray) {
      if (cells[id]) break;
      out[k++] = id;
    }
  }
  return k;
}

function trapped(board, cells, at) {
  for (const to of board.links[at]) if (to >= 0 && !cells[to]) return false;
  return true;
}

// Stones of each color around the pawn: [empty, black, white].
function counts(board, cells, at) {
  const t = [0, 0, 0];
  for (const n of board.neighbours[at]) t[cells[n]]++;
  return t;
}

// Who wins with the pawn trapped at `at` by `last`'s move.
function decide(board, cells, at, last) {
  const t = counts(board, cells, at);
  return t[BLACK] === t[WHITE] ? last : t[BLACK] > t[WHITE] ? BLACK : WHITE;
}

// Random play to the end, with one step of sense: take a move that traps
// the pawn and wins, and avoid one that traps it and loses while there is
// another.
function playout(s, rng) {
  if (s.winner) return s.winner;
  const { board, cells } = s;
  let at = s.pawn, turn = s.turn;
  if (at < 0) at = Math.floor(rng() * board.size);
  const dest = new Int32Array(board.size);
  for (;;) {
    const k = destinations(board, cells, at, dest);
    cells[at] = turn;
    let safe = 0;
    for (let i = 0; i < k; i++) {
      const id = dest[i];
      if (!trapped(board, cells, id)) {
        dest[safe++] = id;   // safe <= i, so nothing unread is lost
      } else if (decide(board, cells, id, turn) === turn) {
        s.pawn = id;
        return s.winner = turn;
      }
    }
    if (!safe) {   // every move traps the pawn and loses
      s.pawn = dest[0];
      return s.winner = other(turn);
    }
    at = dest[Math.floor(rng() * safe)];
    turn = other(turn);
  }
}

const reachable = (s) => {
  const dest = [];
  destinations(s.board, s.cells, s.pawn, dest);
  return dest;
};

// White's choice of who moves first (Swap: before the first move).
const choosing = (s) => s.swapRule === "before" && s.pawn >= 0 && !s.stones && !s.yielded;

const LIGHT_ORANGE = "#f6cd98", DARK_ORANGE = "#d99b5c", LIGHT_BLUE = "#b9d6ec", DARK_BLUE = "#7fa9cc";
const ribbonFill = (lightOrange, darkOrange, lightBlue, darkBlue) => ({ tags: { row, col } }) =>
  (col % 2 ? (row % 2 ? darkBlue : lightBlue) : (row % 2 ? darkOrange : lightOrange));

const base = {
  id: "ribbon",
  title: "Ribbon",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: [48, 160], default: 48 },
    swap: {
      label: "Swap",
      choices: [{ value: "after", label: "After first move" }, { value: "before", label: "Before first move" }],
      default: "after",
    },
  },
  // Rows alternate light and dark, columns orange and blue; or plain sand.
  colorSchemes: {
    ribbons: {
      name: "Colored",
      cellFill: ribbonFill(LIGHT_ORANGE, DARK_ORANGE, LIGHT_BLUE, DARK_BLUE),
      dark: { cellFill: ribbonFill("#c99a68", "#94643a", "#7f9fba", "#4c6d8a") },
    },
    plain: { name: "Uncolored", cellFill: () => "#ffd890", dark: { cellFill: () => "#976b57" } },
  },
  schemesInText: false,
  moveLabels: { [YIELD]: "Black moves first" },

  createBoard: cachedBoards((o) => `${o.size}`, ({ size }) => ribbonBoard(size)),
  initialState(board, opts) {
    return {
      board,
      swapRule: opts.swap,
      cells: new Uint8Array(board.size),
      pawn: -1,
      stones: 0,
      turn: BLACK,
      yielded: false,
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove: (s) => s.turn,

  legalMoves(s) {
    if (s.winner) return [];
    if (s.pawn < 0) return s.board.moves.slice();
    const moves = reachable(s).map((id) => s.board.moves[id]);
    if (choosing(s)) moves.push(YIELD);
    return moves;
  },
  applyMove(s, move) {
    if (move === YIELD) {
      s.yielded = true;
      s.turn = BLACK;
      return { from: -1 };
    }
    const from = s.pawn, player = s.turn;
    s.pawn = move[0];
    if (from < 0) {
      if (s.swapRule === "before") s.turn = WHITE;
      return { from };
    }
    s.cells[from] = player;
    s.stones++;
    s.turn = other(player);
    if (trapped(s.board, s.cells, s.pawn)) s.winner = decide(s.board, s.cells, s.pawn, player);
    return { from };
  },
  swapColours: swapStones,
  outcome: (s) => (s.winner ? { winner: s.winner } : null),

  playout,

  // Play out the endings that can be solved; null leaves the move to MCTS.
  aiMove(s, { timeMs, iterations }) {
    if (s.pawn < 0 || !s.stones) return null;
    const result = solve(s, { timeMs: timeMs * 0.3, maxNodes: iterations * 20 });
    if (!result) return null;
    if (result.wins) return s.board.moves[result.move];
    // Lost: swap if that is still possible, else let MCTS find the move
    // that is hardest to answer.
    return game.swapOffered(s) ? "swap" : null;
  },

  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out.push({ id, player: s.cells[id] });
    if (s.pawn >= 0) out.push({ id: s.pawn, player: null, fill: PAWN_RED, image: pawnImage(s.board, s.pawn) });
    return out;
  },
  // The stone just left; at the end, the cells that count.
  markers(s, move, info) {
    const out = [];
    if (info && info.from >= 0) out.push({ id: info.from, kind: "ring" });
    if (s.winner) for (const id of s.board.neighbours[s.pawn]) out.push({ id, kind: "tint", color: SCORING });
    return out;
  },

  moveText(before, move) {
    if (typeof move === "string") return null;
    const to = before.board.cells[move[0]].tags.name;
    return before.pawn < 0 ? `Pawn ${to}` : `${before.board.cells[before.pawn].tags.name}–${to}`;
  },
  scoreSummary(s, player) {
    if (!s.winner) return { sub: name(player) };
    const t = counts(s.board, s.cells, s.pawn);
    return { main: t[player], sub: name(player), title: `${name(player)}'s stones around the pawn` };
  },
  outcomeLines(s) {
    const t = counts(s.board, s.cells, s.pawn);
    const lines = [`${name(BLACK)} ${t[BLACK]}, ${name(WHITE)} ${t[WHITE]} around the pawn.`];
    if (t[BLACK] === t[WHITE]) lines.push(`${name(other(s.winner))} cannot move and loses the tie.`);
    return lines;
  },
  turnHint(s) {
    if (s.winner) return "";
    if (s.pawn < 0) return `${name(s.turn)}: place the pawn on any cell.`;
    if (choosing(s)) return `${name(s.turn)}: move the pawn, or let ${name(BLACK)} move first.`;
    return `${name(s.turn)}: move the pawn along a ribbon, leaving a stone behind.`;
  },
};

const game = withSwap(base, { offer: (s) => s.swapRule === "after" && s.stones === 1 });
export default game;

export const internals = { trapped, counts, decide };
