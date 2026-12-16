import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/tak/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, FLAT, WALL, CAP, slotOf, generateMoves } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
// A stack move from square `from` carrying k pieces, dropped on the squares
// named: the stack is lifted (up to the board's width) and the pieces not
// carried dropped back on `from` first.
const stackMove = (s, from, k, ...drops) => {
  const lifted = Math.min(s.n, s.stacks[sq(s, from)].length);
  return [...Array(lifted - k + 1).fill(sq(s, from)), ...drops.map((n) => sq(s, n))];
};

// A position past the opening with the given stacks ({ a1: ["12", FLAT] },
// bottom to top), otherwise empty.
function position(stacks, { size = 5, turn = WHITE } = {}) {
  const s = newGame(game, { size });
  for (const [name, [owners, kind]] of Object.entries(stacks)) {
    s.stacks[sq(s, name)] = owners;
    s.top[sq(s, name)] = kind;
  }
  s.ply = 2;
  s.turn = turn;
  s.moves = generateMoves(s);
  return s;
}

const play = (s, m) => {
  assert.ok(has(s, m), `illegal ${moveKey(m)}`);
  const text = describeMove(game, game.clone(s), m, null, null);
  game.applyMove(s, m);
  return text;
};

test("the first turn places an opponent's flat stone, and nothing else", () => {
  const s = newGame(game, { size: 5 });
  assert.equal(s.moves.length, 25);
  assert.ok(s.moves.every((m) => m.length === 1));
  game.applyMove(s, [sq(s, "a1")]);
  assert.equal(s.stacks[sq(s, "a1")], String(BLACK));
  assert.deepEqual(s.stones, [0, 21, 20]);
  assert.ok(s.moves.every((m) => m.length === 1), "Black's first turn is a placement too");
  game.applyMove(s, [sq(s, "e5")]);
  assert.equal(s.stacks[sq(s, "e5")], String(WHITE));
  assert.ok(has(s, [slotOf(s, WHITE, WALL), sq(s, "c3")]));
  assert.ok(has(s, [slotOf(s, WHITE, CAP), sq(s, "c3")]));
  assert.ok(!has(s, [sq(s, "a1"), sq(s, "a2")]), "White does not control a1");
  assert.ok(has(s, [sq(s, "e5"), sq(s, "e4")]));
});

test("no capstones on small boards", () => {
  const s = position({}, { size: 4 });
  assert.ok(!s.moves.some((m) => m[0] === slotOf(s, WHITE, CAP)));
  assert.equal(game.hands(s)[0].slots.length, 2);
});

test("stack moves: carry limit, drops along a line, notation", () => {
  const s = position({ a1: ["2121211", FLAT] });
  // At most five (the board's width) of seven pieces.
  assert.ok(has(s, stackMove(s, "a1", 5, "a2", "a3", "a4", "a5", "a5")));
  assert.ok(!s.moves.some((m) => m.length > 10));
  assert.equal(play(s, stackMove(s, "a1", 3, "b1", "c1", "c1")), "3a1>12");
  assert.equal(s.stacks[sq(s, "a1")], "2121");
  assert.equal(s.stacks[sq(s, "b1")], "2");
  assert.equal(s.stacks[sq(s, "c1")], "11");
  assert.equal(s.top[sq(s, "a1")], FLAT);
});

test("standing stones and capstones block; a lone capstone flattens a wall", () => {
  const s = position({ a1: ["21", CAP], c1: ["2", WALL], a3: ["2", CAP], b2: ["1", FLAT] });
  assert.ok(has(s, stackMove(s, "a1", 2, "b1", "c1")), "the capstone alone onto the wall");
  assert.ok(!has(s, stackMove(s, "a1", 2, "c1", "c1")), "two pieces cannot cover a wall");
  assert.ok(!has(s, stackMove(s, "a1", 1, "a2", "a3")), "nothing covers a capstone");
  assert.equal(play(s, stackMove(s, "a1", 2, "b1", "c1")), "2a1>11*");
  assert.equal(s.stacks[sq(s, "c1")], "21");
  assert.equal(s.top[sq(s, "c1")], CAP);
  // A flat stone cannot move onto a wall.
  const t = position({ a1: ["1", FLAT], a2: ["2", WALL] });
  assert.ok(!has(t, stackMove(t, "a1", 1, "a2")));
});

test("placements: S and C notation, pieces leave the supply", () => {
  const s = position({});
  assert.equal(play(s, [slotOf(s, WHITE, WALL), sq(s, "c3")]), "Sc3");
  assert.equal(play(s, [slotOf(s, BLACK, CAP), sq(s, "d3")]), "Cd3");
  assert.deepEqual(s.stones, [0, 20, 21]);
  assert.deepEqual(s.caps, [0, 1, 0]);
});

test("a road wins; standing stones are not part of it", () => {
  const s = position({ a1: ["1", FLAT], b1: ["1", FLAT], c1: ["1", WALL], d1: ["1", FLAT] });
  game.applyMove(s, [sq(s, "e1")]);
  assert.equal(game.outcome(s), null);
  const t = position({ a1: ["1", FLAT], b1: ["1", CAP], c1: ["1", FLAT], d1: ["1", FLAT] });
  play(t, [sq(t, "e1")]);
  assert.deepEqual(game.outcome(t), { winner: WHITE });
  assert.equal(t.reason, "road");
  assert.equal(t.road.length, 5);
});

test("a move making roads for both players wins for the mover", () => {
  // White's top stone on a3 steps to b3, completing White's road up column
  // b and uncovering Black's stone, which completes Black's up column a.
  const stacks = {
    a1: ["2", FLAT], a2: ["2", FLAT], a3: ["21", FLAT], a4: ["2", FLAT], a5: ["2", FLAT],
    b1: ["1", FLAT], b2: ["1", FLAT], b4: ["1", FLAT], b5: ["1", FLAT],
  };
  const s = position(stacks);
  play(s, stackMove(s, "a3", 1, "b3"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  // Moving instead to a dead end hands Black the win.
  const t = position({ ...stacks, b2: ["1", WALL] });
  play(t, stackMove(t, "a3", 1, "b3"));
  assert.deepEqual(game.outcome(t), { winner: BLACK });
});

test("flat win when a player places the last piece, and a tie is a draw", () => {
  const s = position({ a1: ["1", FLAT], a3: ["2", FLAT], b3: ["2", WALL] });
  s.stones = [0, 1, 5];
  s.caps = [0, 0, 1];
  s.moves = generateMoves(s);
  play(s, [sq(s, "e5")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "supply");
  const t = position({ a1: ["1", FLAT], a3: ["2", FLAT] });
  t.stones = [0, 1, 5];
  t.caps = [0, 0, 0];
  t.moves = generateMoves(t);
  play(t, [slotOf(t, WHITE, WALL), sq(t, "e5")]);
  assert.deepEqual(game.outcome(t), { winner: 0 });
});

test("the AI takes a road in one", () => {
  const s = position({ a1: ["1", FLAT], b1: ["1", FLAT], c1: ["1", FLAT], d1: ["1", FLAT], a2: ["2", FLAT], b2: ["2", FLAT] });
  const m = alphaBeta(game, s, { timeMs: 200, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("the komi is added to Black's flat count", () => {
  const s = newGame(game, { size: 5, komi: 1.5 });
  Object.assign(s, { ply: 2, stones: [0, 1, 5], caps: [0, 0, 0] });
  s.stacks[sq(s, "a1")] = "1"; s.top[sq(s, "a1")] = FLAT;
  s.moves = generateMoves(s);
  play(s, [sq(s, "e5")]);   // White 2 flats, Black 0 + 1.5
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  const t = newGame(game, { size: 5, komi: 2 });
  Object.assign(t, { ply: 2, stones: [0, 1, 5], caps: [0, 0, 0] });
  t.stacks[sq(t, "a1")] = "1"; t.top[sq(t, "a1")] = FLAT;
  t.moves = generateMoves(t);
  play(t, [sq(t, "e5")]);
  assert.deepEqual(game.outcome(t), { winner: 0 });
});

test("7×7 has 40 stones and 2 capstones each", () => {
  const s = newGame(game, { size: 7 });
  assert.deepEqual([s.stones[1], s.caps[1]], [40, 2]);
});
