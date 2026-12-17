import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/fabrik/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, SIZE, YIELD, lots, anyLot, reach, generateMoves } = internals;

const pt = (s, n) => s.board.cells.find((c) => c.tags.name === n).id;
const names = (s, ids) => ids.map((id) => s.board.cells[id].tags.name).sort();
const has = (s, m) => game.legalMoves(s).some((x) => moveKey(x) === moveKey(m));

// A position after the opening: workers on `work`, stones given as
// { c3: BLACK, ... }, `turn` to move.
function position({ work, stones = {}, turn = BLACK }) {
  const s = newGame(game);
  for (const [n, p] of Object.entries(stones)) s.cells[pt(s, n)] = p;
  s.work = work.map((n) => pt(s, n));
  s.turn = turn;
  return s;
}

test("the opening: two workers, then Black places or lets White place first", () => {
  const s = newGame(game);
  assert.equal(game.legalMoves(s).length, SIZE);
  game.applyMove(s, [pt(s, "c3")]);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!has(s, [pt(s, "c3")]), "not on the first worker");
  game.applyMove(s, [pt(s, "h5")]);
  assert.equal(game.toMove(s), BLACK);
  assert.ok(has(s, YIELD));
  assert.ok(game.legalMoves(s).every((m) => m === YIELD || m.length === 1), "no worker moves on the first turn");
  game.applyMove(s, YIELD);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!has(s, YIELD));
  assert.ok(game.legalMoves(s).every((m) => m.length === 1));
  const first = game.legalMoves(s)[0];
  assert.equal(describeMove(game, s, first), s.board.cells[first[0]].tags.name);
  game.applyMove(s, first);
  assert.equal(s.cells[first[0]], WHITE);
  assert.equal(game.toMove(s), BLACK);
  assert.ok(game.legalMoves(s).some((m) => m.length === 2), "worker moves from then on");
});

test("every two points for the workers leave a lot on the empty board", () => {
  const s = newGame(game);
  for (let a = 0; a < SIZE; a++) {
    for (let b = a + 1; b < SIZE; b++) assert.ok(anyLot(s.board, s.cells, a, b), `${a} ${b}`);
  }
});

test("lots: points both workers see; stones and workers block sight", () => {
  // In one line with nothing between: the points between them, plus the
  // crossings of their other lines.
  let s = position({ work: ["a1", "e1"] });
  const l = names(s, lots(s.board, s.cells, s.work[0], s.work[1]));
  for (const n of ["b1", "c1", "d1", "c3"]) assert.ok(l.includes(n), n);
  assert.ok(!l.includes("f1"), "nothing beyond the other worker");
  s = position({ work: ["a1", "e1"], stones: { c1: WHITE } });
  const l2 = names(s, lots(s.board, s.cells, s.work[0], s.work[1]));
  assert.ok(!l2.includes("b1") && !l2.includes("d1"));
  assert.ok(l2.includes("c3"));
  // Figure 2 of the rules: workers on d9 and g4.
  s = position({ work: ["d9", "g4"] });
  assert.deepEqual(names(s, lots(s.board, s.cells, s.work[0], s.work[1])),
    ["b9", "c8", "d1", "d4", "d7", "g6", "g9", "h5", "i4"]);
});

test("a worker moves only where a stone can then be placed", () => {
  // Workers boxed in: a1 sees nothing but its neighbors, which are filled.
  const s = position({ work: ["a1", "k11"], stones: { a2: BLACK, b1: WHITE, b2: BLACK } });
  assert.equal(lots(s.board, s.cells, s.work[0], s.work[1]).length, 0);
  const moves = game.legalMoves(s);
  assert.ok(moves.length > 0 && moves.every((m) => m.length === 2));
  for (const [from, to] of moves) {
    const w = s.work.map((x) => (x === from ? to : x));
    assert.ok(anyLot(s.board, s.cells, w[0], w[1]));
  }
  game.applyMove(s, moves[0]);
  assert.equal(game.toMove(s), BLACK, "the same player places after moving a worker");
  assert.ok(game.legalMoves(s).every((m) => m.length === 1));
});

test("four or more in a row wins, in any direction", () => {
  for (const [stones, at, work] of [
    [{ b2: BLACK, c3: BLACK, d4: BLACK }, "e5", ["k5", "e11"]],
    [{ f1: BLACK, f2: BLACK, f4: BLACK, f5: BLACK }, "f3", ["h1", "k3"]],
  ]) {
    const s = position({ work, stones });
    const id = pt(s, at);
    assert.ok(has(s, [id]), at);
    game.applyMove(s, [id]);
    assert.deepEqual(game.outcome(s), { winner: BLACK });
    assert.ok(s.row.length >= 4);
  }
  // Three is not enough.
  const s = position({ work: ["k5", "e11"], stones: { c3: BLACK, d4: BLACK } });
  game.applyMove(s, [pt(s, "e5")]);
  assert.equal(game.outcome(s), null);
});

test("a player who cannot place, even after moving a worker, loses", () => {
  // Fill the board but for the workers and one point, then place there.
  const s = newGame(game);
  s.work = [pt(s, "a1"), pt(s, "c1")];
  // A checkerboard of 2x2 blocks: no four in a row through b1.
  for (let id = 0; id < SIZE; id++) {
    const { col, row } = s.board.cells[id].coord;
    s.cells[id] = ((Math.floor(col / 2) + Math.floor(row / 2)) % 2) ? WHITE : BLACK;
  }
  for (const id of [...s.work, pt(s, "b1")]) s.cells[id] = 0;
  s.turn = s.cells[pt(s, "a2")] === BLACK ? WHITE : BLACK;
  const p = s.turn;
  assert.ok(has(s, [pt(s, "b1")]));
  game.applyMove(s, [pt(s, "b1")]);
  assert.deepEqual(game.outcome(s), { winner: p }, "the opponent has no move");
  assert.equal(s.reason, "stuck");
});

test("reach: a winning point through a worker move", () => {
  const s = position({ work: ["a1", "k2"], stones: { b5: BLACK, c5: BLACK, d5: BLACK } });
  const w = pt(s, "e5");
  const r = reach(s, w);
  assert.ok(r && r.length === 2);
  game.applyMove(s, r);
  assert.ok(has(s, [w]));
});

test("playouts end with a winner", () => {
  const rng = seededRng(7);
  const wins = { [BLACK]: 0, [WHITE]: 0 };
  for (let i = 0; i < 20; i++) {
    const s = newGame(game);
    const w = game.playout(s, rng);
    assert.ok(w === BLACK || w === WHITE);
    assert.equal(generateMoves(s).length, 0);
    wins[w]++;
  }
  assert.equal(wins[BLACK] + wins[WHITE], 20);
});
