// Trivalent Mono: Trivalent without coloured edges. Fill a hex-hex board;
// each group scores its size times the number of sides it touches.
// Pure: no DOM.
//
// Black moves first; a turn places one stone on an empty cell. The game ends
// when the board is full. Every group (connected stones of one colour) scores
// its number of stones for each of the six sides it touches (a corner cell
// lies on two). White adds a fractional komi, so there are no draws.

import { hexHexBoard, hexHexFrame } from "../../common/board/hex.js";
import { extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { shuffle } from "../../common/rng.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
};

const SIZES = [4, 5, 6, 7];
// Komi: see the default below.
const KOMIS = Array.from({ length: 61 }, (_, i) => i + 0.5);
const DEFAULT_KOMI = 13.5;

// How far the frame reaches past the outermost cell corners, in cells.
const FRAME_MARGIN = 0.07;   // as in Trivalent
const FRAME_FILL = "#c39a5e";

function buildBoard(side) {
  const board = hexHexBoard(side);
  // Per cell: how many sides it lies on, as a bit mask.
  board.sideMask = Uint8Array.from(board.cells, (c) => c.tags.edges.reduce((m, d) => m | (1 << d), 0));
  board.frame = hexHexFrame(board, FRAME_MARGIN);
  return extendView(board, board.frame.flat());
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
  s.turn = 3 - s.turn;
  if (!s.empty) {
    const t = totals(s);
    s.winner = t[BLACK] > t[WHITE] ? BLACK : WHITE;
  }
  return null;
}

export default {
  id: "trivalent-mono",
  title: "Trivalent Mono",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: SIZES, default: 5 },
    komi: { label: "Komi", choices: KOMIS, default: DEFAULT_KOMI, testDefault: true },
  },
  pieceLabels: "Group points",
  pieceLabelsDefault: "off",

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board, { komi }) {
    return { board, cells: new Uint8Array(board.size), turn: BLACK, empty: board.size, komi, winner: null };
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
  boardDecor(board) {
    // One hexagon through the bands' outer corners, with no seams.
    return [{ polygons: [board.frame.map((band) => band[0])], fill: FRAME_FILL, stroke: "#0e0f13", width: 0.035 }];
  },

  turnHint(s) {
    return s.empty ? `${PLAYERS[s.turn].name}: place a stone on an empty cell.` : "";
  },
  scoreSummary(s, player) {
    const t = totals(s);
    const komi = player === WHITE ? `, including ${s.komi} komi` : "";
    return { main: t[player], sub: PLAYERS[player].name, title: `${PLAYERS[player].name}'s points${komi}` };
  },
  outcomeLines(s) {
    const t = scores(s.board, s.cells);
    return [`Black ${t[BLACK]}, White ${t[WHITE] + s.komi} (${t[WHITE]} + ${s.komi} komi).`];
  },
};

export const internals = { scores };
