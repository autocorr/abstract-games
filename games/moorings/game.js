// Moorings: Trivalent without coloured edges. Fill a hex-hex board; each
// group scores its size times the number of sides it touches.
// Pure: no DOM.
//
// Black moves first; a turn places one stone on an empty cell. The game ends
// when the board is full. Every group (connected stones of one colour) scores
// its number of stones for each of the six sides it touches (a corner cell
// lies on two).
//
// Openings (the "opening" option):
//   komi: White adds a fractional komi, so there are no draws.
//   swap: no komi. Black's first turn places two stones; then White may swap
//         (pie rule, common/swap.js): both stones become White's, and Black
//         moves next. Equal scores are a draw.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { shuffle } from "../../common/rng.js";
import { withSwap, swapStones } from "../../common/swap.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
};

const SIZES = [4, 5, 6, 7];
// Komi: self-play trials on side 5 (UCT as in common/ai/mcts.js, 100,000
// iterations a move, 182 games played at komi 8.5) gave Black 66% at 8.5 and
// put the 50% point of the score margins near 17, though margins from play
// at one komi only roughly predict another. The default of 13.5 is three
// times Trivalent's 4.5 and still provisional.
const KOMIS = Array.from({ length: 61 }, (_, i) => i + 0.5);
const DEFAULT_KOMI = 13.5;
const OPENINGS = [{ value: "komi", label: "Komi" }, { value: "swap", label: "Two-stone swap" }];

function buildBoard(side) {
  const board = hexHexBoard(side);
  // Per cell: the sides it lies on, as a bit mask.
  board.sideMask = Uint8Array.from(board.cells, (c) => c.tags.edges.reduce((m, d) => m | (1 << d), 0));
  return board;
}

const popcount = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };

// ---- scoring ---------------------------------------------------------------

// Each player's points: [_, black, white], without komi. Also fills
// `groupPoints` (if given) with each stone's group total, for display.
export function scores(board, cells, groupPoints = null) {
  const out = [0, 0, 0];
  const seen = new Uint8Array(cells.length);
  const group = [];
  for (let start = 0; start < cells.length; start++) {
    const p = cells[start];
    if (!p || seen[start]) continue;
    seen[start] = 1;
    group.length = 0;
    group.push(start);
    let sides = 0;
    for (let i = 0; i < group.length; i++) {
      const id = group[i];
      sides |= board.sideMask[id];
      for (const n of board.neighbours[id]) if (cells[n] === p && !seen[n]) { seen[n] = 1; group.push(n); }
    }
    const points = group.length * popcount(sides);
    out[p] += points;
    if (groupPoints) for (const id of group) groupPoints[id] = points;
  }
  return out;
}

const totals = (s) => {
  const t = scores(s.board, s.cells);
  return { [BLACK]: t[BLACK], [WHITE]: t[WHITE] + s.komi };
};

function apply(s, move) {
  s.cells[move[0]] = s.turn;
  s.empty--;
  // With the swap opening, Black's first turn places two stones.
  if (!(s.pie && s.board.size - s.empty === 1)) s.turn = 3 - s.turn;
  if (!s.empty) {
    const t = totals(s);
    s.winner = t[BLACK] > t[WHITE] ? BLACK : t[WHITE] > t[BLACK] ? WHITE : 0;
  }
  return null;
}

const base = {
  id: "moorings",
  title: "Moorings",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: SIZES, default: 5 },
    opening: { label: "Opening", choices: OPENINGS, default: "komi" },
    komi: { label: "Komi", choices: KOMIS, default: DEFAULT_KOMI, testDefault: true, inactive: (o) => o.opening !== "komi" },
  },
  pieceLabels: "Group points",
  pieceLabelsDefault: "off",

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board, { opening, komi }) {
    const pie = opening === "swap";
    return { board, cells: new Uint8Array(board.size), turn: BLACK, empty: board.size, pie, komi: pie ? 0 : komi, winner: null };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (!s.empty) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push([id]);
    return out;
  },
  applyMove: apply,
  outcome(s) {
    return s.empty ? null : { winner: s.winner };
  },
  // The swap: Black's two stones become White's, and Black moves next.
  swapColours: swapStones,

  // Fill the rest of the board at random, alternating from the player to move.
  playout(s, rng) {
    const empties = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) empties.push(id);
    shuffle(empties, rng);
    for (const id of empties) apply(s, [id]);
    return s.winner;
  },

  piecesOf(s) {
    const points = new Int16Array(s.cells.length);
    scores(s.board, s.cells, points);
    const out = [];
    for (let id = 0; id < s.cells.length; id++) {
      if (s.cells[id]) out.push({ id, player: s.cells[id], label: String(points[id]) });
    }
    return out;
  },

  turnHint(s) {
    if (!s.empty) return "";
    const second = s.pie && s.board.size - s.empty === 1 ? " second" : "";
    return `${PLAYERS[s.turn].name}: place a${second} stone on an empty cell.`;
  },
  scoreSummary(s, player) {
    const t = totals(s);
    const komi = player === WHITE && s.komi ? `, including ${s.komi} komi` : "";
    return { main: t[player], sub: PLAYERS[player].name, title: `${PLAYERS[player].name}'s points${komi}` };
  },
  outcomeLines(s) {
    const t = scores(s.board, s.cells);
    if (!s.komi) return [`Black ${t[BLACK]}, White ${t[WHITE]}.`];
    return [`Black ${t[BLACK]}, White ${t[WHITE] + s.komi} (${t[WHITE]} + ${s.komi} komi).`];
  },
};

// The swap is offered only with the swap opening, at White's first turn.
export default withSwap(base, { offer: (s) => s.pie && s.turn === WHITE && s.board.size - s.empty === 2 });

export const internals = { scores };
