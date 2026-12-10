import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/squava/game.js";
import { winningCells } from "../common/four-not-three.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const at = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;

// A position with the given stones (names), `turn` to move.
function position(cross, circle, turn = 1) {
  const s = newGame(game, {});
  for (const n of cross) s.cells[at(s, n)] = 1;
  for (const n of circle) s.cells[at(s, n)] = 2;
  s.empty -= cross.length + circle.length;
  s.turn = turn;
  return s;
}

test("four in a row wins, along a rank or a diagonal", () => {
  const s = position(["a1", "b1", "c1"], ["e5"]);
  game.applyMove(s, [at(s, "d1")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.deepEqual(game.legalMoves(s), []);
  const d = position(["b2", "c3", "d4"], ["a5"]);
  game.applyMove(d, [at(d, "e5")]);
  assert.deepEqual(game.outcome(d), { winner: 1 });
});

test("exactly three in a row loses, along an anti-diagonal too", () => {
  const s = position(["a5", "b4"], []);
  game.applyMove(s, [at(s, "c3")]);
  assert.deepEqual(game.outcome(s), { winner: 2 });
});

test("three and four made by the same stone wins", () => {
  const s = position(["a1", "b1", "c1", "d2", "d3"], []);
  game.applyMove(s, [at(s, "d1")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("gaps and the opponent's stones break lines", () => {
  const s = position(["a1", "b1", "d1"], []);
  game.applyMove(s, [at(s, "a3")]);
  assert.equal(game.outcome(s), null);
  const t = position(["a1", "b1"], ["c1"]);
  game.applyMove(t, [at(t, "d1")]);
  assert.equal(game.outcome(t), null);
});

test("a full board without lines is a draw", () => {
  // One of the few full boards with no line of three (ranks 1 to 5).
  const pattern = ["XXOOX", "OOXXO", "XXOOX", "OOXXO", "XXOO."];
  const cross = [], circle = [];
  pattern.forEach((row, r) => [...row].forEach((ch, c) => {
    const name = "abcde"[c] + (r + 1);
    if (ch === "X") cross.push(name); else if (ch === "O") circle.push(name);
  }));
  const s = position(cross, circle, 1);
  game.applyMove(s, [at(s, "e5")]);
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("the AI wins at once, and blocks a single threat safely", () => {
  const win = position(["a1", "b1", "c1"], ["e5"]);
  assert.deepEqual(game.aiMove(win, {}), [at(win, "d1")]);
  const block = position(["e5"], ["a1", "b1", "c1"]);
  assert.deepEqual(winningCells(block, 2), [at(block, "d1")]);
  assert.deepEqual(game.aiMove(block, {}), [at(block, "d1")]);
});

test("the AI does not make three when it need not", () => {
  const s = position(["c3", "d3", "a1"], ["a5", "e1", "e5"]);
  const move = mcts(game, s, { iterations: 2000, rng: seededRng(3) });
  const t = game.clone(s);
  game.applyMove(t, move);
  assert.notDeepEqual(game.outcome(t), { winner: 2 });
});

test("swap is off by default; on, Circle takes over Cross's opening mark", () => {
  const off = newGame(game, {});
  game.applyMove(off, [at(off, "c3")]);
  assert.ok(!game.legalMoves(off).includes(SWAP));
  const s = newGame(game, { swap: "on" });
  const c3 = at(s, "c3");
  game.applyMove(s, [c3]);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[c3], 2);
  assert.equal(game.toMove(s), 1);
  assert.ok(!game.legalMoves(s).includes(SWAP));
});

test("the strike runs through the deciding line, in order, with the last mark's dot", () => {
  const s = position(["a1", "b1", "d1"], ["e5"]);
  game.applyMove(s, [at(s, "c1")]);
  const [m] = game.markers(s);
  assert.equal(m.kind, "path");
  assert.deepEqual(m.ids.map((id) => s.board.cells[id].tags.name), ["a1", "b1", "c1", "d1"]);
  const pieces = game.piecesOf(s, undefined, null);
  assert.equal(pieces.length, 5);
  assert.ok(pieces.every((p) => p.image.startsWith("data:image/svg+xml")));
  const c1 = pieces.find((p) => p.id === at(s, "c1"));
  assert.match(decodeURIComponent(c1.image), /cx="89"/);
});
