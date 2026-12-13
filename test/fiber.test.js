import { test } from "node:test";
import assert from "node:assert/strict";
import fiber, { canPlace, decideWinner } from "../games/fiber/game.js";
import { newGame, randomPlayout } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const fresh = (size = 48) => newGame(fiber, { size });
const s48 = fresh();
const { neighbours } = s48.board;
const deg5 = neighbours.findIndex((ns) => ns.length === 5);
const deg3 = neighbours.findIndex((ns) => ns.length === 3);

test("placement: at most two of five, or one of three, neighbors may be your own", () => {
  const cells = new Int8Array(48);
  const n5 = neighbours[deg5];
  cells[n5[0]] = 1; cells[n5[1]] = 1;
  cells[n5[2]] = 2; cells[n5[3]] = 2; cells[n5[4]] = 2;
  assert.ok(canPlace(cells, neighbours, deg5, 1), "2 of 5 own is allowed");
  assert.ok(!canPlace(cells, neighbours, deg5, 2), "3 of 5 own is not");
  const n3 = neighbours[deg3];
  cells.fill(0);
  cells[n3[0]] = 1;
  assert.ok(canPlace(cells, neighbours, deg3, 1));
  cells[n3[1]] = 1;
  assert.ok(!canPlace(cells, neighbours, deg3, 1), "2 of 3 own is not allowed");
  assert.ok(canPlace(cells, neighbours, deg3, 2));
});

test("a player with no legal placement must pass", () => {
  const s = fiber.clone(s48);
  s.swapClosed = true;
  s.chosen = true;
  // Fill all but one 3-neighbor cell, then give Black two of its neighbors.
  const n3 = neighbours[deg3];
  for (let id = 0; id < 48; id++) if (id !== deg3) s.cells[id] = 2;
  s.cells[n3[0]] = 1; s.cells[n3[1]] = 1;
  s.empty = 1;
  assert.deepEqual(fiber.legalMoves(s), ["pass"]);
  fiber.applyMove(s, "pass");
  assert.deepEqual(fiber.legalMoves(s), [[deg3]]);
  fiber.applyMove(s, [deg3]);
  assert.ok(fiber.outcome(s));
});

test("games always fill the board, and playouts agree with the rules", () => {
  for (const size of [48, 160]) {
    for (let seed = 1; seed <= 20; seed++) {
      const s = fresh(size);
      randomPlayout(fiber, s, seededRng(seed));
      assert.equal(s.cells.filter((c) => !c).length, 0);
      const p = fiber.clone(fresh(size));
      const winner = fiber.playout(p, seededRng(seed));
      assert.equal(p.cells.filter((c) => !c).length, 0);
      for (let id = 0; id < p.cells.length; id++) assert.ok(p.cells[id] === 1 || p.cells[id] === 2);
      assert.equal(winner, decideWinner(p));
    }
  }
});

test("largest groups cascading; identical lists go to the first stone's owner", () => {
  const s = fiber.clone(s48);
  s.cells.fill(0);
  assert.equal(decideWinner(s), 0);
  s.cells[deg5] = 1;
  assert.equal(decideWinner(s), 1);
  const [a, b] = [neighbours[deg3][0], deg3];
  s.cells.fill(0);
  s.cells[a] = 2; s.cells[deg5] = 1;
  s.first = a;
  assert.equal(decideWinner(s), 2, "1 vs 1: the first stone is White's");
  s.first = deg5;
  assert.equal(decideWinner(s), 1);
});

// Point reflection through the board's center: a fixed-point-free
// involution on both boards, which gives the second player a mirror strategy.
function reflection(board) {
  return board.cells.map(({ x, y }) => board.cells.findIndex((c) => Math.hypot(c.x + x, c.y + y) < 1e-3));
}

// Plays random moves for the player to move and the mirror reply for the
// other, from `s`, to the end; returns the winner.
function mirrorGame(s, mirror, rng) {
  while (!fiber.outcome(s)) {
    const moves = fiber.legalMoves(s).filter((m) => m !== "swap");
    const m = moves[Math.floor(rng() * moves.length)];
    fiber.applyMove(s, m);
    if (fiber.outcome(s)) break;
    const reply = m === "pass" ? "pass" : [mirror[m[0]]];
    assert.ok(fiber.legalMoves(s).some((x) => String(x) === String(reply)), "mirror reply is legal");
    fiber.applyMove(s, reply);
  }
  return fiber.outcome(s).winner;
}

test("opening: Black places a black and a white stone, then White keeps or swaps", () => {
  const s = fresh();
  fiber.applyMove(s, [0]);
  assert.equal(fiber.toMove(s), 1);
  fiber.applyMove(s, [5]);
  assert.deepEqual([s.cells[0], s.cells[5]], [1, 2]);
  assert.equal(fiber.toMove(s), 2);
  assert.deepEqual(fiber.legalMoves(s), ["keep", "swap"]);
  const kept = fiber.clone(s);
  fiber.applyMove(kept, "keep");
  assert.equal(fiber.toMove(kept), 1);
  fiber.applyMove(s, "swap");
  assert.deepEqual([s.cells[0], s.cells[5]], [2, 1]);
  assert.equal(fiber.toMove(s), 2, "White, now owning the first stone, places next");
  assert.ok(!fiber.legalMoves(s).includes("swap"));
});

test("mirror play: the reflected reply is always legal, and the mirroring player loses", () => {
  for (const size of [48, 160]) {
    const mirror = reflection(fresh(size).board);
    mirror.forEach((j, i) => { assert.ok(j >= 0 && j !== i && mirror[j] === i); });
    for (let seed = 1; seed <= 20; seed++) {
      // Opening stones on a reflected pair; the side placing second after
      // the opening mirrors.
      for (const [choice, mover] of [["keep", 1], ["swap", 2]]) {
        const s = fresh(size);
        fiber.applyMove(s, [seed]);
        fiber.applyMove(s, [mirror[seed]]);
        fiber.applyMove(s, choice);
        assert.equal(fiber.toMove(s), mover);
        assert.equal(mirrorGame(s, mirror, seededRng(seed)), mover, `${choice}: the mirroring player loses`);
      }
    }
  }
});

test("the AI returns a legal move", () => {
  const s = fresh();
  const move = mcts(fiber, s, { iterations: 300, rng: seededRng(3) });
  assert.ok(fiber.legalMoves(s).some((m) => String(m) === String(move)));
});

test("owned cells: a cell closed to one player is tinted in the other's color", () => {
  const s = fiber.clone(s48);
  s.chosen = true;
  const n3 = neighbours[deg3];
  s.cells[n3[0]] = 1; s.cells[n3[1]] = 1;
  s.empty -= 2;
  const scheme = fiber.colorSchemes.sand;
  assert.deepEqual(fiber.aidMarkers(s, scheme), [{ id: deg3, kind: "tint", color: scheme.ownTint[2] }]);
});
