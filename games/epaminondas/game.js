// Epaminondas: Robert Abbott's 1975 game of phalanxes, as Wikipedia gives
// it, with moves and captures as Abstract Play's implementation plays them
// (abstract-play/gameslib, src/games/epam.ts). Pure: no DOM.
//
// 14x12 board, or 8x8 for a quicker game, as igGameCenter offers. White
// (moving first) fills the first two rows, Black the last two; each side's
// first row is its home row.
//
// A phalanx is an unbroken line of a player's pieces, orthogonal or
// diagonal. A move [tail, to] moves the pieces from `tail` forward to the
// front of its line (one piece, or part or all of a phalanx) along that
// line, by up to as many squares as it has pieces, so that its front piece
// lands on `to`. The squares passed over must be empty. `to` is empty, or
// holds an enemy piece whose own line, counted on in the direction of the
// move, is shorter than the moving one: those enemy pieces are captured.
//
// Abbott's symmetry rule: a move that puts a piece on the opponent's home
// row may not leave a position that is its own mirror image between the
// two home rows with the colors exchanged (what a copycat opponent would
// keep up). Wikipedia calls this "left-to-right" symmetry; read literally
// (a mirror across the files, colors kept) it could not stop a copycat, so
// the mirror is taken between the players' sides.
//
// You win if, at the start of your turn, you have more pieces on your
// opponent's home row than they have on yours, or if your opponent has no
// move. A position (with the same player to move) coming up a third time
// since the last capture is a draw; the sources give no rule for repeated
// positions.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;

const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };

// Board sizes by option value: [columns, rows].
const SIZES = { 14: [14, 12], 8: [8, 8] };

// A red tint over a captured piece's square.
const CAPTURED = "rgba(210, 69, 59, 0.5)";

const other = (p) => 3 - p;
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// The tables for a cols x rows board (square ids row by row from a1):
//   step[id * 8 + d]: the square one step from `id` in direction d (-1 off
//     the board), with the board's directions (0 E, 1 NE, 2 N, ... 7 SE);
//   mirror[id]: the square mirroring `id` between the home rows;
//   home, goal: each player's home row and goal row (row 0 is row 1, at
//     the bottom); each player's goal is the other's home row.
const geometries = new Map();
function geometry(cols, rows) {
  const key = `${cols}x${rows}`;
  if (geometries.has(key)) return geometries.get(key);
  const size = cols * rows;
  const at = (c, r) => r * cols + c;
  const step = new Int16Array(size * 8);
  for (let id = 0; id < size; id++) {
    const c = id % cols, r = Math.floor(id / cols);
    DIRS.forEach(([dc, dr], d) => {
      const cc = c + dc, rr = r + dr;
      step[id * 8 + d] = cc >= 0 && cc < cols && rr >= 0 && rr < rows ? at(cc, rr) : -1;
    });
  }
  const mirror = Int16Array.from({ length: size }, (_, id) => at(id % cols, rows - 1 - Math.floor(id / cols)));
  const g = {
    cols, rows, size, at, step, mirror,
    home: { [WHITE]: 0, [BLACK]: rows - 1 },
    goal: { [WHITE]: rows - 1, [BLACK]: 0 },
    rowOf: (id) => Math.floor(id / cols),
    colOf: (id) => id % cols,
  };
  geometries.set(key, g);
  return g;
}

// The direction from `a` to `b`, which lie on one line.
function direction(g, a, b) {
  const dc = Math.sign(g.colOf(b) - g.colOf(a)), dr = Math.sign(g.rowOf(b) - g.rowOf(a));
  return DIRS.findIndex(([x, y]) => x === dc && y === dr);
}

// The pieces of `cells[id]`'s owner in an unbroken line from `id` in
// direction d, `id` first.
function line(g, cells, id, d) {
  const p = cells[id], out = [id], step = g.step;
  for (let n = step[id * 8 + d]; n >= 0 && cells[n] === p; n = step[n * 8 + d]) out.push(n);
  return out;
}

// Its length, without building the list.
function lineLength(g, cells, id, d) {
  const p = cells[id], step = g.step;
  let k = 1;
  for (let n = step[id * 8 + d]; n >= 0 && cells[n] === p; n = step[n * 8 + d]) k++;
  return k;
}

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// Whether the position is its own mirror image between the home rows,
// with the colors exchanged.
function symmetric(g, cells) {
  for (let id = 0; id < g.size / 2; id++) {
    const v = cells[id], m = cells[g.mirror[id]];
    if (v ? m !== other(v) : m) return false;
  }
  return true;
}

// The moves of `player`, ignoring the symmetry rule: [tail, to] for each
// piece and direction.
function candidateMoves(g, cells, player) {
  const out = [], step = g.step;
  for (let id = 0; id < g.size; id++) {
    if (cells[id] !== player) continue;
    for (let d = 0; d < 8; d++) {
      let head = id, k = 1;
      for (let n = step[id * 8 + d]; n >= 0 && cells[n] === player; n = step[n * 8 + d]) { head = n; k++; }
      let t = head;
      for (let i = 0; i < k; i++) {
        t = step[t * 8 + d];
        if (t < 0) break;
        const v = cells[t];
        if (v === 0) { out.push([id, t]); continue; }
        if (v !== player && lineLength(g, cells, t, d) < k) out.push([id, t]);
        break;
      }
    }
  }
  return out;
}

// Play [tail, to] on `cells` for `player`: returns the squares the moving
// pieces now hold (front first) and those captured.
function shift(g, cells, player, move) {
  const [tail, to] = move, d = direction(g, tail, to), back = (d + 4) % 8;
  const moving = line(g, cells, tail, d);
  const captured = cells[to] ? line(g, cells, to, d) : [];
  for (const id of captured) cells[id] = 0;
  for (const id of moving) cells[id] = 0;
  const placed = [];
  for (let i = 0, t = to; i < moving.length; i++, t = g.step[t * 8 + back]) {
    cells[t] = player;
    placed.push(t);
  }
  return { placed, captured };
}

// Whether a move breaks the symmetry rule: it puts a piece on the
// opponent's home row and leaves a mirror-symmetric position.
function breaksSymmetry(g, cells, player, move) {
  const [tail, to] = move, goal = g.goal[player];
  // Only the front piece's row can change to the goal row, unless the
  // line runs along it, whose pieces are on it already.
  if (g.rowOf(to) !== goal || g.rowOf(tail) === goal) return false;
  const copy = cells.slice();
  shift(g, copy, player, move);
  return symmetric(g, copy);
}

function legal(g, cells, player) {
  return candidateMoves(g, cells, player).filter((m) => !breaksSymmetry(g, cells, player, m));
}

// Pieces of `player` on their goal row.
function onGoal(g, cells, player) {
  let n = 0;
  const base = g.goal[player] * g.cols;
  for (let c = 0; c < g.cols; c++) if (cells[base + c] === player) n++;
  return n;
}

// After a move: end the game, or list the next player's moves.
function settle(s, mover) {
  const p = s.turn;
  let reason = null, winner = null;
  const key = positionKey(s);
  s.seen = [...s.seen, key];
  if (onGoal(s.g, s.cells, p) > onGoal(s.g, s.cells, mover)) { reason = "goal"; winner = p; }
  else if (s.seen.filter((k) => k === key).length >= 3) { reason = "repeated"; winner = 0; }
  else {
    s.moves = legal(s.g, s.cells, p);
    if (!s.moves.length) { reason = "stuck"; winner = mover; }
  }
  if (reason) {
    s.reason = reason;
    s.winner = winner;
    s.moves = [];
  }
}

function play(s, move) {
  const p = s.turn;
  const { placed, captured } = shift(s.g, s.cells, p, move);
  if (captured.length) s.seen = [];   // pieces never return, so no earlier position can recur
  s.last = move;
  s.placed = placed;
  s.captured = captured;
  s.turn = other(p);
  settle(s, p);
  return { captured: captured.length };
}

// The AI's evaluation, for `player`: pieces, their advance (more near the
// goal row), and pieces on the goal row.
function evaluate(s, player) {
  let score = 0;
  const { g, cells } = s, rows = g.rows;
  for (let id = 0; id < g.size; id++) {
    const p = cells[id];
    if (!p) continue;
    const advance = Math.abs(g.rowOf(id) - g.home[p]);
    let value = 100 + advance * 3 + (advance >= rows - 3 ? 10 * (advance - (rows - 4)) : 0);
    if (advance === rows - 1) value += 40;
    score += p === player ? value : -value;
  }
  return score;
}

const game = {
  id: "epaminondas",
  title: "Epaminondas",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board", choices: [{ value: 14, label: "14×12" }, { value: 8, label: "8×8" }], default: 14 },
  },
  colorSchemes: {
    brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
    blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
  },
  schemesInText: true,

  createBoard: cachedBoards((opts) => opts.size, (opts) => {
    const [cols, rows] = SIZES[opts.size];
    return squareBoard({ cols, rows, look: "lichess" });
  }),

  initialState(board, opts) {
    const g = geometry(...SIZES[opts.size]);
    const cells = new Uint8Array(g.size);
    for (let c = 0; c < g.cols; c++) {
      cells[g.at(c, 0)] = cells[g.at(c, 1)] = WHITE;
      cells[g.at(c, g.rows - 1)] = cells[g.at(c, g.rows - 2)] = BLACK;
    }
    const s = {
      board,
      g,                  // the board's tables (see geometry())
      cells,
      turn: WHITE,
      moves: [],          // the legal moves for the player to move
      seen: [],           // position keys since the last capture, for repetition
      last: null,         // the last move
      placed: [],         // the squares its pieces moved to
      captured: [],       // the squares it captured on
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    s.moves = legal(g, cells, WHITE);
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // "c2–c4" for a move, "c5×c8" for a capture (×2 for two pieces taken).
  moveText(s, move, info) {
    const name = (id) => s.board.cells[id].tags.name;
    if (!info?.captured) return `${name(move[0])}–${name(move[1])}`;
    return `${name(move[0])}×${name(move[1])}${info.captured > 1 ? ` (${info.captured})` : ""}`;
  },

  // The moved pieces' old tail square and new front square tinted, and
  // captured pieces' squares tinted red.
  markers(s) {
    if (!s.last) return [];
    const out = s.last.map((id) => ({ id, kind: "tint" }));
    for (const id of s.captured) if (id !== s.last[1] && !s.placed.includes(id)) out.push({ id, kind: "tint", color: CAPTURED });
    return out;
  },

  turnHint(s) {
    const p = s.turn, q = other(p);
    const name = PLAYERS[p].name;
    if (onGoal(s.g, s.cells, q) > onGoal(s.g, s.cells, p)) {
      return `${name} to move. ${PLAYERS[q].name} wins next turn unless ${name} catches up on the home rows.`;
    }
    return `${name} to move.`;
  },

  // The pieces a player has on the opponent's home row, and on the board.
  scoreSummary(s, player) {
    const goal = onGoal(s.g, s.cells, player);
    let pieces = 0;
    for (const v of s.cells) if (v === player) pieces++;
    const row = s.g.goal[player] + 1;
    return {
      main: String(goal),
      sub: `on row ${row} · ${pieces} ${pieces === 1 ? "piece" : "pieces"}`,
      title: `${PLAYERS[player].name} has ${goal} on row ${row}, ${PLAYERS[other(player)].name}'s home row, and ${pieces} on the board`,
    };
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name, loser = PLAYERS[other(s.winner)]?.name;
    return [{
      goal: `${winner} has more pieces on ${loser}'s home row than ${loser} has on ${winner}'s.`,
      stuck: `${loser} cannot move.`,
      repeated: "The same position came up a third time.",
    }[s.reason]].filter(Boolean);
  },

  // Alpha-beta on pieces and advance; captures are searched on in the
  // quiescence search.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s, move) => s.cells[move[1]] !== 0,
    order(s, move) {
      const [tail, to] = move, p = s.turn, g = s.g;
      if (s.cells[to]) return 100 + 10 * lineLength(g, s.cells, to, direction(g, tail, to));
      if (g.rowOf(to) === g.goal[p]) return 90;
      const forward = Math.sign(g.goal[p] - g.home[p]);
      return (g.rowOf(to) - g.rowOf(tail)) * forward;
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, candidateMoves, legal, symmetric, positionKey, onGoal, evaluate };
