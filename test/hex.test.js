import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/hex/game.js";
import { newGame } from "../common/engine.js";
import { SWAP } from "../common/swap.js";

const opts = { size: 7 };

test("Black wins by joining N and S; White by joining W and E", () => {
  for (const [player, line] of [[1, (b, i) => b.at(3, i)], [2, (b, i) => b.at(i, 3)]]) {
    const s = newGame(game, opts);
    const cells = Array.from({ length: 7 }, (_, i) => line(s.board, i));
    for (const id of cells.slice(0, 6)) s.cells[id] = player;
    s.turn = player;
    s.swapClosed = true;
    game.applyMove(s, [cells[6]]);
    assert.deepEqual(game.outcome(s), { winner: player });
    assert.deepEqual(game.legalMoves(s), []);
  }
});

test("a chain touching only one edge does not win", () => {
  const s = newGame(game, opts);
  for (let r = 0; r < 5; r++) s.cells[s.board.at(3, r)] = 1;
  game.applyMove(s, [s.board.at(3, 5)]);
  assert.equal(game.outcome(s), null);
});

test("swapping mirrors Black's opening into a white stone and Black moves next", () => {
  const s = newGame(game, opts);
  const { board } = s;
  game.applyMove(s, [board.at(1, 4)]);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[board.at(1, 4)], 0);
  assert.equal(s.cells[board.at(4, 1)], 2);
  assert.equal(game.toMove(s), 1);
  // The mirror maps each player's edges onto the other's.
  for (const c of board.cells) {
    const m = board.cells[board.at(c.coord.r, c.coord.q)];
    const swapped = { N: "W", S: "E", W: "N", E: "S" };
    assert.deepEqual(m.tags.edges.slice().sort(), c.tags.edges.map((e) => swapped[e]).sort());
  }
});
