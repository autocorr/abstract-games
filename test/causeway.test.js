import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/causeway/game.js";
import { lockedStones, blackChance } from "../games/causeway/evaluate.js";
import { mcts } from "../common/ai/mcts.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { components } from "../common/board/graph.js";

const { BLACK, WHITE, findChain, canLeave, randomMove } = internals;

const id = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const move = (s, text) => text.split("-").map((n) => id(s, n));
const moves = (s) => game.legalMoves(s).map((m) => (m === "pass" ? m : m.map((i) => s.board.cells[i].tags.name).join("-"))).sort();

// A 40-cell position with stones on the named cells.
function position({ black = [], white = [], turn = BLACK }) {
  const s = newGame(game, { size: 4 });
  s.cells.fill(0);
  for (const n of black) s.cells[id(s, n)] = BLACK;
  for (const n of white) s.cells[id(s, n)] = WHITE;
  s.turn = turn;
  s.chain = findChain(s.board, s.cells);
  return s;
}

// A bare top-to-bottom chain: black on odd ranks, white on even ones.
const BLACKS = ["b9", "b7", "b5", "b3", "b1"], WHITES = ["a8", "a6", "a4", "a2"];

test("the board starts full, with equal colors and only enemies adjacent", () => {
  for (const size of [4, 5, 6, 7]) {
    const s = newGame(game, { size });
    for (const p of [BLACK, WHITE]) assert.equal(s.cells.filter((v) => v === p).length, size * (size + 1));
    s.board.neighbours.forEach((ns, i) => ns.forEach((n) => assert.notEqual(s.cells[i], s.cells[n])));
  }
});

test("a move takes an adjacent stone and vacates its cell", () => {
  const s = newGame(game, { size: 4 });
  game.applyMove(s, move(s, "b1-a2"));
  assert.equal(s.cells[id(s, "b1")], 0);
  assert.equal(s.cells[id(s, "a2")], BLACK);
  assert.equal(game.toMove(s), WHITE);
});

test("stones of either color can be taken, but not by a stone every chain needs", () => {
  const at = { black: [...BLACKS, "d5"], white: [...WHITES, "c4", "e4"] };   // c4 can stand in for a4
  assert.deepEqual(moves(position(at)), ["d5-c4", "d5-e4"]);
  assert.deepEqual(moves(position({ ...at, turn: WHITE })), ["a4-b3", "a4-b5", "c4-b3", "c4-b5", "c4-d5", "e4-d5"]);
  assert.deepEqual(moves(position({ black: [...BLACKS, "c4"], white: WHITES })), ["c4-b3", "c4-b5"]);
});

test("a player with no stone to spare passes", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c4"] });
  assert.deepEqual(moves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), WHITE);
});

test("cut-off stones of both colors are removed, and stones joined to a chain stay", () => {
  // f5, e4 and g4 are joined to the chain only through d5.
  const s = position({ black: [...BLACKS, "d5", "f5"], white: [...WHITES, "c4", "e4", "g4"] });
  const before = game.clone(s), m = move(s, "d5-c4"), info = game.applyMove(s, m);
  for (const n of ["d5", "e4", "f5", "g4"]) assert.equal(s.cells[id(s, n)], 0);
  assert.equal(s.cells[id(s, "c4")], BLACK);
  assert.equal(game.moveText(before, m, info), "d5–c4 (−3)");
  assert.equal(game.outcome(s), null);
});

test("the game ends at a bare chain, and most stones in it win", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c8"], turn: WHITE });
  game.applyMove(s, move(s, "c8-b7"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });   // 5 of 9
  assert.equal(s.chain.length, 9);
  assert.deepEqual(game.legalMoves(s), []);
});

test("random games: every stone stays joined to a chain, and they end at a bare odd one", () => {
  const rng = seededRng(7);
  for (const size of [4, 5, 6, 7]) for (let g = 0; g < 60; g++) {
    const s = newGame(game, { size });
    let passes = 0;
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s), m = randomMove(s, rng);
      assert.ok(legal.some((l) => String(l) === String(m)));
      passes = m === "pass" ? passes + 1 : 0;
      assert.ok(passes < 2, "someone can always move");
      game.applyMove(s, m);
      for (const group of components(s.board, (i) => s.cells[i] !== 0)) {
        const edges = new Set(group.flatMap((i) => s.board.cells[i].tags.edges));
        assert.ok((edges.has("N") && edges.has("S")) || (edges.has("W") && edges.has("E")));
      }
    }
    const left = s.cells.filter((v) => v).length, black = s.cells.filter((v) => v === BLACK).length;
    assert.equal(left, s.chain.length);
    assert.equal(left % 2, 1);
    assert.ok(!s.chain.some((i) => canLeave(s, i)));
    assert.equal(s.winner, black * 2 > left ? BLACK : WHITE);
  }
});

test("the evaluation finds the stones that cannot leave, and treats the colors alike", () => {
  const rng = seededRng(11);
  for (const size of [4, 5, 6, 7]) for (let g = 0; g < 15; g++) {
    const s = newGame(game, { size }), n = size;
    // The reflection (x, y) -> (y + 1, x - 1) swaps the colors' starting cells.
    const at = new Map(s.board.cells.map((c) => [`${c.x},${c.y}`, c.id]));
    const mirror = s.board.cells.map((c) => at.get(`${c.y + 1},${c.x - 1}`));
    assert.equal(new Set(mirror).size, 2 * n * (n + 1));
    while (!game.outcome(s)) {
      game.applyMove(s, randomMove(s, rng));
      const stones = [...s.cells.keys()].filter((i) => s.cells[i]);
      assert.deepEqual(lockedStones(s.board, s.cells), stones.filter((i) => !canLeave(s, i)));
      const p = blackChance(s.board, s.cells, BLACK);
      assert.ok(p > 0 && p < 1);
      const swapped = new Uint8Array(s.cells.length);
      for (const i of stones) swapped[mirror[i]] = 3 - s.cells[i];
      assert.ok(Math.abs(blackChance(s.board, swapped, WHITE) - (1 - p)) < 1e-9);
    }
  }
});

test("the AI takes a win in one", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c8"], turn: WHITE });
  const m = mcts(game, s, { iterations: 200, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});
