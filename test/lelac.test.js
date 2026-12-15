import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/lelac/game.js";
import { newGame, moveKey, CHANCE, randomPlayout } from "../common/engine.js";
import { playAndDescribe } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { SOUTH: S, NORTH: N, seedsOn } = internals;

// A position with the given seeds per pit, `turn` to move.
function position(pits, { turn = S } = {}) {
  const s = newGame(game);
  s.pits = Uint8Array.from(pits);
  s.turn = turn;
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).sort();
const text = (s, m) => playAndDescribe(game, s, m).entry.text;

test("ten pits of one seed; South rolls first, then picks a pit", () => {
  const s = newGame(game);
  assert.deepEqual(Array.from(s.pits), Array(10).fill(1));
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), S);
  game.applyMove(s, "roll:3");
  assert.equal(game.toMove(s), S);
  assert.deepEqual(keys(s), ["0", "1", "2", "3", "4"]);
});

test("only the mover's pits with seeds may be chosen", () => {
  const s = position([0, 2, 0, 0, 1, 3, 1, 1, 1, 1], { turn: N });
  game.applyMove(s, "roll:1");
  assert.deepEqual(keys(s), ["5", "6", "7", "8", "9"]);
  const t = position([0, 2, 0, 0, 1, 3, 1, 1, 1, 1]);
  game.applyMove(t, "roll:1");
  assert.deepEqual(keys(t), ["1", "4"]);
});

test("a single seed ends the turn; seeds wrap counter-clockwise round the ring", () => {
  const s = newGame(game);
  game.applyMove(s, "roll:5");
  assert.equal(text(s, [4]), "E–e");
  assert.deepEqual(Array.from(s.pits), [1, 1, 1, 1, 0, 1, 1, 1, 1, 2]);
  assert.equal(s.turn, N);
  game.applyMove(s, "roll:2");
  game.applyMove(s, [9]);
  assert.equal(s.turn, N, "two seeds: the turn goes on");
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(Array.from(s.pits), [1, 2, 1, 1, 0, 1, 1, 1, 1, 1]);
  assert.equal(text(s, "roll:5"), "rolled 5: e–E");
  assert.equal(s.pits[9], 0);
  assert.equal(s.pits[4], 1);
  assert.equal(s.turn, S);
  assert.equal(game.toMove(s), CHANCE);
});

test("each seed of the pit gets its own roll", () => {
  const s = position([4, 0, 0, 0, 0, 1, 1, 1, 1, 2]);
  game.applyMove(s, "roll:1");
  game.applyMove(s, [0]);
  for (const r of [2, 3]) {
    assert.equal(game.toMove(s), CHANCE);
    assert.deepEqual(game.legalMoves(s).length, 6);
    game.applyMove(s, "roll:" + r);
    assert.equal(s.turn, S);
  }
  game.applyMove(s, "roll:4");
  assert.deepEqual(Array.from(s.pits), [0, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
  assert.equal(s.turn, N);
});

test("you win with all ten seeds on your half at the end of your turn", () => {
  const s = position([2, 0, 3, 0, 0, 0, 0, 0, 0, 5], { turn: N });
  game.applyMove(s, "roll:2");
  game.applyMove(s, [9]);
  for (let k = 0; k < 4; k++) game.applyMove(s, "roll:1");
  assert.equal(seedsOn(s.pits, S), 10);
  assert.equal(game.outcome(s), null, "all ten on South's half after North's turn does not win");
  game.applyMove(s, "roll:1");
  game.applyMove(s, [2]);
  assert.equal(game.outcome(s), null, "mid-turn");
  game.applyMove(s, "roll:1");
  game.applyMove(s, "roll:2");
  assert.deepEqual(Array.from(s.pits), [6, 1, 0, 2, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(game.outcome(s), { winner: S });
  assert.deepEqual(game.legalMoves(s), []);
});

test("a winner only at the turn's end, and North can win too", () => {
  const s = position([0, 0, 0, 0, 0, 2, 0, 0, 7, 1], { turn: N });
  game.applyMove(s, "roll:1");
  game.applyMove(s, [5]);
  assert.equal(game.outcome(s), null);
  game.applyMove(s, "roll:4");
  assert.deepEqual(game.outcome(s), { winner: N });
});

test("rollouts and the search finish", () => {
  const rng = seededRng(7);
  for (let k = 0; k < 50; k++) assert.ok([S, N].includes(game.playout(newGame(game), rng)));
  for (let k = 0; k < 20; k++) assert.ok([S, N].includes(randomPlayout(game, newGame(game), rng)));
  const s = newGame(game);
  game.applyMove(s, "roll:4");
  const move = mcts(game, s, { iterations: 300, rng: seededRng(1) });
  assert.ok(keys(s).includes(moveKey(move)));
});
