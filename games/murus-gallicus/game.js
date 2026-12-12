// Murus Gallicus: Phil Leduc's 2009 game of stone walls, in its basic form
// (no catapults), as igGameCenter gives it. Pure: no DOM.
//
// 8x7 board. Each side starts with eight towers (two stones stacked) on its
// first row: the Romans (light, moving first) on row 1, the Gauls (dark) on
// row 7. A single stone is a wall; walls never move.
//
// On your turn, either
//   distribute a tower ([from, to]): its two stones go to the two nearest
//     squares in one of the eight directions, to the second of which is
//     `to`; each must be empty (it gets a wall) or hold a friendly wall (it
//     becomes a tower), or
//   sacrifice ([from, wall]): a tower's top stone is removed, and with it an
//     adjacent enemy wall `wall`; the tower becomes a wall.
// You win when one of your stones reaches the far row, or when your
// opponent has no move. A position (with the same player to move) coming
// up a third time since the last sacrifice is a draw; the source gives no
// rule for repeated positions.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const ROMANS = 1, GAULS = 2;
const COLS = 8, ROWS = 7;
const SIZE = COLS * ROWS;

const PLAYERS = {
  [ROMANS]: { ...WHITE_PLAYER, name: "Romans" },
  [GAULS]: { ...BLACK_PLAYER, name: "Gauls" },
};

// Parchment, and terracotta with the dark theme. removed: the dashed outline
// left where a sacrifice removed a wall.
const colorSchemes = {
  parchment: {
    name: "Parchment", cellFill: () => "#f1ebcf", removed: "#6b6a66",
    dark: { cellFill: () => "#7a5848", removed: "#d6c3b8" },
  },
};

// Square contents: 0 empty, else a wall or tower of a player.
const WALL = { [ROMANS]: 1, [GAULS]: 3 };
const TOWER = { [ROMANS]: 2, [GAULS]: 4 };
const OWNER = [0, ROMANS, ROMANS, GAULS, GAULS];
const HEIGHT = [0, 1, 2, 1, 2];

// A stack of `n` coins of `player`, as an image a cell wide (100 units):
// each coin a light top face over a rim, on a soft shadow.
const COIN_FACE = { [ROMANS]: "#f2f2f0", [GAULS]: "#202329" };
const COIN_RIM = { [ROMANS]: "#d9d4c4", [GAULS]: "#5c5a55" };
function coinStack(player, n) {
  const rx = 38, ry = 21, h = 14, base = 50 + (n * h) / 2;
  let coins = "";
  for (let i = 0; i < n; i++) {
    const y = base - i * h;
    coins += `<path d="M${50 - rx} ${y - h}V${y}A${rx} ${ry} 0 0 0 ${50 + rx} ${y}V${y - h}" fill="${COIN_RIM[player]}"/>` +
      `<ellipse cx="50" cy="${y - h}" rx="${rx}" ry="${ry}" fill="${COIN_FACE[player]}"/>`;
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.5"/></filter>` +
    `<ellipse cx="53" cy="${base + 4}" rx="${rx}" ry="${ry}" fill="#000" opacity="0.3" filter="url(#b)"/>` +
    `<g stroke="#0e0f13" stroke-width="3" stroke-linejoin="round">${coins}</g></svg>`);
}
const COINS = [null, coinStack(ROMANS, 1), coinStack(ROMANS, 2), coinStack(GAULS, 1), coinStack(GAULS, 2)];

// The dashed outline of one coin, in `color`, left where a sacrifice
// removed a wall.
const removedImage = (color) => svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
  `<g fill="none" stroke="${color}" stroke-width="2.5" stroke-dasharray="5 4">` +
  `<path d="M12 43V57A38 21 0 0 0 88 57V43"/><ellipse cx="50" cy="43" rx="38" ry="21"/></g></svg>`);
const REMOVED = {};
for (const scheme of [colorSchemes.parchment, colorSchemes.parchment.dark]) REMOVED[scheme.removed] = removedImage(scheme.removed);

// Each side's home and goal rows (board row 0 is row 1, at the bottom).
const HOME = { [ROMANS]: 0, [GAULS]: ROWS - 1 };
const GOAL = { [ROMANS]: ROWS - 1, [GAULS]: 0 };

const at = (col, row) => row * COLS + col;
const rowOf = (id) => Math.floor(id / COLS);

// NEAR[id * 8 + d] and FAR[id * 8 + d]: the squares one and two steps from
// `id` in direction d (-1 off the board).
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const NEAR = new Int8Array(SIZE * 8), FAR = new Int8Array(SIZE * 8);
for (let id = 0; id < SIZE; id++) {
  const c = id % COLS, r = rowOf(id);
  DIRS.forEach(([dc, dr], d) => {
    const on = (k) => c + k * dc >= 0 && c + k * dc < COLS && r + k * dr >= 0 && r + k * dr < ROWS;
    NEAR[id * 8 + d] = on(1) ? at(c + dc, r + dr) : -1;
    FAR[id * 8 + d] = on(2) ? at(c + 2 * dc, r + 2 * dr) : -1;
  });
}

const other = (p) => 3 - p;
const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// Whether a stone of `player` may go to a square holding `v`.
const opensTo = (v, player) => v === 0 || v === WALL[player];

// The moves of `player`: distributions [from, to] and sacrifices
// [from, wall], tower by tower.
function generateMoves(cells, player) {
  const out = [], tower = TOWER[player], enemyWall = WALL[other(player)];
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== tower) continue;
    for (let d = 0; d < 8; d++) {
      const near = NEAR[id * 8 + d];
      if (near < 0) continue;
      if (cells[near] === enemyWall) { out.push([id, near]); continue; }
      const far = FAR[id * 8 + d];
      if (far >= 0 && opensTo(cells[near], player) && opensTo(cells[far], player)) out.push([id, far]);
    }
  }
  return out;
}

// A move is a sacrifice when its two squares are neighbors.
const isSacrifice = (move) => {
  const [a, b] = move;
  return Math.abs((a % COLS) - (b % COLS)) <= 1 && Math.abs(rowOf(a) - rowOf(b)) <= 1;
};

// The square between a tower and the far square of its distribution.
const between = (from, to) => at(((from % COLS) + (to % COLS)) / 2, (rowOf(from) + rowOf(to)) / 2);

// Whether a tower of `player` on `id` can distribute a stone onto the goal
// row now (from the row before it, straight or diagonally forward, onto
// open squares).
function threatens(cells, id, player) {
  const dirs = player === ROMANS ? [1, 2, 3] : [5, 6, 7];
  for (const d of dirs) {
    const near = NEAR[id * 8 + d], far = FAR[id * 8 + d];
    if (far >= 0 && rowOf(far) === GOAL[player] && opensTo(cells[near], player) && opensTo(cells[far], player)) return true;
  }
  return false;
}

// After a move: end the game, or list the next player's moves.
function settle(s, mover, reached) {
  let reason = null;
  const key = positionKey(s);
  s.seen = [...s.seen, key];
  if (reached) reason = "breakthrough";
  else if (s.seen.filter((k) => k === key).length >= 3) reason = "repeated";
  else {
    s.moves = generateMoves(s.cells, s.turn);
    if (!s.moves.length) reason = "stuck";
  }
  if (reason) {
    s.reason = reason;
    s.winner = reason === "repeated" ? 0 : mover;
    s.moves = [];
  }
}

function play(s, move) {
  const p = s.turn, [from, to] = move;
  const sacrifice = isSacrifice(move);
  let reached = false;
  if (sacrifice) {
    s.cells[from] = WALL[p];
    s.cells[to] = 0;
    s.seen = [];   // stones never return, so no earlier position can recur
  } else {
    const near = between(from, to);
    s.cells[from] = 0;
    for (const id of [near, to]) {
      s.cells[id] = s.cells[id] ? TOWER[p] : WALL[p];
      if (rowOf(id) === GOAL[p]) reached = true;
    }
  }
  s.last = move;
  s.sacrifice = sacrifice;
  s.turn = other(p);
  settle(s, p, reached);
  return { sacrifice };
}

// The AI's evaluation, for `player`: stones, more for towers (the only
// pieces that act) and for advancing, and much more for a tower that can
// break through next move.
function evaluate(s, player) {
  let score = 0;
  const cells = s.cells;
  for (let id = 0; id < SIZE; id++) {
    const v = cells[id];
    if (!v) continue;
    const p = OWNER[v];
    const advance = Math.abs(rowOf(id) - HOME[p]);
    let value = 100 * HEIGHT[v] + 6 * advance * HEIGHT[v];
    if (HEIGHT[v] === 2) {
      value += 20;
      if (threatens(cells, id, p)) value += p === s.turn ? 5000 : 250;
    }
    score += p === player ? value : -value;
  }
  return score;
}

const game = {
  id: "murus-gallicus",
  title: "Murus Gallicus",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "8x7", () => squareBoard({ cols: COLS, rows: ROWS })),

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    for (let c = 0; c < COLS; c++) {
      cells[at(c, HOME[ROMANS])] = TOWER[ROMANS];
      cells[at(c, HOME[GAULS])] = TOWER[GAULS];
    }
    const s = {
      board,
      cells,
      turn: ROMANS,
      moves: [],          // the legal moves for the player to move
      seen: [],           // position keys since the last sacrifice, for repetition
      last: null,         // the last move
      sacrifice: false,   // whether it was a sacrifice
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    s.moves = generateMoves(cells, ROMANS);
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

  // "c1–c3" for a distribution, "d4×e5" for a sacrifice.
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    return name(move[0]) + (isSacrifice(move) ? "×" : "–") + name(move[1]);
  },

  // A wall is one coin and a tower two, stacked, seen from a low angle.
  // A sacrifice also leaves the dashed outline of the wall it removed.
  piecesOf(s, style, scheme) {
    const out = [];
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: OWNER[v], image: COINS[v] }); });
    if (s.sacrifice) out.push({ id: s.last[1], player: null, fill: "none", image: REMOVED[(scheme || colorSchemes.parchment).removed] });
    return out;
  },

  // The last move's squares tinted: where the tower stood and where its
  // stones went, or the sacrificing tower (piecesOf outlines the wall it
  // removed).
  markers(s) {
    if (!s.last) return [];
    const [from, to] = s.last;
    if (s.sacrifice) return [{ id: from, kind: "tint" }];
    return [from, between(from, to), to].map((id) => ({ id, kind: "tint" }));
  },

  turnHint(s) {
    return `${PLAYERS[s.turn].name} to move.`;
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name, loser = PLAYERS[other(s.winner)]?.name;
    return [{
      breakthrough: `The ${winner} reached the far row.`,
      stuck: `The ${loser} cannot move.`,
      repeated: "The same position came up a third time.",
    }[s.reason]].filter(Boolean);
  },

  // Alpha-beta on stones, advance and breakthrough threats; sacrifices
  // are searched on in the quiescence search.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s, move) => isSacrifice(move),
    order(s, move) {
      const [from, to] = move;
      if (isSacrifice(move)) return 50;
      const p = s.turn;
      if (rowOf(to) === GOAL[p]) return 100;
      return Math.abs(rowOf(to) - rowOf(from)) * (Math.sign(GOAL[p] - HOME[p]) === Math.sign(rowOf(to) - rowOf(from)) ? 2 : -1);
    },
  },
};

export default game;

// For tests.
export const internals = { ROMANS, GAULS, WALL, TOWER, generateMoves, positionKey, isSacrifice, between, evaluate };
