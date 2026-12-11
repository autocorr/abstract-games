import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/oware/game.js";
import { SOUTH, NORTH } from "../common/mancala.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { positionKey } = game.mancala;
const store = (s, p) => s.pits[p === SOUTH ? 12 : 13];
const houses = (s) => [...s.pits.slice(0, 12)];
const A = 0, B = 1, C = 2, D = 3, E = 4, F = 5;
const a = 6, b = 7, c = 8, d = 9, e = 10, f = 11;

// A position with South's houses A-F and North's a-f, `turn` to move.
function position(south, north, turn = SOUTH, scores = [0, 0]) {
  const s = newGame(game, {});
  s.pits.set([...south, ...north, ...scores]);
  s.turn = turn;
  s.seen = { key: positionKey(s), prev: null };
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).sort();

test("the start: four seeds a house, South moves first from any house", () => {
  const s = newGame(game, {});
  assert.deepEqual(houses(s), Array(12).fill(4));
  assert.equal(game.toMove(s), SOUTH);
  assert.deepEqual(keys(s), ["0", "1", "2", "3", "4", "5"]);
  const names = s.board.cells.map((cell) => cell.tags.name);
  assert.deepEqual(names.slice(0, 12), ["A", "B", "C", "D", "E", "F", "a", "b", "c", "d", "e", "f"]);
});

test("sowing goes counter-clockwise, from F on to North's a", () => {
  const s = newGame(game, {});
  game.applyMove(s, [E]);
  assert.deepEqual(houses(s), [4, 4, 4, 4, 0, 5, 5, 5, 5, 4, 4, 4]);
  assert.equal(s.turn, NORTH);
  game.applyMove(s, [f]);
  assert.deepEqual(houses(s), [5, 5, 5, 5, 0, 5, 5, 5, 5, 4, 4, 0]);
});

test("sowing 12 or more skips the house emptied", () => {
  const s = position([0, 0, 12, 0, 0, 1], [1, 1, 1, 1, 1, 1]);
  game.applyMove(s, [C]);
  // Every other house gets one; the twelfth seed goes past C into D.
  assert.deepEqual(houses(s), [1, 1, 0, 2, 1, 2, 2, 2, 2, 2, 2, 2]);
  const t = position([0, 0, 23, 0, 0, 1], [1, 1, 1, 1, 1, 1]);
  game.applyMove(t, [C]);
  assert.equal(t.pits[C], 0);
  assert.equal(houses(t).reduce((x, y) => x + y, 0), 23 + 7);
});

test("the Wikipedia example: sowing E captures e, d and c but not b or a", () => {
  const s = position([3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2]);
  const info = game.applyMove(s, [E]);
  assert.deepEqual(info.caught, [e, d, c]);
  assert.equal(store(s, SOUTH), 9);
  assert.deepEqual(houses(s), [3, 1, 4, 0, 0, 3, 2, 4, 0, 0, 0, 2]);
  assert.equal(game.moveText(position([3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2]), [E], info), "E (captures 9)");
});

test("a capture chain stops at the opponent's first house", () => {
  // North sows f into A (3) and B (2): both are captured, and the chain
  // stops at A without wrapping round to North's own f.
  const s = position([2, 1, 0, 0, 0, 3], [0, 0, 0, 0, 0, 2], NORTH);
  const info = game.applyMove(s, [f]);
  assert.deepEqual(info.caught, [B, A]);
  assert.deepEqual(houses(s).slice(0, 6), [0, 0, 0, 0, 0, 3]);
  assert.equal(store(s, NORTH), 5);
});

test("grand slam: capturing every opposing seed is legal but captures nothing", () => {
  const s = position([1, 0, 0, 0, 0, 2], [1, 2, 0, 0, 0, 0]);
  const info = game.applyMove(s, [F]);
  assert.ok(info.slam);
  assert.deepEqual(info.caught, []);
  assert.deepEqual(houses(s), [1, 0, 0, 0, 0, 0, 2, 3, 0, 0, 0, 0]);
  assert.equal(store(s, SOUTH), 0);
  assert.equal(game.moveText(position([1, 0, 0, 0, 0, 2], [1, 2, 0, 0, 0, 0]), [F], info), "F (grand slam: no capture)");
});

test("feeding: with the opponent out of seeds, only moves that reach them", () => {
  const s = position([3, 0, 2, 0, 2, 0], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(keys(s), ["4"]);
});

test("unable to feed: the mover captures their own seeds and the game ends", () => {
  // South sows F into a, leaving South empty; North's one seed cannot
  // reach South's side, so North captures it and the game ends.
  const s = position([0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0], SOUTH, [22, 24]);
  game.applyMove(s, [F]);
  assert.equal(s.reason, "stuck");
  assert.equal(store(s, NORTH), 25);
  assert.deepEqual(game.outcome(s), { winner: NORTH });
  assert.deepEqual(game.legalMoves(s), []);
});

test("25 seeds wins; 24 each is a draw", () => {
  const s = position([0, 0, 0, 0, 0, 1], [1, 5, 5, 5, 5, 3], SOUTH, [24, 0]);
  game.applyMove(s, [F]);
  assert.equal(s.reason, "score");
  assert.deepEqual(game.outcome(s), { winner: SOUTH });
  // South's F into a would take all of North's seeds: a grand slam, no
  // capture. North cannot then reach South, so takes its two: 24 each.
  const t = position([0, 0, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0], SOUTH, [24, 22]);
  game.applyMove(t, [F]);
  assert.equal(t.reason, "stuck");
  assert.equal(store(t, NORTH), 24);
  assert.deepEqual(game.outcome(t), { winner: 0 });
});

test("a position seen a third time ends the game; each side takes its seeds", () => {
  const rng = seededRng(7);
  let cycles = 0;
  for (let g = 0; g < 400 && cycles < 5; g++) {
    const s = newGame(game, {});
    const keys = [positionKey(s)];
    while (!game.outcome(s)) {
      const ms = game.legalMoves(s);
      game.applyMove(s, ms[Math.floor(rng() * ms.length)]);
      if (!game.outcome(s)) keys.push(positionKey(s));
    }
    // No position came up three times before the end.
    const counts = new Map();
    for (const k of keys) counts.set(k, (counts.get(k) || 0) + 1);
    assert.ok([...counts.values()].every((n) => n <= 2));
    if (s.reason !== "cycle") continue;
    cycles++;
    // The last position (recorded before the sweep) is its third time.
    assert.equal(counts.get(s.seen.key), 2);
    assert.equal(store(s, SOUTH) + store(s, NORTH), 48);
    assert.ok(houses(s).every((n) => n === 0));
  }
  assert.ok(cycles > 0, "some random games end in a cycle");
});

test("the AI takes a winning capture", () => {
  const s = position([3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2], SOUTH, [16, 8]);
  const move = mcts(game, s, { timeMs: 200, rng: seededRng(1) });
  assert.deepEqual(move, [E]);
});
