// Tablero di Berona: James Ernest's dice game of stacks (Crab Fragment
// Labs), after his rules version 1.4.1. Pure: no DOM.
//
// Three rows of six spaces: White's home row, the center row and Black's
// home row, with columns valued 1 to 6. The board starts empty and each
// player has 12 tokens in reserve. A turn is a roll of two dice (two chance
// plies, "roll:N"; see common/dice.js), then an action for each die, in
// either order, each a ply:
//   place ([home]): a token from the reserve onto the space of your home row
//     in the die's column, on top of any tokens there;
//   move ([home, ..., to]): the whole stack on that space, if your token
//     tops it, a step at a time to orthogonal neighbors, dropping its bottom
//     token on each. The path may not revisit a space or return to the
//     start, and must have room for every token.
// On a double you may instead take ("take", then [space]) your token off
// the top of any stack back into your reserve, and roll again; that is the
// whole turn. A die that allows no action is a bump ("bump", the only move
// then): it ends the turn, and the opponent has one more turn. Which die
// to use first is free, even if it makes the other a bump, except that on
// a double you may not choose to bump while you could take. (The same
// reading as Abstract Play's implementation.)
//
// Whoever's token tops a stack in the center row scores its column's
// value. On a tie, the player topping the highest space wins; with the
// center row empty the game is drawn.

import { makeBoard, extendView } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, isRollMove, dicePanel } from "../../common/dice.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { coinStack } from "../../common/pieces/coins.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const WHITE = 1, BLACK = 2;
const COLS = 6, ROWS = 3, SIZE = COLS * ROWS;
const TOKENS = 12;
const HOME_ROW = { [WHITE]: 0, [BLACK]: 2 };
const CENTER = COLS;                     // the center row's first space
const TAKE = "take", BUMP = "bump";
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const OUTCOMES = rollOutcomes(6);
const ROLLS = OUTCOMES.map((o) => o.move);

const other = (p) => 3 - p;
const columnOf = (id) => (id % COLS) + 1;
const homeOf = (p, die) => HOME_ROW[p] * COLS + die - 1;
// A stack is a string of player digits, bottom to top; "" is an empty space.
const topOf = (st) => (st === "" ? 0 : Number(st[st.length - 1]));

// ---- the board --------------------------------------------------------------------

// Spaces are taller than wide, with their coins toward the bottom, to leave
// room for stacks. Below the board, a strip of cells no move uses shows a die
// face under each column: its value, and the dice still to be played.
const CELL_H = 1.4, FOOT = 0.5, STRIP_H = 0.75;
const DIE = SIZE;   // the strip's first cell
const ROW_NAMES = ["w", "c", "b"];

function buildBoard() {
  const cells = [];
  const rect = (x, top, bottom) => [[x - 0.5, top], [x + 0.5, top], [x + 0.5, bottom], [x - 0.5, bottom]];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const y = -row * CELL_H;
      cells.push({
        x: col, y, poly: rect(col, y + FOOT - CELL_H, y + FOOT), coord: { col, row },
        tags: { name: ROW_NAMES[row] + (col + 1), ...(row === 1 ? { center: true } : {}) },
      });
    }
  }
  for (let col = 0; col < COLS; col++) {
    cells.push({
      x: col, y: FOOT + STRIP_H / 2, poly: rect(col, FOOT, FOOT + STRIP_H),
      tags: { name: `die ${col + 1}`, die: col + 1, seamless: true },
    });
  }
  const neighbours = cells.map((c, id) => {
    if (id >= SIZE) return [];
    const { col, row } = c.coord, out = [];
    if (row > 0) out.push(id - COLS);
    if (col > 0) out.push(id - 1);
    if (col < COLS - 1) out.push(id + 1);
    if (row < ROWS - 1) out.push(id + COLS);
    return out;
  });
  const top = FOOT - ROWS * CELL_H;
  // Room above the far row for its tall stacks.
  return extendView(makeBoard(cells, { neighbours }), [[-0.5, top - 0.25]]);
}
const board = cachedBoards(() => "", buildBoard);

// pathsFrom(id, n): every move of a stack of n from `id`: [id, ...] and n
// different spaces after it, each next to the one before. Built once each
// and shared, so that lists of moves hold only references.
const PATHS = new Map();
function pathsFrom(id, n) {
  const key = id * 32 + n;
  let out = PATHS.get(key);
  if (out) return out;
  out = [];
  const { neighbours } = board();
  const path = [id];
  const walk = () => {
    if (path.length > n) { out.push(Object.freeze(path.slice())); return; }
    for (const next of neighbours[path[path.length - 1]]) {
      if (path.includes(next)) continue;
      path.push(next);
      walk();
      path.pop();
    }
  };
  if (n < SIZE) walk();
  PATHS.set(key, out);
  return out;
}
const SINGLE = Array.from({ length: SIZE }, (_, id) => Object.freeze([id]));

// ---- the rules --------------------------------------------------------------------

const isDouble = (s) => s.dice[0] === s.dice[1];
const canTake = (s) => s.stacks.some((st) => topOf(st) === s.turn);
// Whether the turn may still be spent on taking a token back.
const takeOpen = (s) => s.left.length === 2 && isDouble(s) && canTake(s);

// The actions a die allows the player to move.
function actionsFor(s, die) {
  const home = homeOf(s.turn, die), st = s.stacks[home];
  const out = s.reserve[s.turn] > 0 ? [SINGLE[home]] : [];
  return topOf(st) === s.turn ? out.concat(pathsFrom(home, st.length)) : out;
}

function generateMoves(s) {
  if (s.phase === "take") return SINGLE.filter(([id]) => topOf(s.stacks[id]) === s.turn);
  const double = s.left.length === 2 && isDouble(s);
  let out = actionsFor(s, s.left[0]);
  if (s.left.length === 2 && !double) out = out.concat(actionsFor(s, s.left[1]));
  if (double && canTake(s)) {
    // No choosing to bump: the first action must leave one for the other
    // die. Moving the stack away leaves only placing; placing makes the
    // stack yours, to place on again or to move.
    const home = homeOf(s.turn, s.left[0]), reserve = s.reserve[s.turn];
    out = out.filter((m) => (m.length > 1 ? reserve > 0 : reserve > 1 || pathsFrom(home, s.stacks[home].length + 1).length > 0));
    out.push(TAKE);
  }
  return out.length ? out : [BUMP];
}

function scoreOf(s, p) {
  let n = 0;
  for (let c = 0; c < COLS; c++) if (topOf(s.stacks[CENTER + c]) === p) n += c + 1;
  return n;
}

// Who topped the highest occupied space of the center row (0: it is empty).
function highestOwner(s) {
  for (let c = COLS - 1; c >= 0; c--) if (s.stacks[CENTER + c]) return topOf(s.stacks[CENTER + c]);
  return 0;
}

function startRoll(s) {
  s.phase = "roll";
  s.dice = [0, 0];
  s.left = [];
}

// The turn is over; so is the game if the opponent had bumped.
function endTurn(s, bump) {
  if (s.bumped) {
    const d = scoreOf(s, WHITE) - scoreOf(s, BLACK);
    s.winner = d ? (d > 0 ? WHITE : BLACK) : highestOwner(s);
    s.phase = "over";
    return;
  }
  if (bump) s.bumped = s.turn;
  s.turn = other(s.turn);
  startRoll(s);
}

function applyMove(s, move) {
  if (isRollMove(move)) {
    const n = rolledValue(move);
    if (!s.dice[0]) s.dice = [n, 0];
    else {
      s.dice = [s.dice[0], n];
      s.left = s.dice.slice();
      s.phase = "move";
    }
    return {};
  }
  const p = s.turn;
  // The last turn's spaces stay marked until the next turn's first action.
  if (s.left.length === 2 && s.phase === "move") s.marked = [];
  if (move === TAKE) { s.phase = "take"; return {}; }
  if (move === BUMP) { endTurn(s, true); return {}; }
  const id = move[0], st = s.stacks[id];
  if (s.phase === "take") {
    s.stacks[id] = st.slice(0, -1);
    s.reserve[p]++;
    s.marked = [id];
    startRoll(s);
    return { took: true };
  }
  if (move.length === 1) {
    s.stacks[id] = st + p;
    s.reserve[p]--;
  } else {
    s.stacks[id] = "";
    for (let i = 1; i < move.length; i++) s.stacks[move[i]] += st[i - 1];
  }
  s.marked = s.marked.concat(move);
  const die = columnOf(id);
  s.left = s.left[0] === die ? s.left.slice(1) : s.left.slice(0, 1);
  if (!s.left.length) endTurn(s, false);
  return {};
}

// ---- the AI's rollouts --------------------------------------------------------------

const MAX_PLIES = 400;

// Points a move gains the mover in the center row, less those it gives away.
function gain(s, move) {
  if (move.length === 1) return 0;
  const p = s.turn, st = s.stacks[move[0]];
  let n = 0;
  for (let i = 1; i < move.length; i++) {
    const id = move[i];
    if (id < CENTER || id >= CENTER + COLS) continue;
    const before = topOf(s.stacks[id]), after = Number(st[i - 1]);
    if (before !== after) n += (after === p ? 1 : -1) * columnOf(id) * (before ? 2 : 1);
  }
  return n;
}

// Random play that looks at a few of the moves and takes the one gaining
// the most in the center row.
function playout(s, rng) {
  const any = (list) => list[Math.floor(rng() * list.length)];
  for (let ply = 0; s.winner === null; ply++) {
    if (ply > MAX_PLIES) return 0;
    if (s.phase === "roll") { applyMove(s, any(ROLLS)); continue; }
    const moves = generateMoves(s);
    let pick = any(moves), best = pick === TAKE ? 0 : typeof pick === "string" ? 0 : gain(s, pick);
    for (let k = 0; k < 2 && moves.length > 1; k++) {
      const m = any(moves);
      if (m === TAKE) continue;
      const g = gain(s, m);
      if (g > best || pick === TAKE) { pick = m; best = g; }
    }
    applyMove(s, pick);
  }
  return s.winner;
}

// ---- display ------------------------------------------------------------------------

// Parchment, as Murus Gallicus, and terracotta with the dark theme; the
// center row, which scores, darker. carry: outlines a stack being moved.
const fills = (home, center) => (c) => (c.tags.die ? "none" : c.tags.center ? center : home);
const colorSchemes = {
  parchment: {
    name: "Parchment", cellFill: fills("#f1ebcf", "#d9cfa6"), carry: "#e0a800",
    dark: { cellFill: fills("#7a5848", "#5e4234") },
  },
};

// A stack as coins standing toward the bottom of its space: an image as
// many cells tall as it needs, centered where a lone coin lies.
const COLOR = { [WHITE]: "white", [BLACK]: "black" };
const IMAGES = new Map();
function coinPiece(id, st, { lift = 0, halo = null } = {}) {
  const height = Math.max(1, 2 * Math.ceil((st.length * 14 + lift + 30) / 100));
  const key = `${st}/${lift}/${halo}`;
  if (!IMAGES.has(key)) IMAGES.set(key, coinStack([...st].map((c) => COLOR[c]), { height, grounded: true, lift, halo }));
  return { id, player: topOf(st), image: IMAGES.get(key), imageSize: [1, height] };
}

// Every stack, the far row first so that nearer ones overlap it, labelled
// with its height. carried: { id, pieces, halo }, tokens in hand over `id`.
function stackPieces(stacks, carried = null) {
  const out = [];
  for (let row = ROWS - 1; row >= 0; row--) {
    for (let id = row * COLS; id < (row + 1) * COLS; id++) {
      const st = stacks[id];
      if (st) out.push({ ...coinPiece(id, st), ...(st.length > 1 ? { label: String(st.length) } : {}) });
      if (carried && carried.id === id) out.push(coinPiece(id, carried.pieces, { lift: 14 * st.length + 14, halo: carried.halo }));
    }
  }
  return out;
}

// A die's face, white with dark pips.
const PIPS = {
  1: [[50, 50]],
  2: [[28, 72], [72, 28]],
  3: [[28, 72], [50, 50], [72, 28]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};
const FACES = Object.fromEntries(Object.entries(PIPS).map(([n, pips]) => [n, svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
  `<rect x="4" y="4" width="92" height="92" rx="18" fill="#f2f2f0" stroke="#0e0f13" stroke-width="5"/>` +
  pips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9.5" fill="#202329"/>`).join("") + `</svg>`)]));
const DIE_SIZE = 0.52;

// The strip: every column's face, faded but for the dice still to be
// played, with a count on a double.
function diePieces(s) {
  return Array.from({ length: COLS }, (_, i) => {
    const n = s.left.filter((d) => d === i + 1).length;
    return {
      id: DIE + i, player: null, fill: "none", image: FACES[i + 1], imageSize: [DIE_SIZE, DIE_SIZE],
      ...(n ? {} : { opacity: 0.3 }), ...(n > 1 ? { badge: `×${n}` } : {}),
    };
  });
}

const name = (p) => PLAYERS[p].name;
const spaceName = (s, id) => s.board.cells[id].tags.name;
const points = (n) => `${n} point${n === 1 ? "" : "s"}`;

const game = {
  id: "tablero",
  title: "Tablero di Berona",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,
  pieceLabels: "Stack heights",
  moveLabels: { [TAKE]: "Take back a token", [BUMP]: "Bump" },

  createBoard: board,

  initialState(b) {
    return {
      board: b,
      stacks: Array(SIZE).fill(""),
      reserve: [0, TOKENS, TOKENS],
      turn: WHITE,
      phase: "roll",   // "roll" (chance, a ply per die), "move", "take" (which token) or "over"
      dice: [0, 0],    // the turn's roll, 0 while unrolled
      left: [],        // the dice still to be played
      bumped: 0,       // who bumped, giving the opponent the last turn
      marked: [],      // the spaces of the last turn's actions
      winner: null,    // null while on, 0 drawn, else the winner
    };
  },

  // applyMove replaces dice, left and marked rather than change them.
  clone: (s) => ({ ...s, stacks: s.stacks.slice(), reserve: s.reserve.slice() }),

  toMove: (s) => (s.phase === "roll" ? CHANCE : s.turn),
  currentPlayer: (s) => s.turn,
  chances: () => OUTCOMES,
  legalMoves(s) {
    if (s.phase === "over") return [];
    return s.phase === "roll" ? ROLLS : generateMoves(s);
  },
  applyMove,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  playout,

  chanceView(s) {
    if (s.phase === "over") return [];
    const result = s.left.length === 1 ? `${s.left[0]} to play` : null;
    return [dicePanel(s.dice.map((d) => d || null), { title: "Dice", owner: s.turn, active: s.phase === "roll", result })];
  },

  // "w3" places, "w3–c3–c4" moves a stack, "took c5".
  moveText(s, move) {
    if (move === TAKE) return "";
    if (move === BUMP) return "bump";
    if (!Array.isArray(move)) return null;
    if (s.phase === "take") return `took ${spaceName(s, move[0])}`;
    return move.map((id) => spaceName(s, id)).join("–");
  },

  piecesOf(s) {
    return [...stackPieces(s.stacks), ...diePieces(s)];
  },

  // A stack being moved: its tokens dropped so far, and the rest in hand,
  // outlined, over the last space reached.
  selectionPieces(s, selection, style, scheme) {
    const st = s.stacks[selection[0]];
    if (s.phase !== "move" || !st) return null;
    const stacks = s.stacks.slice(), k = selection.length - 1;
    stacks[selection[0]] = "";
    for (let i = 1; i <= k; i++) stacks[selection[i]] += st[i - 1];
    const carried = { id: selection[k], pieces: st.slice(k), halo: (scheme || colorSchemes.parchment).carry };
    return [...stackPieces(stacks, carried), ...diePieces(s)];
  },

  markers(s) {
    return [...new Set(s.marked)].map((id) => ({ id, kind: "tint" }));
  },

  turnHint(s) {
    const p = name(s.turn);
    const last = s.bumped ? ` ${name(s.bumped)} bumped: this is ${p}'s last turn.` : "";
    if (s.phase === "roll") return `${p} rolls the dice…${last}`;
    if (s.phase === "take") return `${p}: choose a stack to take your top token from.`;
    const moves = generateMoves(s);
    const dice = [...new Set(s.left)].join(" or ");
    if (moves[0] === BUMP) return `${p} cannot play the ${s.left.length === 2 && !isDouble(s) ? s.left.join(" or the ") : dice}: a bump.${last}`;
    const place = moves.some((m) => m.length === 1), move = moves.some((m) => Array.isArray(m) && m.length > 1);
    const both = moves.some((m) => m.length === 1 && topOf(s.stacks[m[0]]) === s.turn);
    const what = place && move ? "place on or move from" : place ? "place on" : move ? "move from" : "";
    const act = what ? `${what} column ${dice}` : "take back a token";
    const take = what && takeOpen(s) ? ", or take back a token and roll again" : "";
    return `${p}: ${act}${take}.${both ? " Tap your own stack twice to place on it." : ""}${last}`;
  },

  scoreSummary(s, p) {
    const n = scoreOf(s, p), r = s.reserve[p];
    return { main: n, sub: `${r} in reserve`, title: `${points(n)} in the center row, ${r} of ${TOKENS} tokens in reserve` };
  },

  outcomeLines(s) {
    const w = scoreOf(s, WHITE), b = scoreOf(s, BLACK);
    if (w !== b) return [];
    return [s.winner ? `The scores are tied, and ${name(s.winner)} holds the highest space.` : "The center row is empty."];
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, pathsFrom, scoreOf, homeOf, gain, generateMoves };
