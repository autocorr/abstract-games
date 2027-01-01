// Margo: Cameron Browne's stacking Go (2006). Pure: no DOM.
//
// The rules are in rules.js. As in Akron, the board's cells are its columns:
// the n x n holes (ids r * n + c) and then the gaps between four holes, where
// balls are stacked; a move [column] puts a ball on top of a column. The
// rules follow the designer's page and his book Margo Basics (2012), which
// settles what the page leaves open: no earlier position may come back with
// the same player to move, and how captures go on (rules.js).
//
// White moves first. Swap (common/swap.js): Black may take over White's
// opening.

import { extendView } from "../../common/board/graph.js";
import { geometry, ballBoard, spaceOf, supported, levelNote } from "../../common/board/ball-stack.js";
import { ballPieces, holeDecor, edgeLabels } from "../../common/pieces/balls.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { place, positionKey, isLegal, count } from "./rules.js";
import { playout, openingMove } from "./ai.js";
import { mcts } from "../../common/ai/mcts.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const FRAME = 0.45;   // the width of the wooden frame with the labels, in cells

function buildBoard({ size: n }) {
  const board = ballBoard(geometry(n)), m = 0.5 + FRAME, far = n - 1 + m;
  return extendView(board, [[-m, m], [far, -far]]);
}

const plural = (n) => `${n} ball${n === 1 ? "" : "s"}`;

const game = withSwap({
  id: "margo",
  title: "Margo",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: [6, 7, 8, 9].map((n) => ({ value: n, label: `${n}×${n}` })), default: 7 },
  },

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    return {
      board,
      balls: new Uint8Array(board.geometry.size + 1),   // by point (ball-stack.js): 0 or the player
      turn: WHITE,
      winner: null,                                     // 0: a draw
      history: [],                                      // the keys of all positions so far
    };
  },
  clone(s) {
    return { ...s, balls: s.balls.slice(), history: s.history.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const g = s.board.geometry, out = [];
    for (let c = 0; c < g.columns; c++) if (isLegal(g, s.balls, c, s.turn, s.history)) out.push([c]);
    return out;
  },
  // Returns { to, removed }: points.
  applyMove(s, [column]) {
    const g = s.board.geometry, to = spaceOf(g, s.balls, column), mine = s.turn;
    const waves = place(g, s.balls, to, mine);
    s.turn = 3 - mine;
    s.history.push(positionKey(g, s.balls, s.turn));
    let any = false;
    for (let c = 0; c < g.columns && !any; c++) any = isLegal(g, s.balls, c, s.turn, s.history);
    if (!any) {
      const n = count(g, s.balls);
      s.winner = n[1] > n[2] ? 1 : n[2] > n[1] ? 2 : 0;
    }
    return { to, removed: waves.flat() };
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  swapColours(s) {
    for (let p = 0; p < s.balls.length; p++) if (s.balls[p]) s.balls[p] = 3 - s.balls[p];
    s.turn = 3 - s.turn;
    s.history = [positionKey(s.board.geometry, s.balls, s.turn)];
  },
  playout,
  // RAVE: who first put a ball on each column in a playout.
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.placed || new Uint8Array(s.board.size),
  },
  aiMove(s, { timeMs, iterations, rng = Math.random }) {
    if (s.winner !== null) return null;
    return openingMove(s, rng) ?? mcts(searchGame, { ...s, swapClosed: true }, { timeMs, iterations, rng });
  },

  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const g = s.board.geometry, [c] = move, n = info ? info.removed.length : 0;
    return `${s.board.cells[c].tags.name}${levelNote(g.level[spaceOf(g, s.balls, c)])}${n ? ` ×${n}` : ""}`;
  },
  turnHint: () => "Place a ball in an empty hole or on top of four balls.",
  scoreSummary(s, player) {
    const n = count(s.board.geometry, s.balls)[player];
    return { main: n, sub: "on the board", title: `${PLAYERS[player].name} has ${plural(n)} on the board` };
  },
  outcomeLines(s) {
    const n = count(s.board.geometry, s.balls);
    return [`${PLAYERS[s.turn].name} has no legal move.`, `White has ${plural(n[WHITE])} on the board, Black ${n[BLACK]}.`];
  },

  boardDecor(board) {
    const a = -0.5, b = board.n - 0.5, o = a - FRAME, e = b + FRAME;
    const box = (x, y, u, v) => [[x, -y], [u, -y], [u, -v], [x, -v]];
    return [
      { polygons: [box(o, o, e, a), box(o, b, e, e), box(o, a, a, b), box(b, a, e, b)], fill: "#dca95c" },
      ...holeDecor(board),
      ...edgeLabels(board, 0.5 + FRAME / 2, "#4f3714"),
    ];
  },
  piecesOf: (s) => ballPieces(s.board.geometry, s.balls, { black: BLACK }),
  // A ring on the last ball, and dots where balls were taken away.
  markers(s, move, info) {
    const { column } = s.board.geometry;
    if (!info) {   // a swap: the one ball on the board
      const p = s.balls.findIndex((v) => v);
      return p < 0 ? [] : [{ id: column[p], kind: "ring" }];
    }
    return [{ id: column[info.to], kind: "ring" }, ...[...new Set(info.removed.map((p) => column[p]))].map((id) => ({ id, kind: "dot" }))];
  },
  // The cell meant by a click at (x, y): of the places where a ball would
  // rest, the nearest, as the balls around a gap cover most of its cell.
  clickCell(s, x, y) {
    const g = s.board.geometry, { cells } = s.board;
    let best = -1, near = 0.5;
    for (let c = 0; c < cells.length; c++) {
      const d = Math.hypot(cells[c].x - x, cells[c].y - y);
      if (d < near && supported(g, s.balls, spaceOf(g, s.balls, c))) { best = c; near = d; }
    }
    return best;
  },
});

// The search itself: aiMove has decided about a swap.
const searchGame = { ...game, aiMove: undefined };

export default game;
