// Akron: Cameron Browne's connection game with stacked balls (2002). Pure: no
// DOM.
//
// The rules are in rules.js. The board's cells are its columns: the n x n holes
// (ids r * n + c) and then the gaps between four holes, where balls are
// stacked. A hole and the levels straight above it share a cell, since
// only the top ball of a column can move and only its top can take one. The
// cells tile the board, but a click picks what is seen at that point
// (`clickCell`): balls are wider than their cells.
//
// As in the article's figures, Black joins the W and E edges and White the N
// and S edges. Black moves first. Swap (common/swap.js): White may take over
// Black's opening, which is reflected across the diagonal that exchanges the
// two players' edges.

import { makeBoard, extendView, gridName } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { geometry, topOf, spaceOf, supported, dropsFrom, lift, connected, winningChain, eachMove } from "./rules.js";
import { boardDecor, piecesAt } from "./board.js";
import { chooseMove } from "./ai.js";

const PLAYERS = { 1: BLACK_PLAYER, 2: WHITE_PLAYER };

// A gap's cell is a diamond this far from centre to corner; the holes' cells
// lose their corners to them.
const GAP = 0.36;

function buildBoard({ size: n }) {
  const g = geometry(n);
  const specs = [];
  // Rank 1 is at the bottom, so y runs the other way.
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = c, y = -r, poly = [];
    // The corners in turn, each cut off where there is a gap's diamond.
    for (const [dx, dy, flip] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 0], [1, -1, 1]]) {
      const cx = x + dx / 2, cy = y + dy / 2;
      const gap = c + dx >= 0 && c + dx < n && r - dy >= 0 && r - dy < n;
      if (!gap) { poly.push([cx, cy]); continue; }
      const cut = [[cx, cy - dy * GAP], [cx - dx * GAP, cy]];
      poly.push(...(flip ? cut.reverse() : cut));
    }
    specs.push({ x, y, poly, coord: { col: c, row: r }, tags: { name: gridName(c, r) } });
  }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const x = c + 0.5, y = -r - 0.5;
    specs.push({
      x, y, poly: [[x + GAP, y], [x, y + GAP], [x - GAP, y], [x, y - GAP]],
      coord: { col: c + 0.5, row: r + 0.5 },
      tags: { name: gridName(c, r).replace(/\d+/, "") + gridName(c + 1, r).replace(/\d+/, "") + (r + 1) + (r + 2), gap: true },
    });
  }
  const neighbours = specs.map((_, id) => {
    const p = g.first[id], out = [];
    for (let k = 0; k < 4; k++) { const q = g.side[4 * p + k]; if (q !== g.NONE) out.push(g.column[q]); }
    return out.sort((a, b) => a - b);
  });
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  board.n = n;
  board.style = "points";
  board.geometry = g;
  const m = 0.5 + 0.5, far = n - 1 + m;
  return extendView(board, [[-m, m], [far, -far]]);
}

// A position as text: its balls and the player to move.
const positionText = (s) => s.balls.subarray(0, s.board.geometry.size).join("") + s.turn;

// The cell mirrored across the diagonal from a1, which swaps W/E with S/N.
function mirrored(g, p) {
  return g.at(g.level[p], g.row[p], g.col[p]);
}

const levelNote = (level) => (level > 1 ? ` (level ${level + 1})` : "");

export default withSwap({
  id: "akron",
  title: "Akron",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: [6, 8, 10].map((n) => ({ value: n, label: `${n}×${n}` })), default: 8 },
  },
  // Clicking a hole that a selected ball cannot reach drops the selection
  // rather than adding a ball there.
  repeatCells: true,

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    const g = board.geometry, each = (board.n * board.n) / 2;
    return {
      board,
      balls: new Uint8Array(g.size + 1),   // by point (rules.js): 0 or the player
      pile: [0, each, each],
      turn: 1,
      winner: null,                        // 0: a draw
      reason: "",
      history: [],                         // the positions since a ball was added, as text
    };
  },
  clone(s) {
    return { ...s, balls: s.balls.slice(), pile: s.pile.slice(), history: s.history.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const g = s.board.geometry, out = [];
    if (s.pile[s.turn]) for (let p = 0; p < g.holes; p++) if (!s.balls[p]) out.push([p]);
    eachMove(g, s.balls, s.turn, (p, q) => out.push([g.column[p], g.column[q]]));
    return out;
  },
  // Returns { from, to, drops }: points, `drops` the balls that dropped.
  applyMove(s, move) {
    const g = s.board.geometry, { balls } = s, mine = s.turn, enemy = 3 - mine;
    let info;
    if (move.length === 1) {
      const to = move[0];
      balls[to] = mine;
      s.pile[mine]--;
      s.history = [];
      info = { from: -1, to, drops: [] };
    } else {
      const from = topOf(g, balls, move[0]), to = spaceOf(g, balls, move[1]), drops = dropsFrom(g, balls, from);
      info = { from, to, drops };
      lift(balls, from, drops);
      // Uncovering the enemy's chain loses at once: the ball is not put down.
      if (connected(g, balls, enemy)) { s.winner = enemy; s.reason = "uncovered"; }
      else balls[to] = mine;
    }
    s.turn = enemy;
    if (s.winner !== null) return info;
    if (connected(g, balls, mine)) { s.winner = mine; s.reason = "connected"; return info; }
    const text = positionText(s);
    s.history.push(text);
    if (s.history.filter((t) => t === text).length >= 3) { s.winner = 0; s.reason = "repetition"; return info; }
    if (!s.pile[enemy]) {
      let any = false;
      eachMove(g, balls, enemy, () => { any = true; });
      if (!any) { s.winner = mine; s.reason = "stuck"; }
    }
    return info;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  swapColours(s) {
    const g = s.board.geometry, balls = new Uint8Array(s.balls.length);
    for (let p = 0; p < g.size; p++) if (s.balls[p]) balls[mirrored(g, p)] = 3 - s.balls[p];
    s.balls = balls;
    s.pile = [0, s.pile[2], s.pile[1]];
    s.turn = 3 - s.turn;
    s.history = [positionText(s)];
  },
  aiMove(s, { timeMs, iterations, rng }) {
    if (s.winner !== null) return null;
    return chooseMove(s, { timeMs, maxNodes: iterations, rng, canSwap: s.swapClosed === false && s.turn === 2 });
  },

  moveText(s, move) {
    if (!Array.isArray(move)) return null;
    const g = s.board.geometry, name = (id) => s.board.cells[id].tags.name;
    if (move.length === 1) return name(move[0]);
    const from = topOf(g, s.balls, move[0]), to = spaceOf(g, s.balls, move[1]);
    return `${name(move[0])}${levelNote(g.level[from])}–${name(move[1])}${levelNote(g.level[to])}`;
  },
  turnHint(s) {
    return s.pile[s.turn] ? "Add a ball to an empty hole, or move one of your balls." : "Your pile is empty: move one of your balls.";
  },
  scoreSummary(s, player) {
    return {
      main: s.pile[player], sub: player === 1 ? "left–right" : "top–bottom",
      title: `${PLAYERS[player].name} connects ${player === 1 ? "left and right" : "top and bottom"}; ${s.pile[player]} balls left in the pile`,
    };
  },
  outcomeLines(s) {
    const name = s.winner ? PLAYERS[s.winner].name : "", other = s.winner ? PLAYERS[3 - s.winner].name : "";
    return {
      connected: [`${name} connected their two sides.`],
      uncovered: [`${other} lifted a ball off ${name}'s connection.`],
      stuck: [`${other} has no move.`],
      repetition: ["The same position came up three times."],
    }[s.reason];
  },

  boardDecor,
  piecesOf: (s) => piecesAt(s),
  // The ball to be moved is outlined.
  selectionPieces: (s, [from]) => piecesAt(s, topOf(s.board.geometry, s.balls, from)),
  markers(s, move, info) {
    const g = s.board.geometry;
    if (s.winner) {
      const chain = winningChain(g, s.balls, s.winner);
      if (chain) return chain.map((p) => ({ id: g.column[p], kind: "ring", size: 0.3 }));
    }
    if (!info) {   // a swap: the one ball on the board
      const p = s.balls.findIndex((v) => v);
      return p < 0 ? [] : [{ id: g.column[p], kind: "ring" }];
    }
    const out = [{ id: g.column[info.to], kind: "ring" }];
    if (info.from >= 0) out.push({ id: g.column[info.from], kind: "ring", size: 0.24, color: "#8a8f98" });
    return out;
  },
  // A move that drops balls: the moved ball is put down, and then they fall
  // one at a time.
  animate(before, move, info) {
    if (!info || !info.drops.length) return null;
    const s = { ...before, balls: before.balls.slice() }, mine = s.balls[info.from], frames = [];
    const show = () => frames.push({ state: { ...s, balls: s.balls.slice() }, markers: [{ id: s.board.geometry.column[info.to], kind: "ring" }] });
    s.balls[info.from] = 0;
    s.balls[info.to] = mine;
    show();
    let hole = info.from;
    for (const p of info.drops.slice(0, -1)) {
      s.balls[hole] = s.balls[p];
      s.balls[p] = 0;
      hole = p;
      show();
    }
    return frames;
  },
  // The cell meant by a click at (x, y), in place of the cell there: with a
  // ball selected, a gap it can move to, close by; otherwise the ball seen at
  // that point, or the nearest hole.
  clickCell(s, x, y, selection) {
    const g = s.board.geometry, { cells } = s.board;
    const distance = (id) => Math.hypot(cells[id].x - x, cells[id].y - y);
    let best = -1, level = -1, nearest = 0;
    for (let id = 0; id < cells.length; id++) {
      const d = distance(id);
      if (id < g.holes && d < distance(nearest)) nearest = id;
      if (d > 0.5) continue;
      if (selection.length && id >= g.holes && d < 0.3 && supported(g, s.balls, spaceOf(g, s.balls, id))) return id;
      const top = topOf(g, s.balls, id);
      // Of two balls touching at the point, the nearer.
      if (top !== g.NONE && (g.level[top] > level || g.level[top] === level && d < distance(best))) { best = id; level = g.level[top]; }
    }
    return best < 0 ? nearest : best;
  },
});
