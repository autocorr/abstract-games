import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ordo/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, turnMoves } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, ...names) => names.map((n) => sq(s, n));
const has = (s, m) => game.legalMoves(s).some((x) => moveKey(x) === moveKey(m));
// The squares the single piece on `from` can move to.
const targets = (s, from) => game.legalMoves(s).filter((m) => m.length === 2 && m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const text = (s, m) => describeMove(game, s, m, game.applyMove(game.clone(s), m));
const at = (s, n) => s.cells[sq(s, n)];

// A position with the named pieces, otherwise empty.
function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game);
  s.cells.fill(0);
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  s.turn = turn;
  s.moves = turnMoves(s.cells, turn);
  return s;
}

test("10x8 board, 20 pieces a side; White moves first", () => {
  const s = newGame(game);
  assert.equal(s.board.cells.length, 80);
  assert.equal(s.cells.filter((v) => v === WHITE).length, 20);
  assert.equal(s.cells.filter((v) => v === BLACK).length, 20);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(game.legalMoves(s).length > 0);
});

test("the rule sheet's figure 6: the marked piece has four moves", () => {
  const s = position({ white: ["b3", "c1", "d1", "c2", "d2", "e2", "e3"], black: ["f6", "g6"] });
  assert.deepEqual(targets(s, "d2"), ["b4", "c3", "d3", "d4"]);
});

test("figures 7 to 9: ordos move side by side, diagonally and in single file", () => {
  const s = position({ white: ["b2", "c2", "d2", "e2"], black: ["a5", "b5"] });
  assert.ok(has(s, move(s, "b2", "e2", "b4")), "b2:e2–b4");
  assert.ok(!has(s, move(s, "b2", "e2", "b5")), "not onto Black's pieces");
  assert.ok(has(s, move(s, "b2", "e2", "c3")), "diagonally");
  const t = position({ white: ["e2", "e3", "e4"], black: ["e8"] });
  assert.ok(has(t, move(t, "e2", "e4", "e3")), "e2:e4–e3");
  game.applyMove(t, move(t, "e2", "e4", "e3"));
  assert.deepEqual(["e2", "e3", "e4", "e5"].map((n) => at(t, n)), [0, WHITE, WHITE, WHITE]);
});

test("figure 11: only a single piece captures", () => {
  const s = position({ white: ["d3", "e3"], black: ["e4", "e5"] });
  assert.ok(has(s, move(s, "e3", "e4")));
  assert.ok(!has(s, move(s, "d3", "e3", "d4")), "d3:e3 cannot move onto e4");
  assert.ok(has(s, move(s, "e3", "d3", "d4")), "but may slide diagonally past it");
  assert.equal(text(s, move(s, "e3", "e4")), "e3×e4");
});

test("figure 12: a sideways move is followed by a forward move in the same turn", () => {
  const s = position({ white: ["b2", "c2", "d3"], black: ["h8"] });
  assert.ok(has(s, move(s, "d3", "c3")) && has(s, move(s, "d3", "b3")));
  game.applyMove(s, move(s, "d3", "c3"));
  assert.equal(game.toMove(s), WHITE);
  assert.equal(s.phase, "forward");
  assert.ok(game.legalMoves(s).length && game.legalMoves(s).every((m) => m.length !== 2 || Math.abs(m[1] - m[0]) >= 9), "forward only");
  game.applyMove(s, move(s, "b2", "b4"));
  assert.equal(game.toMove(s), BLACK);
});

test("figures 13 and 14: a capture that splits the enemy removes all but the largest part", () => {
  const s = position({ white: ["e3", "f4", "f5"], black: ["c4", "d4", "e5", "f6", "g6", "h6"] });
  assert.equal(text(s, move(s, "e3", "e5")), "e3×e5, removes c4, d4");
  game.applyMove(s, move(s, "e3", "e5"));
  for (const n of ["c4", "d4", "e5"]) assert.notEqual(at(s, n), BLACK, n);
  for (const n of ["f6", "g6", "h6"]) assert.equal(at(s, n), BLACK, n);
  assert.equal(game.toMove(s), BLACK);
});

test("parts tied for largest: the capturer chooses which to remove", () => {
  const s = position({ white: ["e3", "f4"], black: ["c4", "d4", "e5", "f5", "g5"] });
  // e3×e5 leaves Black c4:d4 and f5:g5, two pieces each.
  game.applyMove(s, move(s, "e3", "e5"));
  assert.equal(s.phase, "choose");
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(game.legalMoves(s).map((m) => name(s, m[0])).sort(), ["c4", "d4", "f5", "g5"]);
  assert.equal(text(s, move(s, "f5")), "removes f5, g5");
  game.applyMove(s, move(s, "f5"));
  assert.deepEqual(["c4", "d4", "f5", "g5"].map((n) => at(s, n)), [BLACK, BLACK, 0, 0]);
  assert.equal(game.toMove(s), BLACK);
});

test("figure 16: reaching the far row wins; so does taking the last piece", () => {
  const s = position({ white: ["e5"], black: ["f6", "g6"] });
  game.applyMove(s, move(s, "e5", "e8"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "goal");
  const t = position({ white: ["a5"], black: ["a7"] });
  game.applyMove(t, move(t, "a5", "a7"));
  assert.deepEqual(game.outcome(t), { winner: WHITE });
  assert.equal(t.reason, "captured");
});

test("no move may split your own group, nor go backward", () => {
  const s = position({ white: ["c2", "d3", "e4"], black: ["h8"] });
  assert.deepEqual(targets(s, "d3"), []);
  const row = (id) => +name(s, id).slice(1);
  assert.ok(game.legalMoves(s).every((m) => row(m[m.length - 1]) >= row(m[0])));
});

test("the AI takes a win on the far row", () => {
  const s = position({ white: ["c2", "d3", "d4", "d5", "d6", "d7", "e6"], black: ["h8", "h7", "h6", "h5"] });
  const m = mcts(game, s, { timeMs: 300, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});
