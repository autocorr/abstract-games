// Ataxx: Dave Crummack and Craig Galley's 1990 arcade game, as given in A New
// Book of Classic Board Games. Pure: no DOM.
//
// 7x7 board, with one of the book's 20 layouts of walls (the last has none),
// or one drawn at random by a chance ply before the first move. White starts
// in the top-left and bottom-right corners, Black in the other two, and
// White moves first.
//
// A move either extends (a new stone on an empty square one square away,
// orthogonally or diagonally, from a friendly stone: the move [to]) or jumps
// (a friendly stone moves to an empty square exactly two squares away,
// over anything: [from, to]). Then every enemy stone next to the square
// moved to turns to the mover's color. A player who cannot move passes.
//
// The game ends when the board is full, when a player has no stones, when
// a position (with the same player to move) comes up a third time, or when
// neither player can move. More stones wins; equal is a draw.

import { squareBoard } from "../../common/board/square.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";

const WHITE = 1, BLACK = 2, WALL = 3;
const N = 7;
const SIZE = N * N;

const PLAYERS = {
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
};

// The board in the book's cyan with gray walls, and a dark night version.
const colorSchemes = {
  day: { name: "Day", cellFill: () => "#1dbde6", wall: "#7d7d7d" },
  night: { name: "Night", cellFill: () => "#2c4a7c", wall: "#101a2e" },
};
const FLIPPED = "#ffe600";   // the ring on a stone that changed color

// The book's wall layouts, top row first ("#" a wall), in the order of its
// board page.
const LAYOUTS = [
  "....... ....... ...#... ..#.#.. ...#... ....... .......",
  "....... ....... ...#... ..###.. ...#... ....... .......",
  "..#.#.. ....... #..#..# ....... #..#..# ....... ..#.#..",
  "....... ....... ..#.#.. ....... ..#.#.. ....... .......",
  "....... .#...#. ..#.#.. ....... ..#.#.. .#...#. .......",
  "...#... ..#.#.. .#...#. #.....# .#...#. ..#.#.. ...#...",
  "....... ....... ..#.#.. ...#... ..#.#.. ....... .......",
  "...#... ....... ....... #.....# ....... ....... ...#...",
  "..#.#.. ....... #.#.#.# ....... #.#.#.# ....... ..#.#..",
  "...#... ...#... ....... ##...## ....... ...#... ...#...",
  "...#... ...#... ...#... ###.### ...#... ...#... ...#...",
  "..#.#.. ..#.#.. #.....# #..#..# #.....# ..#.#.. ..#.#..",
  "....... ..#.#.. .#...#. ....... .#...#. ..#.#.. .......",
  "...#... ....... .#...#. #.....# .#...#. ....... ...#...",
  "..###.. ....... ##.#.## #.....# ##.#.## ....... ..###..",
  "..#.#.. ....... ..#.#.. .#...#. ..#.#.. ....... ..#.#..",
  "..#.#.. .#...#. #.....# ....... #.....# .#...#. ..#.#..",
  "...#... ....... .##.##. ##...## .##.##. ....... ...#...",
  "....... ..#.#.. ##.#.## ...#... ##.#.## ..#.#.. .......",
  "....... ....... ....... ....... ....... ....... .......",
];

// Cell ids follow squareBoard: row 0 is the bottom rank, so the book's top
// row r is board row N - 1 - r.
const at = (col, row) => row * N + col;
const wallsOf = (layout) => {
  const out = [];
  layout.split(" ").forEach((line, r) => {
    [...line].forEach((ch, col) => { if (ch === "#") out.push(at(col, N - 1 - r)); });
  });
  return out;
};
const WALLS = LAYOUTS.map(wallsOf);

// The squares one and exactly two squares away (king distance) from each square.
const NEAR = [], FAR = [];
for (let id = 0; id < SIZE; id++) {
  const c = id % N, r = (id - c) / N, near = [], far = [];
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc < 0 || cc >= N || rr < 0 || rr >= N || (!dc && !dr)) continue;
      (Math.max(Math.abs(dc), Math.abs(dr)) === 1 ? near : far).push(at(cc, rr));
    }
  }
  NEAR.push(Int8Array.from(near));
  FAR.push(Int8Array.from(far));
}

const START = { [WHITE]: [at(0, N - 1), at(N - 1, 0)], [BLACK]: [at(N - 1, N - 1), at(0, 0)] };
const BOARD = "board:";
const BOARD_CHANCES = LAYOUTS.map((_, i) => ({ move: BOARD + (i + 1), p: 1 / LAYOUTS.length }));

const other = (p) => 3 - p;
const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// The moves of `player` on `cells`: extensions [to], then jumps [from, to].
function generateMoves(cells, player) {
  const out = [];
  for (let id = 0; id < SIZE; id++) {
    if (cells[id]) continue;
    const near = NEAR[id];
    for (let i = 0; i < near.length; i++) if (cells[near[i]] === player) { out.push([id]); break; }
  }
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const far = FAR[id];
    for (let i = 0; i < far.length; i++) if (!cells[far[i]]) out.push([id, far[i]]);
  }
  return out;
}

// Whether `player` has any move.
function canMove(cells, player) {
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const near = NEAR[id], far = FAR[id];
    for (let i = 0; i < near.length; i++) if (!cells[near[i]]) return true;
    for (let i = 0; i < far.length; i++) if (!cells[far[i]]) return true;
  }
  return false;
}

// The enemy stones next to `to` that a stone of `player` there flips.
function flipsAt(cells, to, player) {
  const out = [], near = NEAR[to], enemy = other(player);
  for (let i = 0; i < near.length; i++) if (cells[near[i]] === enemy) out.push(near[i]);
  return out;
}

function count(cells, player) {
  let n = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === player) n++;
  return n;
}

// Set up the walls and the four starting stones.
function lay(s, layout) {
  s.layout = layout;
  s.cells.fill(0);
  for (const id of WALLS[layout - 1]) s.cells[id] = WALL;
  for (const p of [WHITE, BLACK]) for (const id of START[p]) s.cells[id] = p;
  s.walls = WALLS[layout - 1].length;
  s.phase = "play";
  s.seen = [positionKey(s)];
  s.moves = generateMoves(s.cells, s.turn);
}

// After a move or pass: end the game, or list the next player's moves.
function settle(s) {
  const w = count(s.cells, WHITE), b = count(s.cells, BLACK);
  const key = positionKey(s);
  s.seen = [...s.seen, key];
  let reason = null;
  if (!w || !b) reason = "wiped";
  else if (w + b + s.walls === SIZE) reason = "full";
  else if (s.seen.filter((k) => k === key).length >= 3) reason = "repeated";
  else {
    s.moves = generateMoves(s.cells, s.turn);
    if (!s.moves.length) {
      if (canMove(s.cells, other(s.turn))) s.moves = ["pass"];
      else reason = "stuck";
    }
  }
  if (reason) {
    s.reason = reason;
    s.winner = w > b ? WHITE : b > w ? BLACK : 0;
    s.moves = [];
  }
}

function play(s, move) {
  const p = s.turn;
  if (move === "pass") {
    s.last = null;
    s.flipped = [];
    s.turn = other(p);
    settle(s);
    return { pass: true };
  }
  const to = move[move.length - 1];
  const flipped = flipsAt(s.cells, to, p);
  if (move.length === 2) s.cells[move[0]] = 0;
  s.cells[to] = p;
  for (const id of flipped) s.cells[id] = p;
  // An extension adds a stone for good, so no earlier position can recur.
  if (move.length === 1) s.seen = [];
  s.last = move;
  s.flipped = flipped;
  s.turn = other(p);
  settle(s);
  return { flipped };
}

// A playout move: mostly the extension or jump that gains the most stones
// (a jump gains one fewer, for the square it leaves), sometimes a random one.
function playoutMove(s, rng) {
  const moves = s.moves;
  if (moves[0] === "pass" || rng() < 0.2) return moves[Math.floor(rng() * moves.length)];
  let best = [], bestGain = -Infinity;
  for (const m of moves) {
    const gain = flipsAt(s.cells, m[m.length - 1], s.turn).length - (m.length - 1);
    if (gain > bestGain) { bestGain = gain; best = [m]; }
    else if (gain === bestGain) best.push(m);
  }
  return best[Math.floor(rng() * best.length)];
}

const PLAYOUT_LIMIT = 200;   // plies before a playout is scored by stones

function playout(s, rng) {
  if (s.phase === "setup") lay(s, 1 + Math.floor(rng() * LAYOUTS.length));
  for (let ply = 0; s.winner === null && ply < PLAYOUT_LIMIT; ply++) play(s, playoutMove(s, rng));
  if (s.winner !== null) return s.winner;
  const w = count(s.cells, WHITE), b = count(s.cells, BLACK);
  return w > b ? WHITE : b > w ? BLACK : 0;
}

const game = {
  id: "ataxx",
  title: "Ataxx",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    board: {
      label: "Board",
      choices: [{ value: "random", label: "Random" }, ...LAYOUTS.map((_, i) => ({
        value: i + 1, label: i === LAYOUTS.length - 1 ? `${i + 1} (no walls)` : String(i + 1),
      }))],
      default: "random",
    },
  },
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "7", () => squareBoard({ cols: N })),

  initialState(board, opts) {
    const s = {
      board,
      cells: new Uint8Array(SIZE),
      layout: null,       // the layout's number, 1-20
      walls: 0,
      phase: "setup",     // "setup" until the layout is drawn, then "play"
      turn: WHITE,
      moves: [],          // the legal moves for the player to move
      seen: [],           // position keys since the last extension, for repetition
      last: null,         // the last move
      flipped: [],        // the stones it flipped
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    if (opts.board !== "random") lay(s, Number(opts.board));
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.phase === "setup" ? CHANCE : s.turn;
  },

  currentPlayer(s) {
    return s.phase === "setup" ? null : s.turn;
  },

  chances(s) {
    return s.phase === "setup" ? BOARD_CHANCES : [];
  },

  legalMoves(s) {
    if (s.phase === "setup") return BOARD_CHANCES.map((o) => o.move);
    return s.moves;
  },

  applyMove(s, move) {
    if (s.phase === "setup") {
      lay(s, Number(move.slice(BOARD.length)));
      return null;
    }
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  moveLabels: { pass: "Pass" },

  // "Board 7" for the drawn layout; "c3" for an extension, "a1–c3" for a
  // jump, with "×b2" for each stone flipped.
  moveText(s, move) {
    if (s.phase === "setup") return `Board ${move.slice(BOARD.length)}`;
    if (move === "pass") return null;
    const name = (id) => s.board.cells[id].tags.name;
    const to = move[move.length - 1];
    return move.map(name).join("–") + flipsAt(s.cells, to, s.turn).map((id) => `×${name(id)}`).join("");
  },

  piecesOf(s, style, scheme) {
    const wall = (scheme || colorSchemes.day).wall;
    const out = [];
    s.cells.forEach((v, id) => {
      if (v === WALL) out.push({ id, player: null, fill: wall, tile: true });
      else if (v) out.push({ id, player: v, shadow: false });
    });
    return out;
  },

  markers(s) {
    const out = [];
    if (s.last) {
      if (s.last.length === 2) out.push({ id: s.last[0], kind: "dot" });
      out.push({ id: s.last[s.last.length - 1], kind: "ring" });
    }
    for (const id of s.flipped) out.push({ id, kind: "ring", color: FLIPPED });
    return out;
  },

  turnHint(s) {
    if (s.phase === "setup") return "Drawing a board.";
    if (s.moves[0] === "pass") return `${PLAYERS[s.turn].name} cannot move and must pass.`;
    return `${PLAYERS[s.turn].name} to move.`;
  },

  scoreSummary(s, player) {
    const n = count(s.cells, player);
    return { main: String(n), sub: n === 1 ? "stone" : "stones", title: "Most stones wins" };
  },

  outcomeLines(s) {
    const w = count(s.cells, WHITE), b = count(s.cells, BLACK);
    const reason = {
      wiped: `${PLAYERS[w ? BLACK : WHITE].name} has no stones left.`,
      full: "The board is full.",
      repeated: "The same position came up a third time.",
      stuck: "Neither player can move.",
    }[s.reason];
    return [reason, `White ${w}, Black ${b}.`].filter(Boolean);
  },

  playout,

  // Alpha-beta on the stone count.
  alphaBeta: {
    evaluate(s, p) {
      return 100 * (count(s.cells, p) - count(s.cells, other(p)));
    },
    key: positionKey,
    noisy: () => false,
    order(s, move) {
      if (move === "pass") return 0;
      return 2 * flipsAt(s.cells, move[move.length - 1], s.turn).length - (move.length - 1) * 3;
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, WALL, LAYOUTS, WALLS, generateMoves, flipsAt, positionKey };
