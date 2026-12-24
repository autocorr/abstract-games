// Blue and Gray, by Henry Busch and Arthur Jaeger (US patent 726,023, 1903),
// after the rules in The Book of Classic Board Games (Klutz Press, 1991),
// where it is Cats and Dogs. Sid Sackson had revived it in A Gamut of Games
// (1969). Pure: no DOM.
//
// Played on the points of a 9 x 9 grid. Each side has a captain, in the
// middle of its home row, and 17 guards on the rest of its first two rows. A
// winding path of 17 steps leads each captain to the center; half a turn of
// the board exchanges the paths.
//
// A captain moves one step forward along its path, onto an empty point. It
// never captures and is never captured. A guard moves one step along any line
// in any direction, and captures by jumping an adjacent enemy guard in a
// straight line, along the lines. The only diagonal lines are those of the
// two paths, which guards of either side may use; no two of them lie end to
// end except through the center, so every jump is along a row or column. The
// grid's lines stop short of the center, which guards may not enter.
//
// Capturing is compulsory, before any other move (a captain's included), and
// a guard must jump on while it can, but a player may choose any route.
//
// The first captain to reach the center wins. By the book, if both
// captains are blocked and neither player can break the impasse, the captain
// farther along its path wins. The sources leave it to the players to agree
// on that; here it is an impasse when a position comes up a third time, or
// after 50 moves by each side without a capture or a captain's move. Captains
// level at an impasse draw. The sources don't say who moves first (here it is
// Blue), nor what a player with no move does (here they pass).
//
// Moves are paths of points: [from, to], or [from, l1, l2, ...] for jumps, or
// "pass".

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const BLUE = 1, GRAY = 2;
const CAPTAIN = 4;         // bit set on a captain's cell value
const N = 9, SIZE = N * N;
const CENTER = (SIZE - 1) / 2;
const QUIET_LIMIT = 100;   // plies without a capture or a captain's move

const PLAYERS = {
  [BLUE]: { name: "Blue", fill: "#2457c5", mark: "#ffffff" },
  [GRAY]: { name: "Gray", fill: "#8b9097", mark: "#0e0f13" },
};
const PATH_COLORS = { [BLUE]: "#2457c5", [GRAY]: "#71767d" };
const WOOD = { frame: "#d3a044", board: "#edd3a0", grid: "#fffaf0" };
const GOAL = "#c8322b";

const other = (p) => 3 - p;
const parse = (name) => (Number(name[1]) - 1) * N + name.charCodeAt(0) - 97;

// ---- the board -----------------------------------------------------------

const BLUE_PATH = "e1 d2 d3 d4 c5 b4 b5 a5 b6 a7 b7 b8 c7 d8 d7 e7 d6 e5".split(" ").map(parse);
const PATHS = { [BLUE]: BLUE_PATH, [GRAY]: BLUE_PATH.map((id) => SIZE - 1 - id) };
const GOAL_STEP = BLUE_PATH.length - 1;

// The grid's lines, except the four that would meet at the center.
const GRID = [];
for (let id = 0; id < SIZE; id++) {
  const right = id % N < N - 1 ? id + 1 : -1, up = id + N < SIZE ? id + N : -1;
  for (const to of [right, up]) if (to >= 0 && id !== CENTER && to !== CENTER) GRID.push([id, to]);
}

// STEPS[id]: the points one step along a line from id that a guard may enter.
// JUMPS[id]: [over, to] for each straight jump along the lines.
const STEPS = Array.from({ length: SIZE }, () => []);
const link = (a, b) => {
  if (a === CENTER || b === CENTER || STEPS[a].includes(b)) return;
  STEPS[a].push(b);
  STEPS[b].push(a);
};
for (const [a, b] of GRID) link(a, b);
for (const p of [BLUE, GRAY]) for (let i = 0; i < GOAL_STEP; i++) link(PATHS[p][i], PATHS[p][i + 1]);
const JUMPS = STEPS.map((near, id) =>
  near.filter((mid) => STEPS[mid].includes(2 * mid - id)).map((mid) => [mid, 2 * mid - id]));

// ---- moves ---------------------------------------------------------------

// Every capture by p's guards, each jumping on as far as it can.
function captureRoutes(cells, p) {
  const out = [], enemy = other(p);
  const extend = (path) => {
    let extended = false;
    for (const [mid, to] of JUMPS[path[path.length - 1]]) {
      if (cells[mid] !== enemy || cells[to]) continue;
      extended = true;
      cells[mid] = 0;
      path.push(to);
      extend(path);
      path.pop();
      cells[mid] = enemy;
    }
    if (!extended && path.length > 1) out.push(path.slice());
  };
  for (let from = 0; from < SIZE; from++) {
    if (cells[from] !== p) continue;
    cells[from] = 0;
    extend([from]);
    cells[from] = p;
  }
  return out;
}

function movesFor(s) {
  if (s.moves) return s.moves;
  const { cells, turn: p } = s;
  let out = captureRoutes(cells, p);
  if (!out.length) {
    const path = PATHS[p], at = s.steps[p];
    if (!cells[path[at + 1]]) out.push([path[at], path[at + 1]]);
    for (let from = 0; from < SIZE; from++) {
      if (cells[from] !== p) continue;
      for (const to of STEPS[from]) if (!cells[to]) out.push([from, to]);
    }
  }
  s.moves = out.length ? out : ["pass"];
  return s.moves;
}

// The points a guard's path jumps over. Every jump is two points along a row
// or column, and no step is.
const isCaptain = (cells, move) => move !== "pass" && (cells[move[0]] & CAPTAIN) !== 0;
const isJump = (cells, move) =>
  move !== "pass" && !isCaptain(cells, move) && !STEPS[move[0]].includes(move[1]);
const jumped = (cells, move) => (isJump(cells, move) ? move.slice(1).map((to, i) => (move[i] + to) / 2) : []);

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

function impasse(s, reason) {
  const lead = s.steps[BLUE] - s.steps[GRAY];
  s.winner = lead > 0 ? BLUE : lead < 0 ? GRAY : 0;
  s.reason = reason;
}

function play(s, move) {
  const { cells, turn: p } = s;
  const captain = isCaptain(cells, move), captured = jumped(cells, move);
  s.last = null;
  if (move !== "pass") {
    const from = move[0], piece = cells[from];
    for (const id of captured) cells[id] = 0;
    cells[from] = 0;
    cells[move[move.length - 1]] = piece;
    s.last = move.slice();
  }
  s.captured = captured;
  s.moves = null;
  s.turn = other(p);
  if (captain) {
    s.steps = { ...s.steps, [p]: s.steps[p] + 1 };
    if (s.steps[p] === GOAL_STEP) {
      s.winner = p;
      s.reason = "center";
      return { captured };
    }
  }
  const key = positionKey(s);
  if (captain || captured.length) {
    s.quiet = 0;
    s.seen = [key];
  } else {
    s.quiet++;
    s.seen = [...s.seen, key];
  }
  if (s.seen.filter((k) => k === key).length >= 3) impasse(s, "repeated");
  else if (s.quiet >= QUIET_LIMIT) impasse(s, "quiet");
  return { captured };
}

// ---- the AI's evaluation -------------------------------------------------

// Guards, how far each captain has come, and what stands on the rest of its
// path: enemy guards block it, above all close ahead; friendly ones only
// have to step aside.
const GUARD = 100, STEP = 45, ENEMY_AHEAD = 40, NEXT_ENEMY = 40, FRIEND_AHEAD = 6;

function side(cells, steps, p) {
  const path = PATHS[p];
  let v = steps[p] * STEP, blocked = false;
  for (let i = steps[p] + 1; i < GOAL_STEP; i++) {
    const c = cells[path[i]];
    if (c === p) v -= FRIEND_AHEAD;
    else if (c === other(p)) {
      v -= ENEMY_AHEAD;
      if (!blocked) v -= NEXT_ENEMY;
      blocked = true;
    }
  }
  return v;
}

function standing(cells, steps, p) {
  let guards = 0;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] === p) guards++;
    else if (cells[id] === other(p)) guards--;
  }
  return guards * GUARD + side(cells, steps, p) - side(cells, steps, other(p));
}

// Follow captures, which are compulsory, until p, to move, has none. This is
// done here, not by the search's own quiescence, which would let a player
// decline them.
function settle(cells, steps, p, alpha, beta, depth) {
  const routes = depth ? captureRoutes(cells, p) : [];
  if (!routes.length) return standing(cells, steps, p);
  let best = -Infinity;
  for (const route of routes) {
    const after = cells.slice();
    for (const id of jumped(cells, route)) after[id] = 0;
    after[route[0]] = 0;
    after[route[route.length - 1]] = p;
    const v = -settle(after, steps, other(p), -beta, -alpha, depth - 1);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

function evaluate(s, player) {
  const v = settle(s.cells, s.steps, s.turn, -Infinity, Infinity, 10);
  return s.turn === player ? v : -v;
}

// ---- drawing -------------------------------------------------------------

// Pieces as images a cell wide: guards are plain discs, captains wear a gold
// star and ring.
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 4 : 9.5;
  return `${(22.5 + r * Math.cos(a)).toFixed(2)},${(23 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
function pieceImage(p, captain) {
  const fill = captain ? { [BLUE]: "#142f73", [GRAY]: "#474b52" }[p] : PLAYERS[p].fill;
  const edge = p === BLUE ? "#0f2352" : "#3a3e44";
  const inside = captain
    ? `<circle cx="22.5" cy="22.5" r="13.5" fill="none" stroke="#f0c040" stroke-width="1.5"/>` +
      `<polygon points="${STAR}" fill="#f0c040"/>`
    : `<circle cx="22.5" cy="22.5" r="11" fill="none" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.5"/>`;
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<circle cx="22.5" cy="22.5" r="16.5" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>${inside}</svg>`);
}
const IMAGES = Object.fromEntries([BLUE, GRAY].flatMap((p) =>
  [[p, pieceImage(p, false)], [p | CAPTAIN, pieceImage(p, true)]]));

// ---- the game ------------------------------------------------------------

const game = {
  id: "blue-and-gray",
  title: "Blue and Gray",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: {
    wood: { name: "Wood", cellFill: () => "transparent" },
  },

  moveLabels: { pass: "Pass" },

  createBoard: cachedBoards(() => N, () => {
    const board = squareBoard({ cols: N, style: "points" });
    board.lines = [];   // boardDecor draws them in color
    return board;
  }),

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    for (let id = 0; id < 2 * N; id++) {
      cells[id] = BLUE;
      cells[SIZE - 1 - id] = GRAY;
    }
    for (const p of [BLUE, GRAY]) cells[PATHS[p][0]] |= CAPTAIN;
    const s = {
      board,
      cells,
      turn: BLUE,
      steps: { [BLUE]: 0, [GRAY]: 0 },   // how far each captain has come
      quiet: 0,         // plies since a capture or a captain's move
      seen: [],         // position keys since then
      moves: null,      // cached legal moves
      last: null,       // the last move, and the points it captured on
      captured: [],
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,     // "center", or an impasse: "repeated" or "quiet"
    };
    s.seen = [positionKey(s)];
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.winner === null ? movesFor(s) : [];
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: v & 3, image: IMAGES[v] }); });
    return out;
  },

  // The wooden board, the grid, the two paths and the center.
  boardDecor(board) {
    const at = (id) => [board.cells[id].x, board.cells[id].y];
    const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const half = board.unit / 2;
    const [x0, y0] = at(0), [x1, y1] = at(SIZE - 1);
    const [left, right, top, bottom] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    const segments = (pairs) => pairs.map(([a, b]) => [at(a), at(b)]);
    const path = (p) => ({
      segments: segments(PATHS[p].slice(1).map((id, i) => [PATHS[p][i], id])),
      stroke: PATH_COLORS[p],
      width: 0.1,
    });
    const [cx, cy] = at(CENTER), r = 0.24 * board.unit;
    return [
      { polygons: [box(left - half, top - half, right + half, bottom + half)], fill: WOOD.frame },
      { polygons: [box(left, top, right, bottom)], fill: WOOD.board },
      { segments: segments(GRID), stroke: WOOD.grid, width: 0.04 },
      path(BLUE),
      path(GRAY),
      {
        polygons: [Array.from({ length: 32 }, (_, i) => {
          const a = (i * Math.PI) / 16;
          return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
        })],
        fill: GOAL,
        stroke: "#6d1713",
        width: 0.03,
        tiles: true,
      },
    ];
  },

  // The points the last move left and passed, where it ended, and the points
  // it captured on.
  markers(s) {
    if (!s.last) return [];
    const to = s.last[s.last.length - 1];
    return [
      ...s.last.slice(0, -1).filter((id) => id !== to).map((id) => ({ id, kind: "dot" })),
      ...s.captured.map((id) => ({ id, kind: "ring", color: GOAL, size: 0.36 })),
      { id: to, kind: "ring", color: "#ffffff", size: 0.8 },
    ];
  },

  // "c2–c3", "c3×c5×e5", and "captain e1–d2".
  moveText(s, move) {
    if (move === "pass") return null;
    const names = move.map((id) => s.board.cells[id].tags.name);
    if (isCaptain(s.cells, move)) return `captain ${names.join("–")}`;
    return names.join(isJump(s.cells, move) ? "×" : "–");
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name, moves = movesFor(s);
    if (moves[0] === "pass") return `${name} cannot move and must pass.`;
    if (isJump(s.cells, moves[0])) return `${name} must capture.`;
    return `${name} to move.`;
  },

  scoreSummary(s, player) {
    const guards = s.cells.reduce((n, v) => n + (v === player), 0);
    const left = GOAL_STEP - s.steps[player];
    return {
      main: String(left),
      sub: `${guards} ${guards === 1 ? "guard" : "guards"}, steps to go`,
      title: `${PLAYERS[player].name}'s captain is ${left} ${left === 1 ? "step" : "steps"} from the center`,
    };
  },

  outcomeLines(s) {
    if (s.reason === "center") return [`${PLAYERS[s.winner].name}'s captain reached the center.`];
    const why = {
      repeated: "The same position came up a third time.",
      quiet: `Each player made ${QUIET_LIMIT / 2} moves without a capture or a captain's move.`,
    }[s.reason];
    return [why, s.winner
      ? `${PLAYERS[s.winner].name}'s captain is farther along its path.`
      : "Both captains are equally far along their paths."];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,   // evaluate follows captures itself
    order: (s, move) => (isCaptain(s.cells, move) ? 1 : isJump(s.cells, move) ? move.length : 0),
  },
};

export default game;

// For tests.
export const internals = { BLUE, GRAY, CAPTAIN, CENTER, PATHS, GRID, STEPS, JUMPS, QUIET_LIMIT, positionKey, evaluate };
