// Super Chinese Checkers: two-player Chinese Checkers with long jumps, as
// A New Book of Classic Board Games gives it. Pure: no DOM.
//
// A 9x9 rhombus of hexes drawn as a diamond, its long diagonal horizontal.
// Each player's house is the 15 cells within four rows of a sharp corner;
// White (moving first) starts in the house at (0, 0), Black in the one at
// (8, 8). A move [from, to] is a step to an empty neighbor, or a chain of
// jumps: a jump passes over one stone (the pivot) of either color along a
// line, with as many empty cells before the pivot as after it, onto the
// empty cell beyond. The moving stone's own cell counts as empty during the
// chain. Moves that reach the same cell are one move; the log and the
// last-move marker show the shortest way there.
//
// You win by filling the opponent's house: every cell of it occupied and at
// least one of the stones in it yours (the book's "if your opponent fails
// to evacuate their house then you may also win by filling it as much as
// possible", taken literally). A player with no move wins (stalemate). The
// game is a draw when a position (with the same player to move) comes up a
// third time, or after 20 turns each in which neither player brought their
// stones closer to their goal than ever before (the sum of their rows from
// the target corner).

import { rhombusBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const N = 9, SIZE = N * N;
const HOUSE_ROWS = 5;            // rows 0-4 from a corner: 15 cells
const STALL_PLIES = 40;          // 20 turns each without progress

const other = (p) => 3 - p;

const BOARD = rhombusBoard(N, { rotate: -30 });

// Rows from each player's own corner: White's is (0, 0), Black's (8, 8).
const ROWS = {
  [WHITE]: Int8Array.from(BOARD.cells, (c) => c.coord.q + c.coord.r),
  [BLACK]: Int8Array.from(BOARD.cells, (c) => 2 * (N - 1) - c.coord.q - c.coord.r),
};
// HOME[p]: the cells of p's house. DIST[p][id]: rows from p's goal corner.
const HOME = {
  [WHITE]: BOARD.cells.filter((c) => ROWS[WHITE][c.id] < HOUSE_ROWS).map((c) => c.id),
  [BLACK]: BOARD.cells.filter((c) => ROWS[BLACK][c.id] < HOUSE_ROWS).map((c) => c.id),
};
const DIST = { [WHITE]: ROWS[BLACK], [BLACK]: ROWS[WHITE] };
const STONES = HOME[WHITE].length;

// RAYS[id * 6 + d]: the cells from id outwards in direction d.
const RAYS = [];
const NEIGHBORS = [];
for (let id = 0; id < SIZE; id++) {
  const ns = [];
  for (let d = 0; d < 6; d++) {
    const ray = [];
    for (let t = BOARD.step(id, d); t >= 0; t = BOARD.step(t, d)) ray.push(t);
    RAYS.push(ray);
    if (ray.length) ns.push(ray[0]);
  }
  NEIGHBORS.push(ns);
}

// Calls visit(to) for each cell a jump from `at` lands on; `origin` counts
// as empty.
function eachJump(cells, at, origin, visit) {
  for (let d = 0; d < 6; d++) {
    const ray = RAYS[at * 6 + d];
    let j = 0;
    while (j < ray.length && (cells[ray[j]] === 0 || ray[j] === origin)) j++;
    const land = 2 * j + 1;
    if (land >= ray.length) continue;
    let clear = true;
    for (let k = j + 1; k <= land; k++) {
      if (cells[ray[k]] !== 0 && ray[k] !== origin) { clear = false; break; }
    }
    if (clear) visit(ray[land]);
  }
}

// Shared scratch for the searches below (no recursion, single thread):
// mark[id] === stamp when a search has reached id, dest[id] === stamp when
// eachMove has listed it as a destination.
const mark = new Int32Array(SIZE);
const dest = new Int32Array(SIZE);
const parent = new Int16Array(SIZE);
const queue = new Int16Array(SIZE);
let stamp = 0;

// Calls visit(from, to) for every move of `player`'s.
function eachMove(cells, player, visit) {
  for (let from = 0; from < SIZE; from++) {
    if (cells[from] !== player) continue;
    const st = ++stamp;
    mark[from] = st;
    dest[from] = st;
    for (const n of NEIGHBORS[from]) {
      if (cells[n] === 0) { dest[n] = st; visit(from, n); }
    }
    let head = 0, tail = 0;
    queue[tail++] = from;
    while (head < tail) {
      eachJump(cells, queue[head++], from, (to) => {
        if (mark[to] === st) return;
        mark[to] = st;
        queue[tail++] = to;
        if (dest[to] !== st) { dest[to] = st; visit(from, to); }
      });
    }
  }
}

function movesOf(cells, player) {
  const out = [];
  eachMove(cells, player, (a, b) => { out.push([a, b]); });
  return out;
}

// The shortest way from `from` to `to`: [from, to] for a step, else the
// cells a chain of jumps lands on.
function pathOf(cells, from, to) {
  if (NEIGHBORS[from].includes(to)) return [from, to];
  stamp++;
  mark[from] = stamp;
  parent[from] = -1;
  let head = 0, tail = 0;
  queue[tail++] = from;
  while (head < tail) {
    const at = queue[head++];
    if (at === to) break;
    eachJump(cells, at, from, (t) => {
      if (mark[t] === stamp) return;
      mark[t] = stamp;
      parent[t] = at;
      queue[tail++] = t;
    });
  }
  const path = [];
  for (let at = to; at !== -1; at = parent[at]) path.push(at);
  return path.reverse();
}

function distance(cells, player) {
  const dist = DIST[player];
  let sum = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === player) sum += dist[id];
  return sum;
}

// How `player`'s goal (the opponent's house) is held: by them, by the
// opponent, and empty.
function goalCounts(cells, player) {
  let mine = 0, theirs = 0;
  for (const id of HOME[other(player)]) {
    if (cells[id] === player) mine++;
    else if (cells[id]) theirs++;
  }
  return { mine, theirs, empty: STONES - mine - theirs };
}

const filled = (cells, player) => {
  const { mine, empty } = goalCounts(cells, player);
  return empty === 0 && mine > 0;
};

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// After a move by `mover`: end the game, or list the next player's moves.
function settle(s, mover) {
  const p = s.turn, cells = s.cells;
  let reason = null, winner = null;
  if (filled(cells, mover)) { reason = "filled"; winner = mover; }
  else if (filled(cells, p)) { reason = "filled"; winner = p; }
  else {
    s.moves = movesOf(cells, p);
    if (!s.moves.length) { reason = "stalemate"; winner = p; }
    else {
      const key = positionKey(s);
      s.seen = [...s.seen, key];
      if (s.seen.filter((k) => k === key).length >= 3) { reason = "repeated"; winner = 0; }
      else if (s.quiet >= STALL_PLIES) { reason = "stalled"; winner = 0; }
    }
  }
  if (reason) {
    s.reason = reason;
    s.winner = winner;
    s.moves = [];
  }
}

function play(s, [from, to]) {
  const p = s.turn;
  const path = pathOf(s.cells, from, to);
  s.cells[from] = 0;
  s.cells[to] = p;
  const dist = distance(s.cells, p);
  s.best = s.best.slice();
  if (dist < s.best[p]) {
    // A new best: no earlier position can recur.
    s.best[p] = dist;
    s.quiet = 0;
    s.seen = [];
  } else s.quiet++;
  s.last = path;
  s.turn = other(p);
  settle(s, p);
  return { path };
}

// The AI's evaluation, for `player`: rows to go, back stones weighing
// more, so that none is left behind.
function sideScore(cells, player) {
  const dist = DIST[player];
  let sum = 0;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const d = dist[id];
    sum += d + (d * d) / 16;
  }
  return -100 * sum;
}

function evaluate(s, player) {
  return Math.round(sideScore(s.cells, player) - sideScore(s.cells, other(player)));
}

const HOUSE_FILL = { [WHITE]: new Set(HOME[WHITE]), [BLACK]: new Set(HOME[BLACK]) };

const game = {
  id: "super-chinese-checkers",
  title: "Super Chinese Checkers",
  url: import.meta.url,
  players: PLAYERS,
  // On portrait screens the diamond may stand upright.
  rotatable: true,
  options: {},
  colorSchemes: {
    gold: {
      name: "Gold",
      cellFill: (cell) => (HOUSE_FILL[WHITE].has(cell.id) || HOUSE_FILL[BLACK].has(cell.id) ? "#e8b923" : "#ffd84a"),
    },
  },

  createBoard: cachedBoards(() => "9", () => BOARD),

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    for (const id of HOME[WHITE]) cells[id] = WHITE;
    for (const id of HOME[BLACK]) cells[id] = BLACK;
    const s = {
      board,
      cells,
      turn: WHITE,
      moves: [],          // the legal moves for the player to move
      best: [0, distance(cells, WHITE), distance(cells, BLACK)],   // each player's least distance yet
      quiet: 0,           // plies since either player's distance reached a new least
      seen: [],           // position keys since then, for repetition
      last: null,         // the last move's path
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    s.moves = movesOf(cells, WHITE);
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

  // "e5–f5" for a step, "c3–e5–e7" for jumps.
  moveText(before, move) {
    const name = (id) => before.board.cells[id].tags.name;
    return pathOf(before.cells, move[0], move[1]).map(name).join("–");
  },

  // The last move's start tinted and its jumps traced.
  markers(s) {
    if (!s.last) return [];
    const out = [{ id: s.last[0], kind: "tint" }];
    if (s.last.length > 2 || !NEIGHBORS[s.last[0]].includes(s.last[1])) {
      out.push({ id: s.last[0], kind: "path", ids: s.last, width: 0.08, color: "rgba(0, 170, 210, 0.85)" });
    }
    out.push({ id: s.last[s.last.length - 1], kind: "ring" });
    return out;
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    const left = Math.ceil((STALL_PLIES - s.quiet) / 2);
    return left <= 5
      ? `${name} to move. Draw in ${left} ${left === 1 ? "turn" : "turns"} unless a player makes progress.`
      : `${name} to move.`;
  },

  // Stones in the opponent's house.
  scoreSummary(s, player) {
    const { mine } = goalCounts(s.cells, player);
    const house = PLAYERS[other(player)].name;
    return {
      main: `${mine}/${STONES}`,
      sub: `in ${house}'s house`,
      title: `${PLAYERS[player].name} has ${mine} of ${STONES} stones in ${house}'s house`,
    };
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name;
    const loser = PLAYERS[other(s.winner)]?.name;
    return [{
      filled: `${winner} filled ${loser}'s house.`,
      stalemate: `${winner} cannot move, and wins.`,
      repeated: "The same position came up a third time.",
      stalled: `Neither player made progress in ${STALL_PLIES / 2} turns.`,
    }[s.reason]].filter(Boolean);
  },

  // Alpha-beta on the rows each side has to go.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,
    order(s, [from, to]) {
      const dist = DIST[s.turn];
      return dist[from] - dist[to];
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, HOME, DIST, movesOf, pathOf, distance, goalCounts, filled, positionKey, evaluate, STALL_PLIES };
