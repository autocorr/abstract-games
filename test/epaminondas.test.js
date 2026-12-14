import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/epaminondas/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, legal, positionKey, onGoal } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, a, b) => [sq(s, a), sq(s, b)];
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
// The squares the piece (or line) from `from` can move its front to.
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();

// A position with the named pieces, otherwise empty.
function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game);
  s.cells.fill(0);
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  s.turn = turn;
  s.moves = legal(s.g, s.cells, turn);
  s.seen = [positionKey(s)];
  return s;
}

test("14x12 board, 28 pieces a side on two rows each; White moves first", () => {
  const s = newGame(game);
  assert.equal(s.board.cells.length, 168);
  for (const f of "abcdefghijklmn") {
    for (const r of [1, 2]) assert.equal(s.cells[sq(s, f + r)], WHITE);
    for (const r of [11, 12]) assert.equal(s.cells[sq(s, f + r)], BLACK);
  }
  assert.equal(game.toMove(s), WHITE);
  // a1 heads lines of two up and up-right; b1's line up-left meets the edge.
  assert.deepEqual(targets(s, "a1"), ["a3", "a4", "c3", "d4"]);
  assert.deepEqual(targets(s, "b1"), ["b3", "b4", "d3", "e4"]);
  assert.deepEqual(targets(s, "c2"), ["b3", "c3", "d3"]);
  assert.equal(s.moves.length, 114);
});

test("the 8x8 board: 16 pieces a side on two rows each, goals on rows 1 and 8", () => {
  const s = newGame(game, { size: 8 });
  assert.equal(s.board.cells.length, 64);
  for (const f of "abcdefgh") {
    for (const r of [1, 2]) assert.equal(s.cells[sq(s, f + r)], WHITE);
    for (const r of [7, 8]) assert.equal(s.cells[sq(s, f + r)], BLACK);
  }
  assert.deepEqual(targets(s, "a1"), ["a3", "a4", "c3", "d4"]);
  // White reaches row 8 and wins when Black cannot answer.
  s.cells.fill(0);
  for (const n of ["a6", "a7"]) s.cells[sq(s, n)] = WHITE;
  for (const n of ["h3"]) s.cells[sq(s, n)] = BLACK;
  s.moves = legal(s.g, s.cells, WHITE);
  game.applyMove(s, move(s, "a6", "a8"));
  game.applyMove(s, move(s, "h3", "h4"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("a line moves along itself by up to its length, from any piece to its front", () => {
  const s = position({ white: ["c3", "c4", "c5"], black: ["n12"] });
  const up = (from) => targets(s, from).filter((t) => t[0] === "c" && +t.slice(1) > 5);
  const down = (from) => targets(s, from).filter((t) => t[0] === "c" && +t.slice(1) < 3);
  assert.deepEqual(up("c3"), ["c6", "c7", "c8"]);
  assert.deepEqual(up("c4"), ["c6", "c7"], "the front two only");
  assert.deepEqual(up("c5"), ["c6"], "one piece one square");
  assert.deepEqual(down("c5"), ["c1", "c2"], "the whole line backward, to the edge");
  assert.deepEqual(down("c3"), ["c2"]);
  game.applyMove(s, move(s, "c3", "c8"));
  for (const n of ["c6", "c7", "c8"]) assert.equal(s.cells[sq(s, n)], WHITE);
  for (const n of ["c3", "c4", "c5"]) assert.equal(s.cells[sq(s, n)], 0);
});

test("a line may not pass over a piece", () => {
  const s = position({ white: ["c3", "c4", "c5", "c7"], black: ["n12"] });
  assert.deepEqual(targets(s, "c3").filter((t) => t[0] === "c" && t > "c5"), ["c6"]);
});

test("a longer line captures the shorter enemy line in its path, counted on to the edge", () => {
  const s = position({ white: ["e2", "e3", "e4"], black: ["e6", "e7", "e12"] });
  assert.ok(has(s, move(s, "e2", "e6")), "three take two");
  assert.ok(!has(s, move(s, "e2", "e7")), "not past the first enemy piece");
  const info = game.applyMove(s, move(s, "e2", "e6"));
  assert.equal(info.captured, 2);
  for (const n of ["e4", "e5", "e6"]) assert.equal(s.cells[sq(s, n)], WHITE);
  assert.equal(s.cells[sq(s, "e7")], 0);
  assert.equal(s.cells[sq(s, "e12")], BLACK);

  const t = position({ white: ["e8", "e9"], black: ["e10", "e11", "e12"] });
  assert.ok(!has(t, move(t, "e8", "e10")), "two cannot take three");
  const u = position({ white: ["e8", "e9", "e7", "e6"], black: ["e10", "e11", "e12"] });
  assert.ok(has(u, move(u, "e6", "e10")), "four take the three up to the edge");
  const v = position({ white: ["e8"], black: ["e9"] });
  assert.ok(!has(v, move(v, "e8", "e9")), "a single piece cannot capture");
});

test("diagonal lines move and capture along the diagonal", () => {
  const s = position({ white: ["b2", "c3"], black: ["d4"] });
  assert.ok(has(s, move(s, "b2", "d4")));
  assert.ok(!has(s, move(s, "b2", "e5")));
  const m = move(s, "b2", "d4"), before = game.clone(s);
  const info = game.applyMove(s, m);
  assert.equal(describeMove(game, before, m, info), "b2×d4");
});

test("you win at the start of your turn with more pieces on the far home row", () => {
  // White reaches row 12; Black cannot even it and White wins on its turn.
  const s = position({ white: ["a11", "a10", "h5"], black: ["n2", "n3"] });
  game.applyMove(s, move(s, "a10", "a12"));
  assert.equal(game.outcome(s), null, "Black still has a turn");
  assert.equal(onGoal(s.g, s.cells, WHITE), 1);
  game.applyMove(s, move(s, "n3", "n4"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("Black can answer by matching on White's home row", () => {
  const s = position({ white: ["a11", "a10"], black: ["n3", "n2"] });
  game.applyMove(s, move(s, "a10", "a12"));
  game.applyMove(s, move(s, "n3", "n1"));
  assert.equal(game.outcome(s), null, "one each");
});

test("the symmetry rule forbids a copycat move onto the home row", () => {
  // Mirror pieces: White a10, a11 against Black a3, a2. After White's
  // a10-a12, Black's a3-a1 would mirror it exactly.
  const s = position({ white: ["a10", "a11"], black: ["a3", "a2"] });
  game.applyMove(s, move(s, "a10", "a12"));
  assert.ok(!has(s, move(s, "a3", "a1")), "the copy is illegal");
  const t = position({ white: ["a10", "a11"], black: ["b3", "b2"] });
  game.applyMove(t, move(t, "a10", "a12"));
  assert.ok(has(t, move(t, "b3", "b1")), "not a mirror image");
});

test("threefold repetition since the last capture is a draw", () => {
  const s = position({ white: ["a1"], black: ["n12"] });
  for (let i = 0; i < 2; i++) {
    game.applyMove(s, move(s, "a1", "b1"));
    game.applyMove(s, move(s, "n12", "m12"));
    game.applyMove(s, move(s, "b1", "a1"));
    game.applyMove(s, move(s, "m12", "n12"));
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("the AI takes a winning capture", () => {
  // Black on row 1 will win at Black's next turn unless White captures it.
  const s = position({ white: ["c2", "c3"], black: ["c1", "h12"], turn: WHITE });
  const m = mcts(game, s, { timeMs: 300, rng: seededRng(1) });
  assert.equal(moveKey(m), moveKey(move(s, "c3", "c1")));
});
