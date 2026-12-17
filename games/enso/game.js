// Enso: Dieter Stein's 2025 game of isolating a stone, as Kanare Abstract's
// rulebook gives it. Pure: no DOM.
//
// 6x6 board. Each player has 16 stones: Black the top-left block (a6-c6,
// a5-c5, a4-b4) and the bottom-right one (d2-f2, d1-f1, e3-f3), White the
// other two corners. Black moves first.
//
// "Adjacent" means in any of the eight directions. A move [from, to] slides
// one of your stones any distance in a straight line, orthogonally or
// diagonally, over empty squares; what it may do depends on its neighbors
// before the move:
//   - next to an enemy stone: it must capture, ending its slide on an enemy
//     stone, which is removed (as a chess queen captures);
//   - next to friendly stones only: it may not capture, and must end on a
//     square next to an enemy stone or next to no stone at all (its own
//     square, just left, counts as empty);
//   - next to no stone: it cannot move.
// A stone next to an enemy always has a capture (the enemy next to it).
//
// An Enso stone is one with eight empty squares around it, so only on the
// inner 4x4. After a move, a player with an Enso stone wins, and if both
// have one, the mover wins. A player who cannot move loses.
//
// The game always ends, so it needs no rule for repeated positions. A
// move that captures nothing leaves no stone of its own next to an enemy
// stone, so it never lowers the number of touching enemy pairs. If it keeps
// that number, it ends next to no stone (on the edge, or it wins), and
// nothing has since landed next to the stones that were already alone, so
// one more stone is alone. Each move therefore makes one of (captures,
// touching enemy pairs, lone stones) grow and none of the earlier ones fall.

import { squareBoard } from "../../common/board/square.js";
import { extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const N = 6, SIZE = N * N;

// The board as the rulebook draws it: green squares parted by white lines
// on a pale frame, the outer ring light and the inner 4x4, where an Enso
// stone can stand, darker; flat stones with no shadow.
const colorSchemes = {
  green: { name: "Green", cellFill: (cell) => (INNER[cell.id] ? "#a3cbac" : "#d0e5d4") },
};
const FRAME = "#f2efe4", LINE = "#ffffff";
const MARGIN = 0.22;   // the frame's width beyond the squares, in squares
const FRAME_POLY = [[-0.5 - MARGIN, -0.5 - MARGIN], [N - 0.5 + MARGIN, -0.5 - MARGIN],
  [N - 0.5 + MARGIN, N - 0.5 + MARGIN], [-0.5 - MARGIN, N - 0.5 + MARGIN]];
// The lines between and around the squares (x, y run 0 to N - 1 on the board).
const GRID = [];
for (let k = 0; k <= N; k++) {
  GRID.push([[k - 0.5, -0.5], [k - 0.5, N - 0.5]], [[-0.5, k - 0.5], [N - 0.5, k - 0.5]]);
}
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured stone's square

// The winner's Enso stone: the usual flat disc (as an image a cell wide, a
// 45-unit square) with a gold star on it, as Turkish Checkers crowns a king.
const GOLD = "#d4a017";
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 4.8 : 11.3;
  return `${(22.5 + r * Math.cos(a)).toFixed(2)},${(23 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
const starred = (player) => svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
  `<circle cx="22.5" cy="22.5" r="18.9" fill="${PLAYERS[player].fill}" stroke="#0e0f13" stroke-width="1.35"/>` +
  `<polygon points="${STAR}" fill="${GOLD}" stroke="${GOLD}" stroke-width="1.1" stroke-linejoin="round"/></svg>`);
const ENSO_IMAGES = { [BLACK]: starred(BLACK), [WHITE]: starred(WHITE) };

const other = (p) => 3 - p;
const col = (id) => id % N, row = (id) => (id / N) | 0;
const at = (c, r) => r * N + c;

// Directions 0 E, 1 NE, 2 N, 3 NW, 4 W, 5 SW, 6 S, 7 SE.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// step[id * 8 + d]: the square one step from id in direction d, -1 off the board.
const step = new Int8Array(SIZE * 8);
for (let id = 0; id < SIZE; id++) {
  DIRS.forEach(([dc, dr], d) => {
    const c = col(id) + dc, r = row(id) + dr;
    step[id * 8 + d] = c >= 0 && c < N && r >= 0 && r < N ? at(c, r) : -1;
  });
}
const INNER = Uint8Array.from({ length: SIZE }, (_, id) =>
  col(id) > 0 && col(id) < N - 1 && row(id) > 0 && row(id) < N - 1 ? 1 : 0);
const INNER_IDS = [...INNER.keys()].filter((id) => INNER[id]);

// The setup, top row first ("B" black, "W" white).
const SETUP = ["BBBWWW", "BBBWWW", "BB..WW", "WW..BB", "WWWBBB", "WWWBBB"];

// The colors next to `id`, as bits: 1 << BLACK, 1 << WHITE.
function around(cells, id) {
  let bits = 0;
  for (let d = 0, base = id * 8; d < 8; d++) {
    const n = step[base + d];
    if (n >= 0) bits |= 1 << cells[n];
  }
  return bits & ~1;
}

// Calls visit(from, to) for each move of `player`; stops when it returns
// true. `cells` is restored before returning.
function eachMove(cells, player, visit) {
  const enemy = other(player), enemyBit = 1 << enemy;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    const bits = around(cells, id);
    if (!bits) continue;
    if (bits & enemyBit) {
      for (let d = 0; d < 8; d++) {
        let t = step[id * 8 + d];
        while (t >= 0 && !cells[t]) t = step[t * 8 + d];
        if (t >= 0 && cells[t] === enemy && visit(id, t)) return;
      }
      continue;
    }
    cells[id] = 0;
    for (let d = 0; d < 8; d++) {
      for (let t = step[id * 8 + d]; t >= 0 && !cells[t]; t = step[t * 8 + d]) {
        const b = around(cells, t);
        if ((!b || b & enemyBit) && visit(id, t)) { cells[id] = player; return; }
      }
    }
    cells[id] = player;
  }
}

function movesOf(cells, player) {
  const out = [];
  eachMove(cells, player, (a, b) => { out.push([a, b]); });
  return out;
}

// `player`'s Enso stones.
function ensoStones(cells, player) {
  return INNER_IDS.filter((id) => cells[id] === player && !around(cells, id));
}

function hasEnso(cells, player) {
  for (const id of INNER_IDS) if (cells[id] === player && !around(cells, id)) return true;
  return false;
}

// After a move by `mover`: end the game, or list the next player's moves.
function settle(s, mover) {
  const p = s.turn;
  let reason = null, winner = null;
  if (hasEnso(s.cells, mover)) { reason = "enso"; winner = mover; }
  else if (hasEnso(s.cells, p)) { reason = "enso"; winner = p; }
  else {
    s.moves = movesOf(s.cells, p);
    if (!s.moves.length) { reason = "stuck"; winner = mover; }
  }
  if (reason) {
    s.reason = reason;
    s.winner = winner;
    s.moves = [];
  }
}

function play(s, [from, to]) {
  const p = s.turn;
  const captured = s.cells[to] !== 0;
  s.cells[to] = p;
  s.cells[from] = 0;
  s.last = [from, to];
  s.captured = captured;
  s.turn = other(p);
  settle(s, p);
  return { captured };
}

// Rollouts: take a move that makes an Enso stone for the mover, else avoid
// those that make one for the opponent; at random otherwise.
function playout(s, rng) {
  const cells = s.cells, from = [], to = [];
  while (s.winner === null) {
    const p = s.turn, enemy = other(p);
    from.length = to.length = 0;
    eachMove(cells, p, (a, b) => { from.push(a); to.push(b); });
    const safe = [];
    let win = -1;
    for (let i = 0; i < from.length && win < 0; i++) {
      const a = from[i], b = to[i], was = cells[b];
      cells[b] = p; cells[a] = 0;
      if (hasEnso(cells, p)) win = i;
      else if (!hasEnso(cells, enemy)) safe.push(i);
      cells[a] = p; cells[b] = was;
    }
    const i = win >= 0 ? win : safe.length ? safe[Math.floor(rng() * safe.length)] : Math.floor(rng() * from.length);
    if (win >= 0 || !safe.length) { play(s, [from[i], to[i]]); break; }
    // A quiet move: play() less the bookkeeping, then settle only if the
    // opponent may be stuck.
    cells[to[i]] = p; cells[from[i]] = 0;
    s.turn = enemy;
    let any = false;
    eachMove(cells, enemy, () => (any = true));
    if (!any) { s.last = [from[i], to[i]]; settle(s, p); }
  }
  return s.winner;
}

const name = (p) => PLAYERS[p].name;

const game = {
  id: "enso",
  title: "Enso",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "6", () => extendView(squareBoard({ cols: N }), FRAME_POLY)),

  // The pale frame under the squares, and white lines over their outlines.
  boardDecor() {
    return [
      { polygons: [FRAME_POLY], fill: FRAME },
      { segments: GRID, stroke: LINE, width: 0.06 },
    ];
  },

  // Flat stones; at the end, the winner's Enso stones carry a gold star.
  piecesOf(s) {
    const enso = s.reason === "enso" ? new Set(ensoStones(s.cells, s.winner)) : null;
    const out = [];
    s.cells.forEach((v, id) => {
      if (!v) return;
      out.push(enso?.has(id) ? { id, player: v, image: ENSO_IMAGES[v] } : { id, player: v, shadow: false });
    });
    return out;
  },

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    SETUP.forEach((line, i) => {
      [...line].forEach((ch, c) => {
        if (ch !== ".") cells[at(c, N - 1 - i)] = ch === "B" ? BLACK : WHITE;
      });
    });
    const s = {
      board,
      cells,
      turn: BLACK,
      moves: [],          // the legal moves for the player to move
      last: null,         // the last move
      captured: false,    // whether it captured
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,       // "enso" or "stuck"
    };
    s.moves = movesOf(cells, BLACK);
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

  // "b4–d4" for a move, "c3×c6" for a capture.
  moveText(s, move, info) {
    const n = (id) => s.board.cells[id].tags.name;
    return `${n(move[0])}${info?.captured ? "×" : "–"}${n(move[1])}`;
  },

  // The last move's squares tinted, the destination red after a capture.
  markers(s) {
    const out = [];
    if (s.last) {
      out.push({ id: s.last[0], kind: "tint" });
      out.push(s.captured ? { id: s.last[1], kind: "tint", color: CAPTURED } : { id: s.last[1], kind: "tint" });
    }
    return out;
  },

  turnHint(s) {
    return `${name(s.turn)} to move.`;
  },

  scoreSummary(s, player) {
    let stones = 0;
    for (const v of s.cells) if (v === player) stones++;
    return {
      main: String(stones),
      sub: stones === 1 ? "stone" : "stones",
      title: `${name(player)} has ${stones} ${stones === 1 ? "stone" : "stones"}`,
    };
  },

  outcomeLines(s) {
    return [{
      enso: `${name(s.winner)} has a stone with eight empty squares around it.`,
      stuck: `${name(other(s.winner))} cannot move.`,
    }[s.reason]].filter(Boolean);
  },

  playout,

  // An immediate win, when there is one; MCTS may pass it over for another
  // move its playouts also favor.
  aiMove(s) {
    const p = s.turn;
    for (const move of s.moves) {
      const t = game.clone(s);
      play(t, move);
      if (t.winner === p) return move;
    }
    return null;
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, movesOf, hasEnso, ensoStones, around };
