// Starweb (Christian Freeling): a connection game scored by corners. Pure:
// no DOM.
//
// Board: 217 flat-topped hexagons, as on mindsports.nl: seven hexagons of
// side 4, one in the middle and six round it, each sharing a row of four
// cells with its neighbors. In cube coords (q, r, s), the middle one is the
// cells within 3 of the origin, and the outer ones those within 3 of the six
// points 3 * (2, -1, -1) and its permutations. The 18 corners are the outer
// hexagons' corners that are not the middle one's: two per hexagon on the
// rim, and one in each of the six notches between them.
//
// Cells are named as on the original board, by the two diagonal lines through
// them as in Havannah: a letter a-s for s (a at s = -9) and a number 1-19 for
// r (1 at the bottom, r = 9). The labels are drawn at the lines' ends, one
// step out from the first cell.
//
// Black moves first. A turn places a stone on a vacant cell, or, once two
// stones are on the board, passes; passing keeps the right to move next
// turn. The game ends when both players pass in a row, or when the board is
// full. A group with stones on n corners scores n(n + 1) / 2; the higher
// total wins, and a tie goes to the player who placed the second stone.
// Passing is ruled out before the second stone so that this player always
// exists.
//
// Swap (pie rule, common/swap.js): at White's first turn, White may take
// over Black's opening stone, which becomes white; Black moves next, and so
// places the second stone.
//
// AI: MCTS with RAVE over playouts that fill the board at random, but save
// a bridge (two stones sharing two vacant neighbors) when the opponent
// intrudes into it. A stone never lowers its owner's score nor raises the
// opponent's, so the search leaves passing out. The AI passes only when
// the opponent has just passed and the scores as they stand give it the
// win, which ends the game.

import { makeBoard, attachGrid } from "../../common/board/graph.js";
import { DIRS6 } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { mcts } from "../../common/ai/mcts.js";
import { shuffle } from "../../common/rng.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const PASS = "pass";
const SQRT3 = Math.sqrt(3);
const LETTERS = "abcdefghijklmnopqrs";

const CELL_FILL = "#ffd890";
const CORNER_FILL = "#e0a850";
const CORNER_DOT = { [1]: "#6aaeff", [2]: "#2f7fe0" };   // on stones on corners, by color

const other = (p) => 3 - p;
const triangular = (n) => (n * (n + 1)) / 2;
const dist = (q, r, [a, b]) => Math.max(Math.abs(q - a), Math.abs(r - b), Math.abs(q + r - a - b));

// The middle hexagon's centre and the outer six, as axial (q, r).
const CENTRES = [[0, 0], [6, -3], [3, 3], [-3, 6], [-6, 3], [-3, -3], [3, -6]];
const STEPS = DIRS6;   // axial neighbour steps, going round

// Flat-topped: q is the column (left to right), r grows down-right.
const pos = (q, r) => [1.5 * q, SQRT3 * (r + q / 2)];

// ---- board ------------------------------------------------------------------

const onBoard = (q, r) => CENTRES.some((c) => dist(q, r, c) <= 3);

function isCorner(q, r) {
  if (dist(q, r, [0, 0]) <= 3) return false;
  return CENTRES.slice(1).some(([a, b]) => STEPS.some(([dq, dr]) => q === a + 3 * dq && r === b + 3 * dr));
}

const nameOf = (q, r) => LETTERS[-q - r + 9] + (10 - r);

function buildBoard() {
  const specs = [];
  for (let q = -9; q <= 9; q++) {
    for (let r = 9; r >= -9; r--) {
      if (!onBoard(q, r)) continue;
      const [x, y] = pos(q, r);
      const poly = [];
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        poly.push([x + Math.cos(a), y + Math.sin(a)]);
      }
      specs.push({ x, y, poly, coord: { q, r }, tags: { name: nameOf(q, r), corner: isCorner(q, r) } });
    }
  }
  const index = new Map(specs.map((c, id) => [`${c.coord.q},${c.coord.r}`, id]));
  const idAt = (q, r) => index.get(`${q},${r}`) ?? -1;
  // ring[6 * id + d]: the neighbour in direction d (going round), or -1.
  const ring = new Int16Array(6 * specs.length);
  specs.forEach(({ coord: { q, r } }, id) => {
    STEPS.forEach(([dq, dr], d) => { ring[6 * id + d] = idAt(q + dq, r + dr); });
  });
  const neighbours = specs.map((_, id) => [...ring.subarray(6 * id, 6 * id + 6)].filter((n) => n >= 0).sort((a, b) => a - b));
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  attachGrid(board, STEPS,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
  board.ring = ring;
  board.corners = Int16Array.from(board.cells.filter((c) => c.tags.corner).map((c) => c.id));
  // One shared (frozen) move per cell, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  board.labels = edgeLabels(idAt);
  return board;
}

// The letters and numbers at the ends of the lines, as on the original
// board: a letter one step down-left of its line's first cell (lines of
// equal s run up-right), a number one step down-right of its line's last
// cell (lines of equal r run down-right). Lines c and 3 end in the bottom
// notch; the original sets their labels just below the corners d1 and a4
// instead.
const NOTCH_LABELS = { c: [-3, 10], 3: [3, 7] };

function edgeLabels(idAt) {
  const texts = [];
  const put = (q, r, text) => {
    const [x, y] = pos(q, r);
    texts.push({ x, y, text });
  };
  for (let s = -9; s <= 9; s++) {
    const letter = LETTERS[s + 9];
    if (NOTCH_LABELS[letter]) { put(...NOTCH_LABELS[letter], letter); continue; }
    for (let q = -9; q <= 9; q++) {
      if (idAt(q, -q - s) >= 0) { put(q - 1, -q - s + 1, letter); break; }
    }
  }
  for (let r = -9; r <= 9; r++) {
    const number = String(10 - r);
    if (NOTCH_LABELS[number]) { put(...NOTCH_LABELS[number], number); continue; }
    for (let q = 9; q >= -9; q--) {
      if (idAt(q, r) >= 0) { put(q + 1, r, number); break; }
    }
  }
  return texts;
}

// ---- scoring ----------------------------------------------------------------

// Each player's score: every group's corners, triangulated. Only groups
// with a corner count, so the search starts from the corners alone.
function scores(board, cells) {
  const out = [0, 0, 0];
  const seen = new Uint8Array(cells.length);
  const stack = [];
  for (const start of board.corners) {
    const p = cells[start];
    if (!p || seen[start]) continue;
    let corners = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const c = stack.pop();
      if (board.cells[c].tags.corner) corners++;
      for (const n of board.neighbours[c]) {
        if (cells[n] === p && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    out[p] += triangular(corners);
  }
  return out;
}

// The winner by the scores as they stand: a tie goes to the player who
// placed the second stone.
function leader(board, cells, second) {
  const sc = scores(board, cells);
  return sc[BLACK] > sc[WHITE] ? BLACK : sc[WHITE] > sc[BLACK] ? WHITE : second;
}

// ---- playouts ---------------------------------------------------------------

// After `mover` plays x, a cell that saves a bridge of the opponent's it
// broke into: two opponent stones round x with x and one vacant cell
// between them. With several, one at random; -1 for none.
function bridgeReply(ring, cells, x, mover, rng) {
  const owner = other(mover);
  let reply = -1, found = 0;
  for (let d = 0; d < 6; d++) {
    const a = ring[6 * x + d], mid = ring[6 * x + ((d + 1) % 6)], b = ring[6 * x + ((d + 2) % 6)];
    if (a < 0 || mid < 0 || b < 0 || cells[mid] || cells[a] !== owner || cells[b] !== owner) continue;
    if (rng() * ++found < 1) reply = mid;
  }
  return reply;
}

// Fills the board, the players alternating from the one to move, and
// returns the winner. The state ends as the finished game (its cells read
// by RAVE).
function playout(s, rng) {
  const { board, cells } = s;
  const order = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) order.push(id);
  shuffle(order, rng);
  let p = s.turn, placed = s.placed, second = s.second, reply = -1, i = 0;
  for (;;) {
    let x = reply >= 0 && !cells[reply] ? reply : -1;
    if (x < 0) {
      while (i < order.length && cells[order[i]]) i++;
      if (i === order.length) break;
      x = order[i];
    }
    cells[x] = p;
    if (++placed === 2) second = p;
    reply = bridgeReply(board.ring, cells, x, p, rng);
    p = other(p);
  }
  Object.assign(s, { turn: p, placed, second, over: true, last: -1 });
  return leader(board, cells, second);
}

// ---- game -------------------------------------------------------------------

const game = {
  id: "starweb",
  title: "Starweb",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  moveLabels: { [PASS]: "Pass" },
  colorSchemes: {
    sand: { name: "Sand", cellFill: (cell) => (cell.tags.corner ? CORNER_FILL : CELL_FILL) },
  },
  placementAid: true,

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: BLACK,
      placed: 0,      // stones placed
      second: 0,      // the player who placed the second stone
      passes: 0,      // passes in a row
      over: false,
      last: -1,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.over) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    if (s.placed >= 2) out.push(PASS);
    return out;
  },
  applyMove(s, move) {
    if (move === PASS) {
      s.passes++;
      s.last = -1;
      if (s.passes >= 2) s.over = true;
    } else {
      const id = move[0];
      s.cells[id] = s.turn;
      if (++s.placed === 2) s.second = s.turn;
      if (s.placed === s.cells.length) s.over = true;
      s.passes = 0;
      s.last = id;
    }
    s.turn = other(s.turn);
    return null;
  },
  outcome(s) {
    return s.over ? { winner: leader(s.board, s.cells, s.second) } : null;
  },
  swapColours: swapStones,
  playout,
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  // A blue dot on every stone on a corner, and a ring on the last stone.
  positionMarkers(s) {
    const out = [];
    for (const id of s.board.corners) if (s.cells[id]) out.push({ id, kind: "dot", color: CORNER_DOT[s.cells[id]] });
    return out;
  },
  markers(s) {
    const out = this.positionMarkers(s);
    if (s.last >= 0) out.push({ id: s.last, kind: "ring" });
    return out;
  },
  moveText(before, move) {
    return move === PASS ? "pass" : null;
  },
  turnHint(s) {
    if (s.over) return "";
    const name = PLAYERS[s.turn].name;
    if (s.placed < 2) return `${name} places a stone.`;
    if (s.passes) return `${PLAYERS[other(s.turn)].name} passed: ${name} places a stone, or passes to end the game.`;
    return `${name} places a stone or passes.`;
  },
  scoreSummary(s, p) {
    return { main: scores(s.board, s.cells)[p], title: "Each group scores 1 + 2 + … for its corners" };
  },
  outcomeLines(s) {
    const sc = scores(s.board, s.cells);
    const why = s.passes >= 2 ? "Both players passed." : "The board is full.";
    const lines = [why, `Black ${sc[BLACK]}, White ${sc[WHITE]}.`];
    if (sc[BLACK] === sc[WHITE]) lines.push(`A tie goes to ${PLAYERS[s.second].name}, who placed the second stone.`);
    return lines;
  },
  boardDecor(board) {
    return [{ texts: board.labels, size: 0.45 }];
  },
};

const swapped = withSwap(game);

// The search leaves passing out (see the header).
const searchGame = {
  ...swapped,
  aiMove: undefined,
  legalMoves: (s) => swapped.legalMoves(s).filter((m) => m !== PASS),
};

swapped.aiMove = (s, opts) => {
  if (s.over) return null;
  if (s.passes && leader(s.board, s.cells, s.second) === s.turn) return PASS;
  return mcts(searchGame, s, opts);
};

export default swapped;

export const internals = { BLACK, WHITE, PASS, scores, leader, playout, isCorner, onBoard };
