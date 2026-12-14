import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/twin-flames/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, BLOCKER, pocketOf, topTwo, scores, STANDARD_BLOCKERS } = internals;

// A game with its blockers placed at random (seeded).
function started(opts = {}, seed = 1) {
  const s = newGame(game, opts);
  const rng = seededRng(seed);
  while (game.toMove(s) === CHANCE) {
    const outs = game.chances(s);
    game.applyMove(s, outs[Math.floor(rng() * outs.length)].move);
  }
  return s;
}

const count = (s, v) => s.cells.filter((c) => c === v).length;

test("boards have 70, 102 and 140 cells in rows n .. 2n - 2 .. n", () => {
  for (const [size, cells] of [[6, 70], [7, 102], [8, 140]]) {
    const b = game.createBoard({ size });
    assert.equal(b.playing, cells);
    assert.equal(b.size, cells + 2, "two pockets");
    const rows = new Map();
    for (let id = 0; id < b.playing; id++) rows.set(b.cells[id].coord.r, (rows.get(b.cells[id].coord.r) || 0) + 1);
    const widths = [...rows.entries()].sort((x, y) => x[0] - y[0]).map(([, w]) => w);
    assert.equal(widths[0], size);
    assert.equal(widths[size - 2], 2 * size - 2);
    assert.equal(widths.at(-1), size);
  }
});

test("blockers: the standard number, interior, none adjacent", () => {
  for (const size of [6, 7, 8]) {
    for (let seed = 1; seed <= 5; seed++) {
      const s = started({ size }, seed);
      assert.equal(count(s, BLOCKER), STANDARD_BLOCKERS[size]);
      for (let id = 0; id < s.cells.length; id++) {
        if (s.cells[id] !== BLOCKER) continue;
        assert.ok(s.board.cells[id].tags.interior);
        assert.ok(!s.board.neighbours[id].some((nb) => s.cells[nb] === BLOCKER));
      }
    }
  }
  assert.equal(count(started({ blockers: 0 }), BLOCKER), 0);
  assert.equal(count(started({ blockers: 2, size: 8 }), BLOCKER), 2);
  // The setup belongs to no player.
  assert.equal(game.currentPlayer(newGame(game, {})), null);
});

test("Black opens with one black stone, then turns of two stones of either color", () => {
  const s = started({ blockers: 0 });
  assert.equal(game.toMove(s), BLACK);
  const open = game.legalMoves(s);
  assert.equal(open.length, 70, "own color only");
  game.applyMove(s, [0]);
  assert.equal(s.cells[0], BLACK);
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.legalMoves(s).length, 2 * 69);
  game.applyMove(s, [pocketOf(s.board, BLACK), 1]);   // a black stone, by White
  assert.equal(s.cells[1], BLACK);
  assert.equal(game.toMove(s), WHITE, "second stone");
  game.applyMove(s, [2]);
  assert.equal(s.cells[2], WHITE);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(s.turnStones, [1, 2]);
});

test("a single empty cell left takes a single stone, and the game ends", () => {
  // 70 cells, no blockers: 1 + 2 * 34 = 69 stones, then 1.
  const s = started({ blockers: 0 });
  const rng = seededRng(3);
  while (s.empty > 1) {
    const moves = game.legalMoves(s);
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  assert.equal(s.placed, 0, "a fresh turn");
  const mover = game.toMove(s);
  const last = game.legalMoves(s)[0];
  game.applyMove(s, last);
  assert.ok(game.outcome(s));
  assert.equal(game.legalMoves(s).length, 0);
  assert.equal(mover, WHITE, "turn 36");
});

test("score: the product of the two largest groups, or one group's size", () => {
  const s = started({ blockers: 0 });
  const b = s.board;
  const row = (r, q0, q1) => Array.from({ length: q1 - q0 + 1 }, (_, i) => b.at(q0 + i, r));
  // Black: a group of 5 and one of 3; White: one group of 4.
  for (const id of row(0, -5, -1)) s.cells[id] = BLACK;
  for (const id of row(2, -5, -3)) s.cells[id] = BLACK;
  for (const id of row(-4, -1, 2)) s.cells[id] = WHITE;
  assert.deepEqual(topTwo(b, s.cells).slice(1), [[5, 3], [4, 0]]);
  assert.deepEqual(scores(b, s.cells).slice(1), [15, 4]);
  assert.equal(game.scoreSummary(s, BLACK).main, "15");
});

test("higher score wins, White wins ties", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = started({}, seed);
    const rng = seededRng(seed);
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    const [, b, w] = scores(s.board, s.cells);
    assert.equal(game.outcome(s).winner, b > w ? BLACK : WHITE);
  }
});

test("the playout plays the real turns from any point", () => {
  const s = newGame(game, { size: 7 });
  const winner = game.playout(s, seededRng(9));
  assert.ok(winner === BLACK || winner === WHITE);
  assert.equal(count(s, 0), 0);
  assert.equal(count(s, BLOCKER), 6);
});

test("RAVE slots match the playout's owners", () => {
  const s = started({ blockers: 0 });
  game.applyMove(s, [5]);                                 // Black, black
  game.applyMove(s, [pocketOf(s.board, BLACK), 6]);       // White, black
  game.applyMove(s, [7]);                                 // White, white
  const owners = game.amaf.owners(s);
  assert.equal(owners[game.amaf.index([5])], BLACK);
  assert.equal(owners[game.amaf.index([pocketOf(s.board, BLACK), 6])], WHITE);
  assert.equal(owners[game.amaf.index([7])], WHITE);
  assert.equal(owners[game.amaf.index([pocketOf(s.board, WHITE), 7])], 0);
});
