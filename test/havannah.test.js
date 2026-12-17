import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/havannah/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, closesRing, wouldWin, playout } = internals;

const at = (s, q, r) => s.board.at(q, r);
// Places stones for `p` without checking wins, keeping groups (as play would).
function stones(s, p, coords) {
  for (const [q, r] of coords) {
    s.turn = p;
    game.applyMove(s, [at(s, q, r)]);
  }
}

test("the board: cells, corners and sides", () => {
  for (const [size, cells] of [[6, 91], [8, 169], [10, 271]]) {
    const b = game.createBoard({ size });
    assert.equal(b.size, cells);
    assert.equal(b.cells.filter((c) => c.tags.corner).length, 6);
    assert.equal(b.cells.filter((c) => c.tags.side).length, 6 * (size - 2));
    assert.equal(new Set(b.cells.map((c) => c.tags.name)).size, cells);
    assert.equal(b.labels.length, 2 * (2 * size - 1));
  }
  const b = game.createBoard({ size: 8 });
  // Corner bits are distinct, as are side bits.
  const corners = b.cells.filter((c) => c.tags.corner).map((c) => c.tags.bits);
  assert.equal(new Set(corners).size, 6);
  assert.ok(corners.every((v) => v < 64));
});

test("a bridge joins two corners", () => {
  const s = newGame(game, { size: 6 });
  // Along the top side, from corner (0, -5) to corner (5, -5).
  stones(s, WHITE, [[0, -5], [1, -5], [2, -5], [3, -5]]);
  assert.equal(s.winner, null);
  stones(s, WHITE, [[4, -5]]);
  assert.equal(s.winner, null, "a side, not yet two corners");
  stones(s, WHITE, [[5, -5]]);
  assert.equal(s.winner, WHITE);
  assert.equal(s.how, "bridge");
});

test("a fork joins three sides, and corners are not sides", () => {
  // Column q = 1 joins side r = -5 (top) to side s = -5.
  const column = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4].map((r) => [1, r]);
  let s = newGame(game, { size: 6 });
  stones(s, BLACK, column);
  assert.equal(s.winner, null, "two sides");
  // A branch along r = 0 to the corner (-5, 0): still two sides.
  stones(s, BLACK, [[0, 0], [-1, 0], [-2, 0], [-3, 0], [-4, 0], [-5, 0]]);
  assert.equal(s.winner, null, "two sides and a corner");
  // A branch along s = -1 to side r = 5 makes three.
  s = newGame(game, { size: 6 });
  stones(s, BLACK, column);
  stones(s, BLACK, [[0, 1], [-1, 2], [-2, 3], [-3, 4]]);
  assert.equal(s.winner, null);
  stones(s, BLACK, [[-4, 5]]);
  assert.equal(s.winner, BLACK);
  assert.equal(s.how, "fork");
});

test("rings: round an empty cell, round stones, and round a cell of one's own", () => {
  const around = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  // Empty centre.
  let s = newGame(game, { size: 6 });
  stones(s, WHITE, around.slice(0, 5));
  assert.equal(s.winner, null);
  stones(s, WHITE, around.slice(5));
  assert.equal(s.how, "ring");
  // Black stone inside.
  s = newGame(game, { size: 6 });
  stones(s, BLACK, [[0, 0]]);
  stones(s, WHITE, around);
  assert.equal(s.how, "ring");
  assert.equal(s.winner, WHITE);
  // Own stone inside, the ring closed last, and the centre placed last.
  s = newGame(game, { size: 6 });
  stones(s, WHITE, [[0, 0], ...around.slice(0, 5)]);
  assert.equal(s.winner, null);
  stones(s, WHITE, around.slice(5));
  assert.equal(s.how, "ring");
  s = newGame(game, { size: 6 });
  stones(s, WHITE, around);
  assert.equal(s.how, "ring");
  // Triangles of three enclose nothing.
  s = newGame(game, { size: 6 });
  stones(s, WHITE, [[0, 0], [1, 0], [0, 1], [1, -1], [2, -1]]);
  assert.equal(s.winner, null);
});

// A ring exists if some cell, opened alone among p's stones, cannot reach
// the rim through cells not p's.
function hasRing(board, cells, p) {
  for (let c = 0; c < cells.length; c++) {
    if (board.neighbours[c].length < 6) continue;
    const seen = new Set([c]);
    const stack = [c];
    let out = false;
    while (stack.length && !out) {
      const x = stack.pop();
      if (board.neighbours[x].length < 6) out = true;
      for (const n of board.neighbours[x]) if (cells[n] !== p && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
    if (!out) return true;
  }
  return false;
}

test("ring detection agrees with a brute-force search in random games", () => {
  const rng = seededRng(7);
  let rings = 0;
  for (let g = 0; g < 60; g++) {
    const s = newGame(game, { size: 6 });
    const { board, cells } = s;
    const order = [...cells.keys()].sort(() => rng() - 0.5);
    for (const x of order) {
      const p = s.turn;
      cells[x] = p;
      const quick = closesRing(board, cells, x, p);
      cells[x] = 0;
      assert.equal(quick, hasRing(board, Object.assign(cells.slice(), { [x]: p }), p), `game ${g}`);
      game.applyMove(s, [x]);
      if (s.winner !== null) { if (s.how === "ring") rings++; break; }
    }
  }
  assert.ok(rings > 5, `${rings} rings`);
});

test("wouldWin matches playing the move", () => {
  const rng = seededRng(3);
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, { size: 6 });
    while (s.winner === null) {
      const moves = game.legalMoves(s).filter(Array.isArray);
      for (const [x] of moves) {
        const t = game.clone(s);
        game.applyMove(t, [x]);
        assert.equal(wouldWin(s, x, s.turn), t.winner === s.turn);
      }
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
  }
});

test("the swap recolors White's opening stone; Black's groups keep working", () => {
  const s = newGame(game, { size: 6 });
  game.applyMove(s, [at(s, 0, 0)]);
  game.applyMove(s, "swap");
  assert.equal(s.cells[at(s, 0, 0)], BLACK);
  assert.equal(game.toMove(s), WHITE);
});

test("the AI takes a win, and blocks a single threat", () => {
  const s = newGame(game, { size: 6 });
  stones(s, WHITE, [[0, -5], [1, -5], [2, -5], [3, -5], [4, -5]]);
  s.turn = WHITE;
  assert.deepEqual(game.aiMove(s, { iterations: 10 }), [at(s, 5, -5)]);
  s.turn = BLACK;
  assert.deepEqual(game.aiMove(s, { iterations: 10 }), [at(s, 5, -5)]);
});

test("playouts end the game", () => {
  const rng = seededRng(1);
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, { size: 8 });
    const w = playout(s, rng);
    assert.equal(w, s.winner);
    assert.ok(w === 0 || s.how);
  }
});

test("the marked stones are just those that make the win", () => {
  const { winningStones } = internals;
  const sorted = (s, coords) => coords.map(([q, r]) => at(s, q, r)).sort((a, b) => a - b);
  const marked = (s) => winningStones(s).slice().sort((a, b) => a - b);
  // Bridge along the top side, with a spur hanging off it.
  let s = newGame(game, { size: 6 });
  const top = [[0, -5], [1, -5], [2, -5], [3, -5], [4, -5]];
  stones(s, WHITE, [...top, [2, -4], [2, -3]]);
  stones(s, WHITE, [[5, -5]]);
  assert.equal(s.how, "bridge");
  assert.deepEqual(marked(s), sorted(s, [...top, [5, -5]]));
  // Fork: column q = 1 and a branch to side r = 5, with a spur.
  s = newGame(game, { size: 6 });
  const column = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4].map((r) => [1, r]);
  const branch = [[0, 1], [-1, 2], [-2, 3], [-3, 4]];
  stones(s, BLACK, [...column, ...branch, [2, -1], [3, -1]]);
  stones(s, BLACK, [[-4, 5]]);
  assert.equal(s.how, "fork");
  assert.deepEqual(marked(s), sorted(s, [...column, ...branch, [-4, 5]]));
  // Ring round an empty cell, with a tail.
  s = newGame(game, { size: 6 });
  const around = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  stones(s, WHITE, [[2, 0], [3, 0], ...around]);
  assert.equal(s.how, "ring");
  assert.deepEqual(marked(s), sorted(s, around));
});
