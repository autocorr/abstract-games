// The AI of Sea Battle Tafl: alpha-beta (common/ai/board-search.js) on a board
// made for it. Pure: no DOM.
//
// A win at the next move, by the treasure ship reaching the edge or the fourth
// attacker closing in on it, is told without trying the moves. Other positions
// are judged by the evaluation (evaluate.js).
//
// Sides are 0 (Black) and 1 (White).

import { boardSearch, fromOf, toOf, CAPTURES, LIMIT, lost, randomKeys } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";
import { evaluator } from "./evaluate.js";
import { N, BLACK, WHITE, SHIP, TREASURE, QUIET_LIMIT, LINES, NEAR, ownerOf, onEdge, sandwiched, surrounded, enclosed } from "./rules.js";

const SIZE = N * N;
const SHIP_MOVE = 1 << 16;   // in a move's own part: the treasure ship's

// What going round in a circle is worth to Black: it wins, if White keeps to it.
const CYCLE = LIMIT + 100000;
// From this many plies without a capture, a position's keys tell their number,
// as the draw comes within the search's reach.
const COUNTED = QUIET_LIMIT - 24;

// Two 32-bit Zobrist keys: by cell value and square, for White to move, and by
// plies without a capture.
const rng = seededRng(1), keys = (n) => randomKeys(n, rng);
const pieceKeys = [keys((TREASURE + 1) * SIZE), keys((TREASURE + 1) * SIZE)];
const sideKeys = keys(2), quietKeys = [keys(QUIET_LIMIT + 1), keys(QUIET_LIMIT + 1)];

// Black's piece that can close in on the treasure ship from the one side left
// open, as a move, or 0.
function closingMove(cells, ship) {
  const near = NEAR[ship];
  let gap = -1;
  for (let i = 0; i < 4; i++) {
    if (cells[near[i]] === BLACK) continue;
    if (gap >= 0 || cells[near[i]]) return 0;
    gap = near[i];
  }
  for (let d = 0; d < 4; d++) {
    const from = firstPiece(cells, LINES[gap][d]);
    if (from >= 0 && cells[from] === BLACK) return from | gap << 8 | captures(cells, gap, BLACK);
  }
  return 0;
}

// The treasure ship's move to the edge, or 0.
function escapingMove(cells, ship) {
  for (let d = 0; d < 4; d++) {
    const line = LINES[ship][d];
    if (firstPiece(cells, line) < 0) return ship | line[line.length - 1] << 8 | SHIP_MOVE;
  }
  return 0;
}

// The square of the first piece on a line, or -1 if it is empty.
function firstPiece(cells, line) {
  for (let i = 0; i < line.length; i++) if (cells[line[i]]) return line[i];
  return -1;
}

// CAPTURES if a piece v landing on `to` captures, else 0.
function captures(cells, to, v) {
  for (let d = 0; d < 4; d++) {
    const line = LINES[to][d];
    if (line.length > 1 && cells[line[0]] === 3 - v && cells[line[1]] === v) return CAPTURES;
  }
  return 0;
}

// The squares beside each, straight or diagonally.
const AROUND = NEAR.map((near, id) => [...new Set(near.flatMap((n) => [n, ...NEAR[n]]))]
  .filter((n) => n !== id && Math.abs(n % N - id % N) < 2 && Math.abs(n - id) < 2 * N - 1));

// A position to search from.
export function searchBoard(s) {
  const cells = s.cells.slice(), judge = evaluator(cells);
  let side = 0, quiet = s.quiet, ship = cells.indexOf(TREASURE), h1 = 0, h2 = 0;
  let over = false;   // the last move won
  const toggle = (v, id) => { h1 ^= pieceKeys[0][v * SIZE + id]; h2 ^= pieceKeys[1][v * SIZE + id]; };
  const turn = () => { side ^= 1; h1 ^= sideKeys[0]; h2 ^= sideKeys[1]; };
  const setUp = (player, at) => {
    h1 = h2 = side = 0;
    for (let id = 0; id < SIZE; id++) if (at(id)) toggle(at(id), id);
    if (player === WHITE) turn();
  };

  // The keys of the positions before this one, since the last capture at the
  // least: the game's (s.seen ends with the current one), then the search's.
  const past1 = [], past2 = [];
  for (const text of s.seen.slice(0, -1)) {
    setUp(text.charCodeAt(0), (id) => text.charCodeAt(id + 1));
    past1.push(h1); past2.push(h2);
  }
  const root = past1.length;
  setUp(s.turn, (id) => cells[id]);

  const add = (v, id) => { cells[id] = v; toggle(v, id); judge.add(v, id); };
  const remove = (v, id) => { cells[id] = 0; toggle(v, id); judge.remove(v, id); };

  const undo = [];
  function play(m) {
    const from = fromOf(m), to = toOf(m), v = cells[from];
    let captured = 0;   // directions, as bits
    past1.push(h1); past2.push(h2);
    if (v === TREASURE) {
      moveShip(to);
      over = onEdge(to);
    } else {
      remove(v, from);
      add(v, to);
      if (m & CAPTURES) for (let d = 0; d < 4; d++) {
        const id = sandwiched(cells, to, d);
        if (id >= 0) { remove(3 - v, id); captured |= 1 << d; }
      }
      over = v === BLACK && (surrounded(cells, ship) || (captured !== 0 || linked(to)) && enclosed(cells));
    }
    undo.push(quiet, captured);
    quiet = captured ? 0 : quiet + 1;
    turn();
  }
  function unplay(m) {
    const from = fromOf(m), to = toOf(m), v = cells[to], captured = undo.pop();
    turn();
    quiet = undo.pop();
    over = false;
    past1.pop(); past2.pop();
    if (v === TREASURE) return moveShip(from);
    for (let d = 0; d < 4; d++) if (captured >> d & 1) add(3 - v, LINES[to][d][0]);
    remove(v, to);
    add(v, from);
  }
  function moveShip(to) {
    toggle(TREASURE, ship); toggle(TREASURE, to);
    cells[ship] = 0; cells[to] = TREASURE;
    ship = to;
    judge.moveShip(to);
  }

  // As after a capture, no earlier position can come up again.
  const pass = () => { undo.push(quiet); quiet = 0; turn(); };
  const unpass = () => { turn(); quiet = undo.pop(); };

  // Whether a black piece on `id` can be part of a ring around White: such a
  // piece has two others beside it, straight or diagonally.
  function linked(id) {
    let n = 0;
    for (let i = 0; i < AROUND[id].length; i++) if (cells[AROUND[id][i]] === BLACK) n++;
    return n > 1;
  }

  function generate(out, at) {
    const player = side + 1;
    for (let from = 0; from < SIZE; from++) {
      const v = cells[from];
      if (ownerOf(v) !== player) continue;
      for (let d = 0; d < 4; d++) {
        const line = LINES[from][d];
        for (let i = 0; i < line.length && !cells[line[i]]; i++) {
          out[at++] = from | line[i] << 8 | (v & SHIP ? SHIP_MOVE : captures(cells, line[i], v));
        }
      }
    }
    return at;
  }

  // Whether the position has come up before: in the search, where a circle can
  // go on for ever, or for the third time in all.
  function repeated() {
    let times = 1;
    for (let i = past1.length - 2, back = quiet - 2; i >= 0 && back >= 0; i -= 2, back -= 2) {
      if (past1[i] === h1 && past2[i] === h2 && (i >= root || ++times === 3)) return true;
    }
    return false;
  }

  return {
    cells, play, unplay, pass, unpass, generate,
    side: () => side,
    winningMove: () => (side ? escapingMove(cells, ship) : closingMove(cells, ship)),
    verdict(ply) {
      if (over) return lost(ply);
      if (repeated()) return side ? -CYCLE : CYCLE;
      return quiet >= QUIET_LIMIT ? 0 : null;
    },
    score: () => judge.score(side),
    key1: () => (quiet < COUNTED ? h1 : h1 ^ quietKeys[0][quiet]),
    key2: () => (quiet < COUNTED ? h2 : h2 ^ quietKeys[1][quiet]),
  };
}

// The best move found from `s` as [from, to], or null if there is none; the
// limits are boardSearch's.
export const chooseMove = (s, limits) => (s.winner === null ? boardSearch(searchBoard(s), { lateMoves: 12, ...limits }) : null);
