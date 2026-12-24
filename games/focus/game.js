// Focus: Sid Sackson's 1963 stacking game (also sold as Domination), for two
// players, as the 1982 Milton Bradley rules (Domination) give it. Pure: no DOM.
//
// The board is a chessboard without the three squares in each corner: 6x6
// with a row of four more along each side. Each player has 18 pieces, set up
// in pairs over the 6x6; White moves first.
//
// A stack belongs to the player whose piece is on top. On your turn, either
// lift one or more pieces off the top of a stack of yours (or all of it) and
// move them in a straight line, orthogonally, exactly as many squares as you
// lifted pieces, over anything between, onto an empty square or on top of
// what is there; or place a piece from your reserve on any square, likewise.
// A stack left with more than five pieces loses the excess from its bottom:
// the mover's own pieces go to their reserve, the opponent's are captured,
// out of play for good.
//
// You win if your opponent has no stack and no reserve on their turn. Options
// change the goal: the first to capture six pieces wins (the rules' fast
// game) or ten, though leaving the opponent without a move still wins; or
// Hegemony, won as soon as the opponent has no stack, whatever their reserve.
// The last two are Abstract Play's.
//
// The rules have no draw, though a player can run from capture for ever.
// Here the game is drawn when a position comes up a third time with the same
// player to move, or after 50 moves each in a row without a capture.
//
// Moves are cell lists: [from, to], where the distance is the number of
// pieces moved, and [slot, to] for a reserve, the slot past the board's
// cells.

import { makeBoard, attachGrid, gridName } from "../../common/board/graph.js";
import { DIRS8 } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { coinStack } from "../../common/pieces/coins.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const N = 8;
const MAX_HEIGHT = 5;
// Each goal's captures to win (0: no such win), and whether a reserve keeps
// a player without a stack in the game.
const GOALS = {
  last: { target: 0, reserveSaves: true },
  captures6: { target: 6, reserveSaves: true },
  captures10: { target: 10, reserveSaves: true },
  hegemony: { target: 0, reserveSaves: false },
};
const QUIET_LIMIT = 100;

const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;

const colorSchemes = {
  parchment: { name: "Parchment", cellFill: () => "#f1ebcf", dark: { cellFill: () => "#7a5848" } },
};

// The squares' [col, row], row 0 at the bottom: all but three in each corner.
const COORDS = [];
for (let row = 0; row < N; row++) {
  for (let col = 0; col < N; col++) {
    if (Math.min(col, N - 1 - col) + Math.min(row, N - 1 - row) >= 2) COORDS.push([col, row]);
  }
}
const SIZE = COORDS.length;
const idAt = (col, row) => COORDS.findIndex(([c, r]) => c === col && r === row);

function buildBoard() {
  const specs = COORDS.map(([col, row]) => {
    const x = col, y = N - 1 - row;
    return {
      x, y,
      poly: [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]],
      coord: { col, row },
      tags: { name: gridName(col, row) },
    };
  });
  return attachGrid(makeBoard(specs), DIRS8,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.col},${c.row}`),
    (c, [dc, dr]) => [c.col + dc, c.row + dr]);
}

// REACH[id][k - 1]: the moves [id, to] of k pieces from id, built once and
// shared, so that the search's lists of moves hold only references.
const REACH = COORDS.map(([col, row], id) => Array.from({ length: MAX_HEIGHT }, (_, i) =>
  [[1, 0], [0, 1], [-1, 0], [0, -1]]
    .map(([dc, dr]) => idAt(col + dc * (i + 1), row + dr * (i + 1)))
    .filter((to) => to >= 0)
    .map((to) => Object.freeze([id, to]))));

// DROPS[p]: every placement of a piece from p's reserve.
const slotOf = (p) => SIZE + p - 1;
const DROPS = [null, WHITE, BLACK].map((p) => p && COORDS.map((_, to) => Object.freeze([slotOf(p), to])));
const isDrop = (move) => move[0] >= SIZE;

// The number of pieces a stack move carries: the distance it goes.
const liftOf = ([from, to]) => Math.abs(COORDS[from][0] - COORDS[to][0]) + Math.abs(COORDS[from][1] - COORDS[to][1]);

// A stack is a string of player digits, bottom to top; "" is an empty square.
const topOf = (st) => (st === "" ? 0 : st.charCodeAt(st.length - 1) - 48);

function generateMoves(s) {
  const out = [];
  for (let id = 0; id < SIZE; id++) {
    const st = s.stacks[id];
    if (topOf(st) !== s.turn) continue;
    for (let k = 0; k < st.length; k++) out.push(...REACH[id][k]);
  }
  if (s.reserve[s.turn] > 0) out.push(...DROPS[s.turn]);
  return out;
}

const movesFor = (s) => (s.winner !== null ? [] : (s.moves ??= generateMoves(s)));

// Whether `p` is still in the game: they have a stack (any can move, by its
// top piece) or, but in Hegemony, a reserve.
const survives = (s, p) => (GOALS[s.goal].reserveSaves && s.reserve[p] > 0) || s.stacks.some((st) => topOf(st) === p);

// A character per square (its stack read as binary under a leading 1),
// then the reserves and the player to move.
const CODE = new Map([["", "."]]);
for (let h = 1; h <= MAX_HEIGHT; h++) {
  for (let v = 0; v < 1 << h; v++) {
    const st = v.toString(2).padStart(h, "0").replace(/./g, (c) => String(Number(c) + 1));
    CODE.set(st, String.fromCharCode(48 + (1 << h) + v));
  }
}
function positionKey(s) {
  let key = "";
  for (const st of s.stacks) key += CODE.get(st);
  return `${key}${s.reserve[WHITE]},${s.reserve[BLACK]},${s.turn}`;
}

// The pieces a move leaves on its target square, before any come off.
const landing = (s, move) => s.stacks[move[1]] + (isDrop(move) ? String(s.turn) : s.stacks[move[0]].slice(-liftOf(move)));

// Plays a move; returns { captured, reserved }, the pieces taken off the
// bottom of the stack it made.
function play(s, move) {
  const p = s.turn, to = move[1];
  const st = landing(s, move);
  if (isDrop(move)) s.reserve[p]--;
  else s.stacks[move[0]] = s.stacks[move[0]].slice(0, -liftOf(move));
  const excess = Math.max(0, st.length - MAX_HEIGHT);
  let captured = 0;
  for (let i = 0; i < excess; i++) if (st.charCodeAt(i) - 48 !== p) captured++;
  s.stacks[to] = excess ? st.slice(excess) : st;
  s.reserve[p] += excess - captured;
  s.captured[p] += captured;
  s.last = move;
  s.turn = other(p);
  s.moves = null;
  // A captured piece never returns, so no earlier position can recur.
  if (captured) { s.quiet = 0; s.history = []; } else s.quiet++;
  const { target, reserveSaves } = GOALS[s.goal];
  if (target && s.captured[p] >= target) { s.winner = p; s.reason = "captures"; }
  else if (!survives(s, s.turn)) { s.winner = p; s.reason = reserveSaves ? "stuck" : "hegemony"; }
  else {
    const key = positionKey(s);
    s.history.push(key);
    let seen = 0;
    for (const k of s.history) if (k === key) seen++;
    if (seen >= 3) { s.winner = 0; s.reason = "repeated"; }
    else if (s.quiet >= QUIET_LIMIT) { s.winner = 0; s.reason = "quiet"; }
  }
  return { captured, reserved: excess - captured };
}

// Alpha-beta evaluation. A stack is worth more the taller it is, as it moves
// farther; a piece in it counts for its owner if they hold the stack (it can
// come free or go to their reserve), and against the owner if not. A reserve
// piece is worth most: it can take any stack.
const VALUE = { stack: 60, height: 15, own: 30, prisoner: 10, reserve: 230,
  captured: { last: 40, captures6: 180, captures10: 110, hegemony: 40 } };

function evaluate(s, player) {
  let v = 0;
  for (const st of s.stacks) {
    if (st === "") continue;
    const top = topOf(st);
    let x = VALUE.stack;
    for (let i = 0; i < st.length - 1; i++) x += VALUE.height + (st.charCodeAt(i) - 48 === top ? VALUE.own : VALUE.prisoner);
    v += top === player ? x : -x;
  }
  const opp = other(player);
  return v + VALUE.reserve * (s.reserve[player] - s.reserve[opp]) +
    VALUE.captured[s.goal] * (s.captured[player] - s.captured[opp]);
}

// How much a move takes at once: the height of an opposing stack it lands
// on, and the pieces it takes off the board.
function gain(s, move) {
  const target = s.stacks[move[1]];
  const height = target.length + (isDrop(move) ? 1 : liftOf(move));
  return (topOf(target) === other(s.turn) ? target.length : 0) + 2 * Math.max(0, height - MAX_HEIGHT);
}

const IMAGE_H = 2;   // a stack's image, in cells: room for five coins
const COLOR = { 1: "white", 2: "black" };
const IMAGES = new Map();
function stackImage(st) {
  if (!IMAGES.has(st)) IMAGES.set(st, coinStack([...st].map((c) => COLOR[c]), { height: IMAGE_H, grounded: true }));
  return IMAGES.get(st);
}
const HAND_IMAGE = { [WHITE]: coinStack(["white"]), [BLACK]: coinStack(["black"]) };

// The squares from the back row forward, so that nearer stacks overlap those
// behind.
const BACK_TO_FRONT = COORDS.map((_, id) => id).sort((a, b) => COORDS[b][1] - COORDS[a][1] || a - b);

const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;
const name = (s, id) => s.board.cells[id].tags.name;

const game = {
  id: "focus",
  title: "Focus",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    goal: {
      label: "Win by",
      choices: [
        { value: "last", label: "Last to move" },
        { value: "captures6", label: "6 captures" },
        { value: "captures10", label: "10 captures" },
        { value: "hegemony", label: "Hegemony" },
      ],
      default: "last",
    },
  },
  colorSchemes,
  schemesInText: false,
  pieceLabels: "Stack heights",

  createBoard: cachedBoards(() => "focus", buildBoard),

  initialState(board, opts) {
    const s = {
      board,
      // Pairs of each color across the 6x6, swapping every row.
      stacks: COORDS.map(([col, row]) => (col < 1 || col > 6 || row < 1 || row > 6 ? ""
        : String((((col - 1) >> 1) + row) % 2 ? BLACK : WHITE))),
      reserve: [0, 0, 0],
      captured: [0, 0, 0],   // opposing pieces each player has taken
      goal: opts.goal,  // a key of GOALS
      turn: WHITE,
      quiet: 0,         // plies since a capture
      history: [],      // position keys since then
      moves: null,      // cached legal moves for the player to move
      last: null,       // the last move
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,     // "stuck", "hegemony", "captures", "repeated" or "quiet"
    };
    s.history.push(positionKey(s));
    return s;
  },

  clone(s) {
    return { ...s, stacks: s.stacks.slice(), reserve: s.reserve.slice(), captured: s.captured.slice(), history: s.history.slice() };
  },

  toMove: (s) => s.turn,
  legalMoves: movesFor,
  applyMove: play,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s, move) => landing(s, move).length > MAX_HEIGHT,
    order: gain,
  },

  piecesOf(s) {
    return BACK_TO_FRONT.filter((id) => s.stacks[id] !== "").map((id) => {
      const st = s.stacks[id];
      const piece = { id, player: topOf(st), image: stackImage(st), imageSize: [1, IMAGE_H] };
      if (st.length > 1) piece.label = String(st.length);
      return piece;
    });
  },

  hands(s) {
    return [WHITE, BLACK].map((player) => ({
      player,
      side: player === WHITE ? "bottom" : "top",
      slots: [{ id: slotOf(player), image: HAND_IMAGE[player], name: "Reserve", count: s.reserve[player] }],
    }));
  },

  markers(s) {
    return (s.last || []).filter((id) => id < SIZE).map((id) => ({ id, kind: "tint" }));
  },

  // "c3–c5" moves two pieces, "reserve–c5" places one; then what came off
  // the bottom of the stack.
  moveText(s, move, info) {
    const { captured, reserved } = info || play(game.clone(s), move);
    let text = `${isDrop(move) ? "reserve" : name(s, move[0])}–${name(s, move[1])}`;
    if (captured) text += `, captures ${captured}`;
    if (reserved) text += `, reserves ${reserved}`;
    return text;
  },

  turnHint: (s) => `${PLAYERS[s.turn].name} to move.`,

  scoreSummary(s, player) {
    const stacks = s.stacks.filter((st) => topOf(st) === player).length;
    const captured = s.captured[player], reserve = `${s.reserve[player]} in reserve`;
    const { target } = GOALS[s.goal];
    return target
      ? { main: String(captured), sub: `${plural(stacks, "stack")}, ${reserve}`, title: `Pieces captured (${target} to win)` }
      : { main: String(stacks), sub: `${captured} captured, ${reserve}`, title: "Stacks controlled, single pieces included" };
  },

  outcomeLines(s) {
    switch (s.reason) {
      case "stuck": return [`${PLAYERS[other(s.winner)].name} has no stack to move and no reserve.`];
      case "hegemony": return [`${PLAYERS[s.winner].name} controls every stack.`];
      case "captures": return [`${PLAYERS[s.winner].name} captured ${plural(s.captured[s.winner], "piece")}.`];
      case "repeated": return ["The same position came up a third time."];
      case "quiet": return [`Each player made ${QUIET_LIMIT / 2} moves in a row without a capture.`];
    }
    return [];
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, SIZE, slotOf, positionKey, evaluate, VALUE };
