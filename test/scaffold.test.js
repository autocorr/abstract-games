import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/scaffold/game.js";
import { newGame, replay } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const N = 9;
const at = (col, row) => row * N + col;
const opts = { size: N };

// A position with the given stones ([col, row] pairs) and `turn` to move.
function position(black, white, turn = 1) {
  const s = newGame(game, opts);
  for (const [c, r] of black) s.cells[at(c, r)] = 1;
  for (const [c, r] of white) s.cells[at(c, r)] = 2;
  s.turn = turn;
  s.swapClosed = true;
  return s;
}

const movesFrom = (s, id) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === id);
const sets = (moves) => moves.map((m) => [m[0], ...m.slice(1).sort((a, b) => a - b)]).sort();

test("Black moves first on an empty board, and each point is one move", () => {
  const s = newGame(game, opts);
  assert.equal(game.toMove(s), 1);
  assert.equal(game.legalMoves(s).length, N * N);
});

test("White may swap on their first turn only: the stone is mirrored and recolored", () => {
  assert.ok(game.legalMoves(replay(game, opts, [[at(1, 4)]]).state).includes("swap"));
  const s = replay(game, opts, [[at(1, 4)], "swap"]).state;
  assert.equal(s.cells[at(1, 4)], 0);
  assert.equal(s.cells[at(4, 1)], 2);
  assert.equal(s.cells.filter(Boolean).length, 1);
  assert.equal(game.toMove(s), 1);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("a point next to two of your groups is filled as part of the move", () => {
  // Black b1 and d1, White b2 and d2. Black c2 makes c1 touch three groups.
  const s = position([[1, 0], [3, 0]], [[1, 1], [3, 1]]);
  assert.deepEqual(movesFrom(s, at(2, 1)), [[at(2, 1), at(2, 0)]]);
  // Black a1 joins b1, and a2 touches that group only: no fill.
  assert.deepEqual(movesFrom(s, at(0, 0)), [[at(0, 0)]]);
});

test("fills continue while new points touch two groups", () => {
  // Black b1 and d2, White b2 and d3. Black c3 fills c2 (next to c3 and d2),
  // and then c1 (next to c2 and b1), which touched one group before.
  const s = position([[1, 0], [3, 1]], [[1, 1], [3, 2]]);
  assert.deepEqual(movesFrom(s, at(2, 2)), [[at(2, 2), at(2, 1), at(2, 0)]]);
});

test("the order of fills can change which points are filled", () => {
  // White a2, d1 e1, and White plays b1: a1, b2 and c1 touch two groups;
  // filling a1 or b2 joins b1 to a2 and drops the other.
  const s = position([[2, 2], [8, 8]], [[0, 1], [3, 0], [4, 0]], 2);
  const moves = movesFrom(s, at(1, 0));
  assert.deepEqual(sets(moves), sets([[at(1, 0), at(0, 0), at(2, 0)], [at(1, 0), at(1, 1), at(2, 0)]]));
});

test("a connection made by a fill wins", () => {
  // Black's b column is broken at b5. Black c5 makes b5, c4 and c6 touch
  // two groups each. Filling b5 first leaves no more; filling c4 or c6
  // first leaves one more. Every way, the edges connect.
  const black = [];
  for (let r = 0; r < N; r++) if (r !== 4) black.push([1, r]);
  const s = position(black, [[5, 5], [6, 6]]);
  const moves = movesFrom(s, at(2, 4));
  assert.deepEqual(sets(moves), sets([
    [at(2, 4), at(1, 4)],
    [at(2, 4), at(2, 3), at(1, 4)],
    [at(2, 4), at(2, 5), at(1, 4)],
    [at(2, 4), at(2, 3), at(2, 5)],
  ]));
  for (const move of moves) {
    const t = game.clone(s);
    game.applyMove(t, move);
    assert.deepEqual(game.outcome(t), { winner: 1 });
    assert.deepEqual(game.legalMoves(t), []);
  }
});

test("White connects left and right", () => {
  const white = [];
  for (let c = 0; c < N - 1; c++) white.push([c, 3]);
  const s = position([[0, 0]], white, 2);
  game.applyMove(s, [at(N - 1, 3)]);
  assert.deepEqual(game.outcome(s), { winner: 2 });
});

test("random games and playouts never end in a draw", () => {
  for (let g = 0; g < 30; g++) {
    const rng = seededRng(g);
    const s = newGame(game, opts);
    while (!game.outcome(s)) {
      const ms = game.legalMoves(s);
      game.applyMove(s, ms[Math.floor(rng() * ms.length)]);
    }
    assert.ok(game.outcome(s).winner > 0);
    assert.ok(game.playout(newGame(game, opts), rng) > 0);
  }
});

test("the AI takes an immediate win", () => {
  const black = [];
  for (let r = 0; r < N; r++) if (r !== 4) black.push([1, r]);
  const s = position(black, [[5, 5], [6, 6]]);
  const t = game.clone(s);
  game.applyMove(t, game.aiMove(s, {}));
  assert.equal(game.outcome(t).winner, 1);
});
