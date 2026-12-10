// Hex: Piet Hein's connection game on a rhombus of hexagons. Pure: no DOM.
//
// Drawn as Depletion is: a diamond with its long diagonal horizontal, turned
// into an upright parallelogram on portrait screens (see `rotatable`), with
// each player's edges marked by a frame in their colour. The cells take the
// renderer's plain board colour.
//
// Black moves first and connects the N and S edges, White the W and E edges.
// Swap (pie rule, common/swap.js): at White's first turn, White may take over
// Black's opening; the stone is reflected across the board's diagonal, which
// exchanges the two players' edges, and becomes White's.
//
// The AI's playouts fill the board at random, saving bridges (playout.js),
// and the search keeps AMAF statistics (see `amaf` in common/ai/mcts.js):
// every cell a player ends up owning counts as a move of theirs. Before
// searching, the AI takes a cell that wins at once, or blocks the
// opponent's only one (as MoHex's pre-search does).

import { rhombusBoard, rhombusFrame } from "../../common/board/hex.js";
import { goalMasks, connectsSides, extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { ringOf, northOf, playout } from "./playout.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const PLAYERS = {
  1: { ...BLACK_PLAYER, sides: ["N", "S"] },
  2: { ...WHITE_PLAYER, sides: ["W", "E"] },
};

// How far the frame reaches past the outermost cell corners, in cells.
const FRAME_MARGIN = 0.07;

// Coordinates, as Lichess marks a chessboard: column letters in the cells of
// row 1 and row numbers in those of column a, small and set towards the
// board's edge, in a darker shade of the cells (under the stones).
const COORD_SIZE = 0.32;      // in cells
const COORD_OFFSET = 0.27;    // from the cell's centre towards the edge, in cells
const COORD_FILL = "rgba(58, 63, 74, 0.5)";

const SIZES = Array.from({ length: 13 }, (_, i) => 7 + i);   // 7-19

function buildBoard({ size }) {
  const board = rhombusBoard(size, { rotate: -30 });
  board.goal = goalMasks(board, PLAYERS);
  board.frame = rhombusFrame(board, FRAME_MARGIN);
  board.ring = ringOf(board);
  board.north = northOf(board);
  // One shared (frozen) move per cell, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  board.coords = coordLabels(board);
  return extendView(board, Object.values(board.frame).flat());
}

// Label positions for the coordinates (see COORD_SIZE): each label moves
// from its cell's centre straight out across the board's edge.
function coordLabels(board) {
  const n = board.n, u = board.unit;
  const cell = (q, r) => board.cells[board.at(q, r)];
  // The unit normal to the edge through `a` and `b` that points away from `inner`.
  const outward = (a, b, inner) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    if (nx * (inner.x - a.x) + ny * (inner.y - a.y) > 0) [nx, ny] = [-nx, -ny];
    return [nx, ny];
  };
  const top = outward(cell(0, 0), cell(1, 0), cell(0, 1));    // row 1: letters
  const left = outward(cell(0, 0), cell(0, 1), cell(1, 0));   // column a: numbers
  const label = (c, [nx, ny], text) => ({ x: c.x + nx * COORD_OFFSET * u, y: c.y + ny * COORD_OFFSET * u, text });
  const texts = [];
  for (let i = 0; i < n; i++) {
    const a = cell(i, 0), b = cell(0, i);
    texts.push(label(a, top, a.tags.name.slice(0, 1)), label(b, left, b.tags.name.slice(1)));
  }
  return texts;
}

// The cell mirrored across the diagonal q = r, which swaps N/S with W/E.
const mirror = (board, id) => board.at(board.cells[id].coord.r, board.cells[id].coord.q);

// Empty cells where a stone of `player`'s would connect their edges.
function winningCells(s, player) {
  const { board, cells } = s;
  const out = [];
  for (let id = 0; id < cells.length; id++) {
    if (cells[id]) continue;
    cells[id] = player;
    if (connectsSides(board, cells, id, board.goal[player])) out.push(id);
    cells[id] = 0;
  }
  return out;
}

export default withSwap({
  id: "hex",
  title: "Hex",
  url: import.meta.url,
  players: PLAYERS,
  // On portrait screens the shell may turn the diamond by -60 degrees: the
  // rhombus then stands as a parallelogram with Black's N and S edges
  // vertical.
  rotatable: -60,
  options: {
    size: { label: "Board size", choices: SIZES, default: 14, testDefault: true },
  },
  placementAid: true,

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    // last: the most recent stone's cell (-1 before any), for playout replies.
    return { board, cells: new Uint8Array(board.size), turn: 1, last: -1, winner: null };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    return out;
  },
  applyMove(s, [id]) {
    s.cells[id] = s.turn;
    s.last = id;
    if (connectsSides(s.board, s.cells, id, s.board.goal[s.turn])) s.winner = s.turn;
    s.turn = 3 - s.turn;
    return null;
  },
  outcome(s) {
    return s.winner ? { winner: s.winner } : null;
  },
  swapColours(s) {
    const cells = new Uint8Array(s.cells.length);
    for (let id = 0; id < cells.length; id++) if (s.cells[id]) cells[mirror(s.board, id)] = 3 - s.cells[id];
    s.cells = cells;
    if (s.last >= 0) s.last = mirror(s.board, s.last);
    s.turn = 3 - s.turn;
  },
  playout,
  aiMove(s) {
    if (s.winner) return null;
    const wins = winningCells(s, s.turn);
    if (wins.length) return [wins[0]];
    const blocks = winningCells(s, 3 - s.turn);
    return blocks.length === 1 ? [blocks[0]] : null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  scoreSummary(s, player) {
    const edges = player === 1 ? "black" : "white";
    return { sub: PLAYERS[player].name, title: `${PLAYERS[player].name} connects the two edges marked in ${edges}` };
  },
  boardDecor(board) {
    const { N, S, W, E } = board.frame;
    return [
      { polygons: [N, S], fill: PLAYERS[1].fill, stroke: "#0e0f13", width: 0.035 },
      { polygons: [W, E], fill: PLAYERS[2].fill, stroke: "#0e0f13", width: 0.035 },
      { texts: board.coords, size: COORD_SIZE, fill: COORD_FILL },
    ];
  },
});
