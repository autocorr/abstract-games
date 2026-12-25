// Santorini: Gordon Hamilton's game of climbing and building, without the
// god and hero powers, after the instructions of his 2007 edition (the
// first player places both workers, then the second). Pure: no DOM.
//
// On a 5 x 5 board each player has two workers. First White places both,
// then Black: [square] a ply, two plies in a row each. Then, on your turn,
//   move a worker to a neighboring square (king steps) that holds no worker
//     or dome, up at most one level or down any number, and
//   build with that worker on a square next to it that holds no worker or
//     dome: a tile, or on the third level a dome, which closes the square.
// So a turn is [from, to, build], where the square just left may be built
// on. Moving up to the third level wins at once: [from, to]. A player who
// cannot move loses. (A worker that moved can always build where it was.)
// Tiles and domes never run out: the 2007 instructions let finished towers
// be taken apart for more.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { towerImage, workerImage, RISE } from "./art.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;

const N = 5, SIZE = N * N;
const TOP = 3, DOME = 4;   // levels: 0 the bare board, 1 to 3 tiles, 4 domed
const WORKERS = 4;         // placed before the first turn

// The squares a king's step away.
const NEAR = Array.from({ length: SIZE }, (_, id) => {
  const c = id % N, r = Math.floor(id / N), out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc, rr = r + dr;
      if ((dc || dr) && cc >= 0 && cc < N && rr >= 0 && rr < N) out.push(rr * N + cc);
    }
  }
  return out;
});

const colorSchemes = {
  aegean: {
    name: "Aegean", cellFill: () => "#8ea9cb", selected: "#f2b705", built: "rgba(242, 183, 5, 0.6)",
    dark: { cellFill: () => "#4d6788" },
  },
  parchment: {
    name: "Parchment", cellFill: () => "#dccf9f", selected: "#e08a00", built: "rgba(224, 138, 0, 0.55)",
    dark: { cellFill: () => "#7a5848" },
  },
};

const placing = (s) => s.ply < WORKERS;
const open = (s, id) => !s.cells[id] && s.levels[id] < DOME;
const canEnter = (s, from, to) => open(s, to) && s.levels[to] <= s.levels[from] + 1;

function generateMoves(s) {
  const out = [];
  if (placing(s)) {
    for (let id = 0; id < SIZE; id++) if (!s.cells[id]) out.push([id]);
    return out;
  }
  for (let from = 0; from < SIZE; from++) {
    if (s.cells[from] !== s.turn) continue;
    for (const to of NEAR[from]) {
      if (!canEnter(s, from, to)) continue;
      if (s.levels[to] === TOP) { out.push([from, to]); continue; }
      for (const at of NEAR[to]) if (at === from || open(s, at)) out.push([from, to, at]);
    }
  }
  return out;
}

function canMove(s) {
  for (let from = 0; from < SIZE; from++) {
    if (s.cells[from] === s.turn && NEAR[from].some((to) => canEnter(s, from, to))) return true;
  }
  return false;
}

function play(s, move) {
  const p = s.turn;
  if (placing(s)) {
    s.cells[move[0]] = p;
    s.turn = s.ply < 1 || s.ply === 2 ? p : other(p);
  } else {
    const [from, to, at] = move;
    s.cells[from] = 0;
    s.cells[to] = p;
    if (at === undefined) { s.winner = p; s.reason = "climb"; }
    else s.levels[at]++;
    s.turn = other(p);
  }
  s.ply++;
  s.last = move;
  s.moves = null;
  if (s.winner === null && !placing(s) && !canMove(s)) { s.winner = other(s.turn); s.reason = "stuck"; }
  if (s.winner !== null) s.moves = [];
}

// ---- AI ----

const HEIGHT = [0, 100, 260, 260];   // a worker's standing, by its level
const STEP = [3, 10, 24];            // a square it may enter, by its level
const CENTER = Array.from({ length: SIZE }, (_, id) =>
  12 - 5 * Math.max(Math.abs((id % N) - 2), Math.abs(Math.floor(id / N) - 2)));

// The evaluation, for `player`: how high the workers stand, the squares
// they may step to (higher ones for more), and the third-level squares
// they may climb to, which win at once for the player to move and must
// all be stopped by a single build or move otherwise.
function evaluate(s, player) {
  const score = [0, 0, 0], wins = [0, 0, 0];
  for (let id = 0; id < SIZE; id++) {
    const q = s.cells[id];
    if (!q) continue;
    const h = s.levels[id];
    let v = HEIGHT[h] + CENTER[id];
    for (const to of NEAR[id]) {
      if (!canEnter(s, id, to)) continue;
      if (s.levels[to] === TOP) wins[q]++;
      else v += STEP[s.levels[to]];
    }
    score[q] += v;
  }
  const mover = s.turn, waiting = other(mover);
  let v = score[mover] - score[waiting] + 15;
  if (!placing(s)) {
    if (wins[mover]) v += 50000;
    else if (wins[waiting]) v -= wins[waiting] > 1 ? 1500 : 60;
  }
  return mover === player ? v : -v;
}

// The position as a string: a character a square, and whose ply it is.
function positionKey(s) {
  let key = String.fromCharCode(48 + s.turn + 4 * Math.min(s.ply, WORKERS));
  for (let id = 0; id < SIZE; id++) key += String.fromCharCode(48 + s.levels[id] + 5 * s.cells[id]);
  return key;
}

// Wins first, then climbing, then building within reach.
function moveOrder(s, move) {
  if (move.length === 1) return CENTER[move[0]];
  const [from, to, at] = move, up = s.levels[to];
  if (at === undefined) return 1000;
  const built = s.levels[at] + 1;
  let v = 20 * (up - s.levels[from]) + CENTER[to] / 4;
  if (built <= up + 1) v += 3 * built;
  // A dome matters when an enemy worker was about to climb there.
  if (built === DOME && NEAR[at].some((id) => s.cells[id] === other(s.turn) && s.levels[id] >= 2)) v += 100;
  return v;
}

// ---- display ----

const name = (s, id) => s.board.cells[id].tags.name;

// Towers and workers, back rows first; the worker on `held` outlined.
function pieces(levels, cells, held = -1, halo = null) {
  const out = [];
  for (let r = N - 1; r >= 0; r--) {
    for (let id = r * N; id < (r + 1) * N; id++) {
      const level = levels[id], p = cells[id];
      if (level) {
        out.push({ id, player: null, fill: "#ffffff", mark: "#0e0f13", image: towerImage(level), ...(level < DOME ? { label: String(level) } : {}) });
      }
      if (p) {
        out.push({
          id, player: p, image: workerImage(p, { shadow: id !== held }), offset: [0, -RISE * level],
          ...(id === held ? { halo } : {}),
        });
      }
    }
  }
  return out;
}

// The board after a turn's move, before its build.
function moved(s, from, to) {
  const cells = s.cells.slice();
  cells[to] = cells[from];
  cells[from] = 0;
  return cells;
}

const game = {
  id: "santorini",
  title: "Santorini",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,
  options: {},
  pieceLabels: "Tower heights",
  pieceLabelsDefault: "off",

  createBoard: cachedBoards(() => "", () => squareBoard({ cols: N, adjacency: "king" })),

  initialState(board) {
    return {
      board,
      levels: new Uint8Array(SIZE),   // 0 to 3 tiles, 4 domed
      cells: new Uint8Array(SIZE),    // the worker on each square, by player
      turn: WHITE,
      ply: 0,
      moves: null,     // the legal moves, listed when asked for
      last: null,
      winner: null,
      reason: null,    // "climb" or "stuck"
    };
  },

  clone: (s) => ({ ...s, levels: s.levels.slice(), cells: s.cells.slice() }),
  toMove: (s) => s.turn,
  legalMoves: (s) => (s.moves ||= generateMoves(s)),
  applyMove: play,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  // "b2" places a worker; "b2–c3 +d4" moves one, then builds on d4.
  moveText(s, move) {
    const [from, to, at] = move.map((id) => name(s, id));
    if (!to) return from;
    return `${from}–${to}${at ? ` +${at}` : ""}`;
  },

  piecesOf: (s) => pieces(s.levels, s.cells),

  // The worker chosen is outlined, and stands where it moves to while its
  // build is chosen.
  selectionPieces(s, selection, style, scheme) {
    if (placing(s)) return null;
    const [from, to] = selection;
    const cells = to === undefined ? s.cells : moved(s, from, to);
    return pieces(s.levels, cells, to ?? from, (scheme || colorSchemes.aegean).selected);
  },

  // The worker moves, then the tile appears.
  animate(before, move) {
    if (move.length < 3) return [];
    const [from, to] = move;
    const frame = { state: { ...before, cells: moved(before, from, to) }, markers: [{ id: from, kind: "tint" }, { id: to, kind: "tint" }] };
    return [frame, frame];
  },

  // The last move's squares tinted, and the square built on in another color.
  markers(s, move, info, style, scheme) {
    const [from, to, at] = s.last;
    const out = [from, to].filter((id) => id !== undefined && id !== at).map((id) => ({ id, kind: "tint" }));
    if (at !== undefined) out.push({ id: at, kind: "tint", color: (scheme || colorSchemes.aegean).built });
    return out;
  },

  turnHint(s) {
    const who = PLAYERS[s.turn].name;
    if (placing(s)) return `${who}: place your ${s.ply % 2 ? "second" : "first"} worker.`;
    return `${who}: move a worker, then build next to it.`;
  },

  outcomeLines(s) {
    if (s.reason === "climb") return [`${PLAYERS[s.winner].name} climbed to the third level.`];
    return [`${PLAYERS[other(s.winner)].name} cannot move.`];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,
    order: moveOrder,
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, NEAR, WORKERS, evaluate };
