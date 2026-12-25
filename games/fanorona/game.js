// Fanorona, the traditional game of Madagascar, after Wikipedia,
// boardspace.net and, under the name Fandango, The Book of Classic Board
// Games (Klutz Press, 1991). Pure: no DOM.
//
// Played on the points of a 9 x 5 grid (Fanoron-Tsivy) or 5 x 5 (Fanoron-
// Dimy). Rows and columns are lines, and so are the diagonals through every
// other point, the corners and the center among them. Each side fills its two
// rows and half of the middle row, leaving only the center empty. White moves
// first. (The sources give the 9 x 5 setup; the 5 x 5 one follows its pattern.)
//
// A piece moves one point along a line to an empty point. It captures by
// approach, when the next point ahead holds an enemy piece, or by withdrawal,
// when the point behind where it started does: that piece and all the enemy
// pieces unbroken beyond it on the line of movement are taken. If a move does
// both, the player chooses one.
//
// Capturing is compulsory, before any other move. The piece may then go on
// capturing, but it may not return to a point it has been on this turn, nor
// move twice running in the same direction. By Wikipedia and boardspace going
// on is optional; by Klutz it is compulsory, which is an option here.
//
// You win by capturing every enemy piece. The sources don't say what a player
// with no move does (here they pass; both can't be stuck, as some piece always
// borders an empty point) nor define a draw (here a position's third
// occurrence, or 50 moves by each side without a capture).
//
// Swap (pie rule, common/swap.js, optional, off by default): the first player plays
// White's, Black's and White's opening turns, then the second player (Black)
// may swap. Swapping turns the board half round and exchanges its colors, so
// that the players keep their colors and sides, and White moves next. The AI
// handles the offer in opening.js.
//
// Each step of a turn is a ply: [from, to], or [from, to, taken] where both
// captures are possible, `taken` being the nearest piece of the line to
// capture. "stop" ends a turn that could go on; "pass" is for having no move.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { mcts } from "../../common/ai/mcts.js";
import { withSwap, swapStones, SWAP } from "../../common/swap.js";
import { openingMove } from "./opening.js";

const WHITE = 1, BLACK = 2;
const ROWS = 5;
const QUIET_LIMIT = 100;   // plies without a capture
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const TRAIL = "#2f7d4f", TAKEN = "#c8322b";

const OFFER_TURNS = 3;     // turns the first player plays before the swap
const PIECE_SIZE = 0.74;    // small enough to show the lines between pieces

const other = (p) => 3 - p;
const piece = (id, player) => ({ id, player, size: PIECE_SIZE });

// ---- the board -----------------------------------------------------------

// board.lineStep[id * 8 + d]: the point one step along a line from id in
// direction d (as board.dirs, the opposite of d being d ^ 4), or -1.
const createBoard = cachedBoards(({ cols }) => cols, ({ cols }) => {
  const board = squareBoard({ cols, rows: ROWS, style: "points" });
  board.lineStep = new Int8Array(board.cells.length * 8).fill(-1);
  for (const { id, x, y, tags } of board.cells) {
    for (let d = 0; d < 8; d++) {
      if (d % 2 && !tags.dark) continue;   // no diagonals through this point
      const to = board.step(id, d);
      board.lineStep[id * 8 + d] = to;
      if (to >= 0 && (d === 1 || d === 3)) board.lines.push([x, y, board.cells[to].x, board.cells[to].y]);
    }
  }
  // What a piece's place is worth to the AI (see evaluate).
  board.placeValue = board.cells.map(({ coord: { col, row }, tags }) =>
    (tags.dark ? 8 : 0) - 2 * Math.max(Math.abs(col - (cols - 1) / 2) / 2, Math.abs(row - 2)));
  return board;
});

// ---- moves ---------------------------------------------------------------

const directionOf = (board, from, to) => {
  for (let d = 0; d < 8; d++) if (board.lineStep[from * 8 + d] === to) return d;
  return -1;
};

// The nearest piece a step takes by approach and by withdrawal, -1 for none.
function targets(board, cells, from, to, d, enemy) {
  const ahead = board.lineStep[to * 8 + d], behind = board.lineStep[from * 8 + (d ^ 4)];
  return [ahead >= 0 && cells[ahead] === enemy ? ahead : -1, behind >= 0 && cells[behind] === enemy ? behind : -1];
}

// Add the capturing steps of the piece on `from` to `out`.
function captureSteps(s, from, out) {
  const { board, cells, turn, chain } = s;
  for (let d = 0; d < 8; d++) {
    const to = board.lineStep[from * 8 + d];
    if (to < 0 || cells[to]) continue;
    if (chain && (d === chain.dir || s.trail.includes(to))) continue;
    const [ahead, behind] = targets(board, cells, from, to, d, other(turn));
    if (ahead >= 0 && behind >= 0) out.push([from, to, ahead], [from, to, behind]);
    else if (ahead >= 0 || behind >= 0) out.push([from, to]);
  }
  return out;
}

function movesFor(s) {
  if (s.moves) return s.moves;
  const { board, cells, turn, chain } = s;
  const out = [];
  if (chain) {
    captureSteps(s, chain.at, out);
    if (!s.compulsory) out.push("stop");
  } else {
    for (let id = 0; id < cells.length; id++) if (cells[id] === turn) captureSteps(s, id, out);
    if (!out.length) {
      for (let id = 0; id < cells.length; id++) {
        if (cells[id] !== turn) continue;
        for (let d = 0; d < 8; d++) {
          const to = board.lineStep[id * 8 + d];
          if (to >= 0 && !cells[to]) out.push([id, to]);
        }
      }
    }
    if (!out.length) out.push("pass");
  }
  s.moves = out;
  return out;
}

// What a step captures: { kind: "A" | "W" | "", taken: [ids] }.
function captureOf(s, move) {
  const { board, cells, turn } = s;
  const [from, to, choice] = move, enemy = other(turn);
  const d = directionOf(board, from, to);
  const [ahead, behind] = targets(board, cells, from, to, d, enemy);
  const first = choice ?? (ahead >= 0 ? ahead : behind);
  const taken = [];
  if (first < 0) return { kind: "", taken, dir: d };
  const approach = first === ahead, along = approach ? d : d ^ 4;
  for (let id = first; id >= 0 && cells[id] === enemy; id = board.lineStep[id * 8 + along]) taken.push(id);
  return { kind: approach ? "A" : "W", taken, dir: d };
}

// The position as a short string: ten points to a character, in base 3.
function positionKey(s) {
  const { cells } = s;
  let key = "", packed = s.turn;
  for (let id = 0; id < cells.length; id++) {
    packed = packed * 3 + cells[id];
    if (id % 10 === 8) {
      key += String.fromCharCode(packed);
      packed = 0;
    }
  }
  return key + String.fromCharCode(packed);
}

// s.seen is a linked list, so that the search can add to it without copying.
function occurrences(seen, key) {
  let n = 0;
  for (let at = seen; at; at = at.before) if (at.key === key) n++;
  return n;
}

function endTurn(s) {
  s.chain = null;
  s.moves = null;
  s.turn = other(s.turn);
  s.turns++;
  const key = positionKey(s);
  s.seen = { key, before: s.seen };
  if (s.quiet >= 8 && occurrences(s.seen, key) >= 3) s.reason = "repeated";
  else if (s.quiet >= QUIET_LIMIT) s.reason = "quiet";
  if (s.reason) s.winner = 0;
}

function play(s, move) {
  if (move === "stop") {
    endTurn(s);
    return { taken: [] };
  }
  if (!s.chain) {
    s.trail = [];
    s.taken = [];
  }
  if (move === "pass") {
    s.quiet++;
    endTurn(s);
    return { taken: [] };
  }
  const { cells, turn: p } = s;
  const [from, to] = move;
  const { taken, dir } = captureOf(s, move);
  for (const id of taken) cells[id] = 0;
  cells[from] = 0;
  cells[to] = p;
  s.trail = s.trail.length ? [...s.trail, to] : [from, to];
  s.taken = [...s.taken, ...taken];
  s.moves = null;
  if (!taken.length) {
    s.quiet++;
    endTurn(s);
    return { taken };
  }
  s.quiet = 0;
  s.seen = null;
  s.counts = { ...s.counts, [other(p)]: s.counts[other(p)] - taken.length };
  if (!s.counts[other(p)]) {
    s.chain = null;
    s.winner = p;
    s.reason = "captured";
    return { taken };
  }
  s.chain = { at: to, dir };
  if (!captureSteps(s, to, []).length) endTurn(s);
  return { taken };
}

// Under the swap rule the first player plays Black's first turn too.
const offering = (s) => s.swapRule && s.turns < OFFER_TURNS;
const toMove = (s) => (offering(s) && s.winner === null ? WHITE : s.turn);

function swapColours(s) {
  const turned = (id) => s.cells.length - 1 - id;
  s.cells = s.cells.slice().reverse();
  swapStones(s);
  s.counts = { [WHITE]: s.counts[BLACK], [BLACK]: s.counts[WHITE] };
  s.trail = s.trail.map(turned);
  s.taken = s.taken.map(turned);
  s.seen = { key: positionKey(s), before: null };
  s.moves = null;
}

// ---- the AI --------------------------------------------------------------

// Pieces, worth more the fewer there are; then points with diagonals and near
// the center; and for the side ahead, closing in on the enemy.
function evaluate(s, player) {
  const { board, cells, counts } = s;
  const lead = counts[WHITE] - counts[BLACK], total = counts[WHITE] + counts[BLACK];
  let v = 100 * lead + (1200 * lead) / total;
  const chased = lead > 0 ? BLACK : WHITE;
  const close = lead && total <= 14;
  let gap = 0;
  for (let id = 0; id < cells.length; id++) {
    const p = cells[id];
    if (!p) continue;
    v += p === WHITE ? board.placeValue[id] : -board.placeValue[id];
    if (!close || p === chased) continue;
    const { col, row } = board.cells[id].coord;
    for (let q = 0; q < cells.length; q++) {
      if (cells[q] !== chased) continue;
      const c = board.cells[q].coord;
      gap += Math.max(Math.abs(c.col - col), Math.abs(c.row - row));
    }
  }
  if (gap) v += (lead > 0 ? -12 : 12) * gap / (counts[WHITE] * counts[BLACK]);
  return player === WHITE ? v : -v;
}

const isCapture = (s, move) => typeof move !== "string" && (s.chain !== null || captureOf(s, move).taken.length > 0);

// ---- the game ------------------------------------------------------------

const base = {
  id: "fanorona",
  title: "Fanorona",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    cols: { label: "Board size", choices: [{ value: 5, label: "5×5" }, { value: 9, label: "9×5" }], default: 9 },
    further: {
      label: "Further captures",
      choices: [{ value: "optional", label: "Optional" }, { value: "compulsory", label: "Compulsory" }],
      default: "optional",
    },
    swap: {
      label: "Swap rule",
      choices: [{ value: "off", label: "Off" }, { value: "3", label: "3 moves" }],
      default: "off",
    },
  },
  colorSchemes: {
    sand: { name: "Sand", cellFill: () => "#ffd890" },
  },
  rotatable: true,
  moveLabels: { stop: "End turn", pass: "Pass" },

  createBoard,

  initialState(board, opts) {
    const { cols } = board, center = (cols - 1) / 2;
    const cells = new Uint8Array(cols * ROWS);
    for (const { id, coord: { col, row } } of board.cells) {
      if (row !== 2) cells[id] = row < 2 ? WHITE : BLACK;
      // From the left Black, White, ... and from the right White, Black, ...
      else if (col !== center) cells[id] = (col < center ? col : col - 1) % 2 ? WHITE : BLACK;
    }
    const each = (cells.length - 1) / 2;
    const s = {
      board,
      cells,
      turn: WHITE,
      compulsory: opts.further === "compulsory",
      swapRule: opts.swap === "3",
      turns: 0,         // turns played, by either side
      counts: { [WHITE]: each, [BLACK]: each },
      chain: null,      // { at, dir }: the piece that may capture on, and its last direction
      trail: [],        // the points of this turn's piece so far, or of the last turn's
      taken: [],        // the points it captured on
      quiet: 0,         // turns since a capture
      seen: null,       // the positions since then: { key, before }
      moves: null,      // cached legal moves
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,     // "captured", "repeated" or "quiet"
    };
    s.seen = { key: positionKey(s), before: null };
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove,
  swapColours,

  legalMoves(s) {
    return s.winner === null ? movesFor(s) : [];
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  forcedCell: (s) => (s.chain ? s.chain.at : null),

  piecesOf(s) {
    const out = [];
    s.cells.forEach((p, id) => { if (p) out.push(piece(id, p)); });
    return out;
  },

  // While the player chooses which line to capture, the piece has moved.
  selectionPieces(s, selection) {
    if (selection.length < 2) return null;
    const [from, to] = selection, out = [piece(to, s.turn)];
    s.cells.forEach((p, id) => { if (p && id !== from) out.push(piece(id, p)); });
    return out;
  },

  // The turn's path so far, and the points it captured on.
  markers(s) {
    if (!s.trail.length) return [];
    return [
      { id: s.trail[0], kind: "path", ids: s.trail, width: 0.1, color: TRAIL },
      ...s.taken.map((id) => ({ id, kind: "ring", color: TAKEN, size: 0.36 })),
      { id: s.trail[s.trail.length - 1], kind: "ring", color: TRAIL },
    ];
  },

  // "a1–a2", or with a capture by approach or withdrawal "d3–e3A", "f2–e3W".
  moveText(s, move) {
    if (move === "stop") return "";
    if (typeof move === "string") return null;
    const [from, to] = move.map((id) => s.board.cells[id].tags.name);
    return `${from}–${to}${captureOf(s, move).kind}`;
  },

  turnHint(s) {
    const name = PLAYERS[toMove(s)].name, [first] = movesFor(s);
    if (offering(s) && s.turn === BLACK) return `${name} moves ${s.chain ? "the" : "a"} black piece, before the swap.`;
    if (s.chain) return s.compulsory ? `${name} must capture again.` : `${name} may capture again.`;
    if (first === "pass") return `${name} cannot move and must pass.`;
    return isCapture(s, first) ? `${name} must capture.` : `${name} to move.`;
  },

  scoreSummary(s, player) {
    const n = s.counts[player];
    return { main: String(n), sub: n === 1 ? "piece" : "pieces", title: `${PLAYERS[player].name} has ${n} left` };
  },

  outcomeLines(s) {
    return [{
      captured: () => `${PLAYERS[s.winner].name} captured every ${PLAYERS[other(s.winner)].name.toLowerCase()} piece.`,
      repeated: () => "The same position came up a third time.",
      quiet: () => `Each player made ${QUIET_LIMIT / 2} moves without a capture.`,
    }[s.reason]()];
  },

  // A turn's later steps get less time than its first, so that a long
  // capture doesn't keep the opponent waiting.
  aiMove(s, { timeMs, iterations, rng }) {
    if (offering(s) || (this.swapOffered && this.swapOffered(s))) {
      return openingMove(base, s, { timeMs: s.chain ? timeMs / 4 : timeMs, iterations, rng });
    }
    return s.chain ? mcts({ ...this, aiMove: undefined }, s, { timeMs: timeMs / 4, iterations, rng }) : null;
  },

  alphaBeta: {
    evaluate,
    key: (s) => (s.chain
      ? positionKey(s) + String.fromCharCode(s.chain.at, s.chain.dir, ...s.trail.slice().sort((a, b) => a - b))
      : positionKey(s)),
    noisy: isCapture,
    order: (s, move) => (typeof move === "string" ? 0 : captureOf(s, move).taken.length),
  },
};

const game = withSwap(base, { offer: (s) => s.swapRule && s.turns === OFFER_TURNS && s.turn === BLACK && !s.chain });

export default game;

// For tests.
export const internals = { WHITE, BLACK, QUIET_LIMIT, positionKey, evaluate, base };
