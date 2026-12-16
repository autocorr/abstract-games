import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/trike/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { scores } = internals;
const dests = (s) => new Set(game.legalMoves(s).filter(Array.isArray).map(([id]) => id));

test("the boards are triangles of 28, 55 and 91 hexes", () => {
  for (const [size, n] of [[7, 28], [10, 55], [13, 91]]) assert.equal(newGame(game, { size }).board.size, n);
});

test("the opening goes anywhere; the pawn then slides along empty lines", () => {
  const s = newGame(game, { size: 7 });
  assert.equal(game.legalMoves(s).length, 28);
  const c = s.board.cells.find((x) => x.coord.r === 3 && x.coord.d[0] === 1).id;
  game.applyMove(s, [c]);
  assert.equal(s.cells[c], 1);
  assert.equal(s.pawn, c);
  assert.equal(game.toMove(s), 2);
  assert.ok(game.legalMoves(s).includes("swap"));
  // Every destination lies on one of the six rays, with no stone before it.
  const expect = new Set();
  for (let d = 0; d < 6; d++) for (let id = s.board.step(c, d); id >= 0; id = s.board.step(id, d)) expect.add(id);
  assert.deepEqual(dests(s), expect);
});

test("stones block the pawn's path", () => {
  const s = newGame(game, { size: 7 });
  const c = s.board.cells.find((x) => x.coord.r === 0).id;   // the apex
  game.applyMove(s, [c]);
  const line = s.board.rays[c].find((r) => r.length > 2);
  s.cells[line[1]] = 2;   // a stone two steps out
  assert.ok(dests(s).has(line[0]));
  assert.ok(!dests(s).has(line[1]));
  assert.ok(!dests(s).has(line[2]));
});

test("swapping hands the opening stone to White, and Black moves", () => {
  const s = newGame(game, { size: 10 });
  game.applyMove(s, [5]);
  game.applyMove(s, "swap");
  assert.equal(s.cells[5], 2);
  assert.equal(game.toMove(s), 1);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("the game ends when the pawn is trapped; stones on and around it score", () => {
  const s = newGame(game, { size: 7 });
  const apex = s.board.cells.find((c) => c.coord.r === 0).id;
  const [a, b] = s.board.neighbours[apex];
  // Black's opening on a, then White fills b, then Black moves into the apex.
  s.cells[a] = 1; s.pawn = a; s.turn = 2;
  s.cells[b] = 2;
  s.turn = 1;
  // From a, the apex is one step away.
  assert.ok(dests(s).has(apex));
  game.applyMove(s, [apex]);
  assert.equal(game.legalMoves(s).length, 0);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  const t = scores(s.board, s.cells, apex);
  assert.equal(t[1], 2);
  assert.equal(t[2], 1);
});

test("random games end with an odd total, so never a draw", () => {
  const rng = seededRng(7);
  for (let g = 0; g < 200; g++) {
    const s = newGame(game, { size: [7, 10, 13][g % 3] });
    while (game.legalMoves(s).length) {
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    const t = scores(s.board, s.cells, s.pawn);
    assert.equal((t[1] + t[2]) % 2, 1);
    assert.equal(t[0], 0);
    assert.equal(game.outcome(s).winner, t[1] > t[2] ? 1 : 2);
  }
});

test("playouts end in a trapped pawn and agree with the score", () => {
  const rng = seededRng(3);
  for (let g = 0; g < 200; g++) {
    const s = newGame(game, { size: 10 });
    if (g % 2) game.applyMove(s, [g % 55]);
    const w = game.playout(game.clone(s), rng);
    const c = game.clone(s);
    c.winner = null;
    const winner = game.playout(c, rng);
    assert.ok(winner === 1 || winner === 2);
    const t = scores(c.board, c.cells, c.pawn);
    assert.equal(winner, t[1] > t[2] ? 1 : 2);
    assert.ok(w === 1 || w === 2);
  }
});
