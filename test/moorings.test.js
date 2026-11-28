import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/moorings/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const { scores } = internals;

// An empty side-4 board with stones at axial coords [q, r].
function position({ black = [], white = [] } = {}) {
  const s = newGame(game, { size: 4, komi: 2.5 });
  const at = ([q, r]) => s.board.at(q, r);
  for (const c of black) s.cells[at(c)] = 1;
  for (const c of white) s.cells[at(c)] = 2;
  return { s, at, score: () => scores(s.board, s.cells) };
}

test("a group off the edges scores nothing", () => {
  const { score } = position({ black: [[0, 0], [1, 0], [0, 1]] });
  assert.deepEqual(score(), [0, 0, 0]);
});

test("a group on one side scores its size", () => {
  // Side 0 runs between the E corner (3, 0) and the NE corner (3, -3): q = 3.
  const { score } = position({ black: [[3, -1], [3, -2], [2, -1]] });
  assert.deepEqual(score(), [0, 3, 0]);
});

test("a group scores its size for every side it touches, corners on two", () => {
  // The E corner (3, 0) lies on sides 0 and 5.
  assert.deepEqual(position({ white: [[3, 0]] }).score(), [0, 0, 2]);
  // A line from the W corner to the E corner touches four sides.
  const line = [-3, -2, -1, 0, 1, 2, 3].map((q) => [q, 0]);
  assert.deepEqual(position({ black: line }).score(), [0, 7 * 4, 0]);
  // Separate groups score separately.
  assert.deepEqual(position({ black: [[3, -1], [-3, 1]] }).score(), [0, 2, 0]);
});

test("the game ends when the board is full and komi decides close games", () => {
  const s = newGame(game, { size: 4, komi: 2.5 });
  game.playout(s, seededRng(7));
  assert.equal(s.empty, 0);
  assert.deepEqual(game.legalMoves(s), []);
  const t = scores(s.board, s.cells);
  assert.equal(game.outcome(s).winner, t[1] > t[2] + 2.5 ? 1 : 2);
  assert.equal(s.cells.filter((p) => p === 1).length, 19, "Black places the extra stone");
});

test("the swap opening: Black places two stones, then White may swap", () => {
  const s = newGame(game, { size: 4, opening: "swap", komi: 2.5 });
  assert.equal(s.komi, 0, "no komi");
  assert.ok(!game.legalMoves(s).includes(SWAP));
  game.applyMove(s, [0]);
  assert.equal(game.toMove(s), 1, "Black places a second stone");
  assert.ok(!game.legalMoves(s).includes(SWAP));
  game.applyMove(s, [1]);
  assert.equal(game.toMove(s), 2);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[0], 2);
  assert.equal(s.cells[1], 2);
  assert.equal(game.toMove(s), 1, "Black moves after the swap");
  assert.ok(!game.legalMoves(s).includes(SWAP));
  game.applyMove(s, [2]);
  assert.equal(game.toMove(s), 2, "then turns alternate");
});

test("the komi opening never offers the swap", () => {
  const s = newGame(game, { size: 4, opening: "komi", komi: 2.5 });
  game.applyMove(s, [0]);
  assert.equal(game.toMove(s), 2);
  assert.ok(!game.legalMoves(s).includes(SWAP));
});

test("with no komi, equal scores are a draw", () => {
  let ties = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const s = newGame(game, { size: 4, opening: "swap", komi: 2.5 });
    game.playout(s, seededRng(seed));
    const t = scores(s.board, s.cells);
    assert.equal(game.outcome(s).winner, t[1] > t[2] ? 1 : t[2] > t[1] ? 2 : 0);
    if (t[1] === t[2]) ties++;
  }
  assert.ok(ties > 0, "some random games tie");
});
