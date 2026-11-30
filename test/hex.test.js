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

test("a playout fills the board and names the player who connects", async () => {
  const { connectsSides } = await import("../common/board/graph.js");
  const { seededRng } = await import("../common/rng.js");
  for (let seed = 1; seed <= 20; seed++) {
    const s = newGame(game, opts);
    game.applyMove(s, [s.board.at(3, 3)]);
    const winner = game.playout(s, seededRng(seed));
    assert.ok(s.cells.every((v) => v), "board full");
    const joins = (p) => s.cells.some((v, id) => v === p && connectsSides(s.board, s.cells, id, s.board.goal[p]));
    assert.equal(joins(winner), true);
    assert.equal(joins(3 - winner), false);
  }
});

test("the AI takes an immediate win, or blocks the opponent's only one", () => {
  const s = newGame(game, opts);
  s.swapClosed = true;
  for (let r = 0; r < 6; r++) s.cells[s.board.at(2, r)] = 1;
  s.cells[s.board.at(1, 6)] = 2;   // leaving Black one winning cell
  assert.deepEqual(game.aiMove(s), [s.board.at(2, 6)]);
  s.turn = 2;
  assert.deepEqual(game.aiMove(s), [s.board.at(2, 6)]);
  assert.equal(game.aiMove(newGame(game, opts)), null, "nothing to decide on an empty board");
});
