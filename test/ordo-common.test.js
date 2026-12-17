import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WHITE, BLACK, SIZE, at, initialCells, connected, groups, candidateMoves, keepsGroup,
  ordoSquares, shift, forwardDirs, backwardDirs, SIDEWAYS, groupTest, easyStep,
} from "../common/ordo.js";

const sq = (name) => at(name.charCodeAt(0) - 97, +name.slice(1) - 1);
const cellsWith = (white = [], black = []) => {
  const cells = new Uint8Array(SIZE);
  for (const n of white) cells[sq(n)] = WHITE;
  for (const n of black) cells[sq(n)] = BLACK;
  return cells;
};
const has = (moves, names) => moves.some((m) => m.join() === names.map(sq).join());

test("the setup: 20 pieces a side, each one group", () => {
  const cells = initialCells();
  assert.equal(cells.filter((v) => v === WHITE).length, 20);
  assert.equal(cells.filter((v) => v === BLACK).length, 20);
  for (const n of ["c1", "h1", "a2", "j2", "a3", "f3"]) assert.equal(cells[sq(n)], WHITE, n);
  for (const n of ["c8", "h8", "a7", "j7", "a6", "f6"]) assert.equal(cells[sq(n)], BLACK, n);
  assert.ok(connected(cells, WHITE) && connected(cells, BLACK));
});

test("groups link orthogonally and diagonally", () => {
  const cells = cellsWith(["a1", "b2", "c3", "e3", "e4"]);
  assert.ok(!connected(cells, WHITE));
  assert.deepEqual(groups(cells, WHITE).map((g) => g.length).sort(), [2, 3]);
});

test("ordos slide over empty squares or their own, never capturing", () => {
  const dirs = { single: [], rowOrdo: forwardDirs(WHITE), colOrdo: [[0, 1], ...SIDEWAYS] };
  const cells = cellsWith(["e2", "e3", "e4", "b2", "c2"], ["b4", "e7"]);
  const moves = candidateMoves(cells, WHITE, dirs);
  assert.ok(has(moves, ["e2", "e4", "e3"]), "a file along itself");
  assert.ok(has(moves, ["e4", "e2", "e6"]), "up to the square before e7");
  assert.ok(!has(moves, ["e2", "e4", "e5"]), "not onto e7");
  assert.ok(has(moves, ["b2", "c2", "b3"]) && !has(moves, ["b2", "c2", "b4"]), "no capture");
  assert.ok(has(moves, ["c2", "b2", "d3"]), "diagonally");
  const { from, dest } = ordoSquares([sq("e2"), sq("e4"), sq("e3")]);
  assert.deepEqual([from, dest], [["e2", "e3", "e4"].map(sq), ["e3", "e4", "e5"].map(sq)]);
  shift(cells, WHITE, [sq("e2"), sq("e4"), sq("e3")]);
  assert.deepEqual(["e2", "e3", "e4", "e5"].map((n) => cells[sq(n)]), [0, WHITE, WHITE, WHITE]);
  assert.ok(!keepsGroup(cells, WHITE, [sq("e5"), sq("e7")]));
});

test("groupTest agrees with keepsGroup, split groups included", () => {
  let state = 7;
  const rand = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const all = (p) => [...forwardDirs(p), ...SIDEWAYS, ...backwardDirs(p)];
  for (let round = 0; round < 300; round++) {
    const cells = new Uint8Array(SIZE);
    for (let id = 0; id < SIZE; id++) { const x = rand(); cells[id] = x < 0.25 ? WHITE : x < 0.4 ? BLACK : 0; }
    const test = groupTest(cells, WHITE);
    const dirs = { single: all(WHITE), rowOrdo: all(WHITE), colOrdo: all(WHITE) };
    for (const m of candidateMoves(cells, WHITE, dirs)) {
      assert.equal(test(m), keepsGroup(cells, WHITE, m), m.join());
    }
  }
});

test("groupTest agrees with keepsGroup on connected groups too", () => {
  let state = 11;
  const rand = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const all = (p) => [...forwardDirs(p), ...SIDEWAYS, ...backwardDirs(p)];
  let checked = 0;
  for (let round = 0; round < 2000 && checked < 200; round++) {
    // A random walk of pieces, so they are one group.
    const cells = new Uint8Array(SIZE);
    let c = 4, r = 3;
    for (let i = 0; i < 18; i++) {
      cells[at(c, r)] = WHITE;
      c = Math.max(0, Math.min(9, c + Math.floor(rand() * 3) - 1));
      r = Math.max(0, Math.min(7, r + Math.floor(rand() * 3) - 1));
    }
    for (let id = 0; id < SIZE; id++) if (!cells[id] && rand() < 0.15) cells[id] = BLACK;
    if (!connected(cells, WHITE)) continue;
    checked++;
    const test = groupTest(cells, WHITE);
    const dirs = { single: all(WHITE), rowOrdo: all(WHITE), colOrdo: all(WHITE) };
    for (const m of candidateMoves(cells, WHITE, dirs)) assert.equal(test(m), keepsGroup(cells, WHITE, m), m.join());
    // easyStep never claims a step that splits the group.
    if (easyStep(cells, WHITE, forwardDirs(WHITE))) {
      assert.ok(candidateMoves(cells, WHITE, { single: forwardDirs(WHITE), rowOrdo: [], colOrdo: [] }).some((m) => keepsGroup(cells, WHITE, m)));
    }
  }
  assert.equal(checked, 200);
});
