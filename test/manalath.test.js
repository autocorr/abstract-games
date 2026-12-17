import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/manalath/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, CELLS, pocketOf, analyze } = internals;

const at = (s, q, r) => s.board.at(q, r);
// Stones of `color` on the cells at axial coords, without playing them.
function put(s, color, coords) {
  for (const [q, r] of coords) s.cells[at(s, q, r)] = color;
}
const row = (r, q0, n) => Array.from({ length: n }, (_, i) => [q0 + i, r]);

test("White starts and may place either color on any empty cell", () => {
  const s = newGame(game, {});
  assert.equal(CELLS, 61);
  assert.equal(s.board.size, CELLS + 2, "two pockets");
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.legalMoves(s).length, 2 * CELLS);
  game.applyMove(s, [30]);
  assert.equal(s.cells[30], WHITE);
  assert.equal(game.toMove(s), BLACK);
  game.applyMove(s, [pocketOf(WHITE), 31]);
  assert.equal(s.cells[31], WHITE, "Black placed a white stone");
  assert.equal(game.toMove(s), WHITE);
});

test("no group may grow past five", () => {
  const s = newGame(game, {});
  put(s, WHITE, row(0, -2, 3));   // three white
  put(s, WHITE, row(0, 2, 2));    // two white, a gap at (1, 0)
  const gap = at(s, 1, 0);
  const moves = game.legalMoves(s).map((m) => m.join(","));
  assert.ok(!moves.includes(`${gap}`), "white in the gap would make six");
  assert.ok(moves.includes(`${pocketOf(BLACK)},${gap}`), "black fits there");
  // Every random game keeps every group at five or less.
  const rng = seededRng(3);
  for (let g = 0; g < 20; g++) {
    const t = newGame(game, {});
    while (!game.outcome(t)) {
      const ms = game.legalMoves(t);
      game.applyMove(t, ms[Math.floor(rng() * ms.length)]);
      assert.ok(analyze(t.board, t.cells).size.every((n) => n <= 5));
    }
  }
});

test("ending your turn with your own quint wins, with your own quart loses", () => {
  let s = newGame(game, {});
  put(s, WHITE, row(0, -2, 4));
  game.applyMove(s, [at(s, 2, 0)]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "quint");

  s = newGame(game, {});
  put(s, WHITE, row(0, -2, 3));
  game.applyMove(s, [at(s, 1, 0)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "quart");
});

test("only the mover's color is checked", () => {
  const s = newGame(game, {});
  put(s, BLACK, row(0, -2, 3));
  // White makes a black quart: play goes on, and Black must deal with it.
  game.applyMove(s, [pocketOf(BLACK), at(s, 1, 0)]);
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), BLACK);
});

test("a quart the opponent gave you loses unless you grow it to a quint", () => {
  const base = newGame(game, {});
  put(base, BLACK, row(0, -2, 3));
  game.applyMove(base, [pocketOf(BLACK), at(base, 1, 0)]);   // White gives Black a quart

  // Black plays elsewhere: the quart came first, so Black loses.
  let s = game.clone(base);
  game.applyMove(s, [at(s, 0, 4)]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "givenQuart");

  // Black makes a quint elsewhere: the quart still came first.
  s = game.clone(base);
  put(s, BLACK, row(-3, 0, 4));
  game.applyMove(s, [at(s, 4, -3)]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });

  // Black grows the quart into a quint and wins.
  s = game.clone(base);
  game.applyMove(s, [at(s, 2, 0)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "quint");
});

test("a quint the opponent gave you wins at the end of your turn", () => {
  const s = newGame(game, {});
  put(s, BLACK, row(0, -2, 4));
  game.applyMove(s, [pocketOf(BLACK), at(s, 2, 0)]);   // White gives Black a quint
  assert.equal(game.outcome(s), null);
  put(s, BLACK, row(-3, 0, 3));
  game.applyMove(s, [at(s, 3, -3)]);   // even with a new black quart
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "givenQuint");
});

test("with no placement you pass, and two passes draw", () => {
  const s = newGame(game, {});
  s.cells.fill(WHITE);   // a full board
  assert.deepEqual(game.legalMoves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
  assert.deepEqual(game.legalMoves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "passes");
});

test("playouts end with a valid result", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = newGame(game, {});
    game.applyMove(s, [30]);
    const winner = game.playout(s, seededRng(seed));
    assert.ok([0, WHITE, BLACK].includes(winner));
    assert.deepEqual(game.outcome(s), { winner });
    assert.ok(analyze(s.board, s.cells).size.every((n) => n <= 5));
  }
});

test("the log names the opponent's color only", () => {
  const s = newGame(game, {});
  const name = s.board.cells[30].tags.name;
  assert.equal(describeMove(game, s, [30], null), name);
  assert.equal(describeMove(game, s, [pocketOf(BLACK), 30], null), `black ${name}`);
});
