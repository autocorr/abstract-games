// Moorings: Harbor Lights without coloured edges. Fill a hex-hex board; each
// group scores its size times the number of sides it touches.
// Pure: no DOM.
//
// Every group (connected stones of one colour) scores its number of stones
// for each of the six sides it touches (a corner cell lies on two). The
// turns, the end, the komi and the two-stone swap opening are those of
// common/fill-scoring.js.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { fillScoringGame } from "../../common/fill-scoring.js";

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
// times the 4.5 of Harbor Lights and still provisional.
const KOMIS = Array.from({ length: 61 }, (_, i) => i + 0.5);
const DEFAULT_KOMI = 13.5;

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

export default fillScoringGame({
  id: "moorings",
  title: "Moorings",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: SIZES, default: 5 },
  },
  komis: KOMIS,
  defaultKomi: DEFAULT_KOMI,
  defaultOpening: "swap",
  scores,
  pieceLabels: "Group points",
  pieceLabelsDefault: "off",
  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
});

export const internals = { scores };
