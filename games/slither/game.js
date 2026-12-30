// Slither (Corey Clark, 2010): a connection game on the points of a square
// board, with orthogonal connection only. Pure: no DOM.
//
// Black connects the N and S edges, White the W and E edges (corner points
// lie on both). On your turn you may move one of your stones a king's step to
// an empty point, and then you must place a stone. After the turn no two of
// your stones may be diagonal neighbors without a stone of yours next to both
// (see rules.js).
//
// The two parts of a turn are plies: an optional [from, to], after which the
// same player is to move, then [point]. A stone move is legal only if some
// placement can complete the turn. The connection is judged once the turn is
// complete. With no legal turn at all, a player must pass.
//
// Advanced (off by default) is Corey Clark's 2018 revision: a stone may move
// only if its contiguous group of stones, counting both colors, has both
// colors in it. Little Golem, MindSports and Abstract Play
// (abstract-play/gameslib, src/games/slither.ts) all play it so.
// igGameCenter's page asks only for a stone of either color next to it.
//
// Swap (pie rule, common/swap.js): on White's first turn White may instead
// swap: Black's stone is reflected across the a1 diagonal (N-S edges become
// W-E) and turns white, and Black moves next.

import { squareBoard, starPoints } from "../../common/board/square.js";
import { goalMasks, connectsSides } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { BLACK, WHITE, attachTables, brokenAt, placements, stoneMoves } from "./rules.js";
import { aiMove } from "./ai.js";

const PLAYERS = {
  [BLACK]: { ...BLACK_PLAYER, sides: ["N", "S"] },
  [WHITE]: { ...WHITE_PLAYER, sides: ["W", "E"] },
};

const SIZES = [9, 10, 11, 12, 13, 14, 15, 17, 19];

function buildBoard(n) {
  const board = attachTables(squareBoard({ cols: n, style: "points", stars: starPoints(n) }));
  board.goal = goalMasks(board, PLAYERS);
  return board;
}

const game = {
  id: "slither",
  title: "Slither",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 15, testDefault: true },
    advanced: {
      label: "Advanced",
      choices: [{ value: 0, label: "Off" }, { value: 1, label: "On" }],
      default: 0,
    },
  },
  placementAid: true,   // Setup offers Confirm moves (off by default)
  moveLabels: { pass: "Pass" },

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board, { advanced }) {
    // moved: [from, to] once the player to move has moved a stone this turn.
    // last: the last turn's { moved, placed }, or null.
    return { board, advanced: !!advanced, cells: new Uint8Array(board.size), turn: BLACK, moved: null, last: null, passes: 0, winner: null };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const { board, cells, turn, moved } = s;
    const mend = moved ? brokenAt(board, cells, turn, moved) : [];
    const out = placements(board, cells, turn, mend).map((id) => [id]);
    if (moved) return out;
    out.push(...stoneMoves(board, cells, turn, s.advanced));
    return out.length ? out : ["pass"];
  },
  applyMove(s, move) {
    const { board, cells, turn } = s;
    if (move === "pass") {
      // Two passes in a row would be a draw, but no position is known where
      // neither player can move (test/slither.test.js tries small boards).
      if (++s.passes === 2) s.winner = 0;
      s.last = null;
      s.turn = 3 - turn;
      return null;
    }
    if (move.length === 2) {
      cells[move[0]] = 0;
      cells[move[1]] = turn;
      s.moved = move;
      return null;
    }
    const [id] = move;
    cells[id] = turn;
    s.passes = 0;
    if ([id, ...(s.moved ? [s.moved[1]] : [])].some((c) => connectsSides(board, cells, c, board.goal[turn]))) s.winner = turn;
    s.last = { moved: s.moved, placed: id };
    s.moved = null;
    s.turn = 3 - turn;
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  swapColours(s) {
    const { mirror } = s.board;
    const cells = new Uint8Array(s.cells.length);
    for (let id = 0; id < cells.length; id++) if (s.cells[id]) cells[mirror[id]] = 3 - s.cells[id];
    s.cells = cells;
    if (s.last) s.last = { moved: null, placed: mirror[s.last.placed] };
    s.turn = 3 - s.turn;
  },
  aiMove,

  // A line from where the stone moved, and a ring on the stone placed.
  markers(s) {
    const { moved, placed = null } = s.moved ? { moved: s.moved } : s.last || {};
    const out = [];
    if (moved) out.push({ id: moved[0], kind: "path", ids: moved, color: "#c0392b", width: 0.08 }, { id: moved[1], kind: "dot" });
    if (placed !== null) out.push({ id: placed, kind: "ring" });
    return out;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    return s.moved ? `${name} to place a stone.` : `${name} to move a stone or place one.`;
  },
  scoreSummary(s, player) {
    const sides = player === BLACK ? "top and bottom" : "left and right";
    return { sub: PLAYERS[player].name, title: `${PLAYERS[player].name} connects the ${sides} edges` };
  },
  // Goal bars just outside the outer lines: Black top and bottom, White
  // left and right.
  boardDecor(board) {
    const n = board.cols - 1, o = -0.32, f = n + 0.32;
    return [
      { segments: [[[0, o], [n, o]], [[0, f], [n, f]]], stroke: PLAYERS[BLACK].fill, halo: "#000000", width: 0.14 },
      { segments: [[[o, 0], [o, n]], [[f, 0], [f, n]]], stroke: PLAYERS[WHITE].fill, halo: "#0e0f13", width: 0.14 },
    ];
  },
};

export default withSwap(game);
