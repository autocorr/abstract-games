import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/yavalath/game.js";
import { winningCells } from "../common/four-not-three.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const at = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;

// A position with the given stones (names), `turn` to move, swap closed.
function position(black, white, turn = 1) {
  const s = newGame(game, {});
  for (const n of black) s.cells[at(s, n)] = 1;
  for (const n of white) s.cells[at(s, n)] = 2;
  s.empty -= black.length + white.length;
  s.turn = turn;
  s.swapClosed = true;
  return s;
}

// Cells along the middle row: a5 .. i5.
test("four in a row wins", () => {
  const s = position(["a5", "b5", "c5"], ["e1"]);
  game.applyMove(s, [at(s, "d5")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.deepEqual(game.legalMoves(s), []);
});

test("exactly three in a row loses", () => {
  const s = position(["a5", "b5"], []);
  game.applyMove(s, [at(s, "c5")]);
  assert.deepEqual(game.outcome(s), { winner: 2 });
});

test("three and four made by the same stone wins", () => {
  // d5 completes a5-d5 along the row and a three along another axis.
  const s = position(["a5", "b5", "c5"], []);
  const d5 = at(s, "d5");
  const { nbr } = s.board;
  s.cells[nbr[6 * d5 + 1]] = 1;
  s.cells[nbr[6 * nbr[6 * d5 + 1] + 1]] = 1;
  game.applyMove(s, [d5]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("a gap keeps lines apart: two and one make no three", () => {
  const s = position(["a5", "b5", "d5"], []);
  game.applyMove(s, [at(s, "f5")]);
  assert.equal(game.outcome(s), null);
  // Filling the gap makes five: a win.
  game.applyMove(s, [at(s, "e5")]);
  game.applyMove(s, [at(s, "c5")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("the opponent's stones break a line", () => {
  const s = position(["a5", "b5"], ["c5"]);
  game.applyMove(s, [at(s, "d5")]);
  assert.equal(game.outcome(s), null);
});

test("swap recolours Black's opening stone and Black moves next", () => {
  const s = newGame(game, {});
  const e5 = at(s, "e5");
  game.applyMove(s, [e5]);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[e5], 2);
  assert.equal(game.toMove(s), 1);
});

test("the AI wins at once, and blocks a single threat safely", () => {
  const win = position(["a5", "b5", "c5"], ["e1"]);
  assert.deepEqual(game.aiMove(win, {}), [at(win, "d5")]);
  const block = position(["g1"], ["a5", "b5", "c5"]);
  assert.deepEqual(winningCells(block, 2), [at(block, "d5")]);
  assert.deepEqual(game.aiMove(block, {}), [at(block, "d5")]);
});

test("the AI avoids a forced loss: it does not make three", () => {
  const s = position(["e5", "f5", "e1", "e2"], ["a5", "a9", "i1", "h2"]);
  const rng = seededRng(3);
  const move = mcts(game, s, { iterations: 2000, rng });
  const t = game.clone(s);
  game.applyMove(t, move);
  assert.notDeepEqual(game.outcome(t), { winner: 2 });
});
