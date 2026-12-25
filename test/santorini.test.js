import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/santorini/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, WORKERS } = internals;

const sq = (name) => (name.charCodeAt(0) - 97) + 5 * (Number(name[1]) - 1);
const mv = (...names) => names.map(sq);
const has = (s, ...names) => game.legalMoves(s).some((m) => moveKey(m) === moveKey(mv(...names)));

// A position after the placements: workers by player, levels by square.
function position({ white, black, levels = {}, turn = WHITE }) {
  const s = newGame(game);
  for (const n of white) s.cells[sq(n)] = WHITE;
  for (const n of black) s.cells[sq(n)] = BLACK;
  for (const [n, level] of Object.entries(levels)) s.levels[sq(n)] = level;
  s.ply = WORKERS;
  s.turn = turn;
  s.moves = null;
  return s;
}

test("squares are named as the tests name them", () => {
  const s = newGame(game);
  for (const n of ["a1", "e1", "c3", "a5"]) assert.equal(s.board.cells[sq(n)].tags.name, n);
});

test("White places both workers, then Black, then White moves", () => {
  const s = newGame(game);
  const turns = [];
  for (const n of ["b2", "d4", "b4", "d2"]) {
    turns.push(game.toMove(s));
    assert.ok(has(s, n));
    game.applyMove(s, mv(n));
    assert.ok(!game.legalMoves(s).some((m) => m.length === 1 && m[0] === sq(n)), "a taken square");
  }
  assert.deepEqual(turns, [WHITE, WHITE, BLACK, BLACK]);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(game.legalMoves(s).every((m) => m.length === 3));
});

test("a worker climbs one level at most and drops any number", () => {
  const s = position({ white: ["c3", "a1"], black: ["e5", "e4"], levels: { c3: 0, b3: 1, d3: 2 } });
  assert.ok(has(s, "c3", "b3", "a3"));
  assert.ok(!has(s, "c3", "d3", "e3"));
  const high = position({ white: ["c3", "a1"], black: ["e5", "e4"], levels: { c3: 2 } });
  assert.ok(has(high, "c3", "c2", "c1"));
});

test("workers and domes bar both moving and building", () => {
  const s = position({ white: ["c3", "a1"], black: ["c4", "e4"], levels: { c3: 2, d3: 4 } });
  assert.ok(!has(s, "c3", "c4", "c5"));
  assert.ok(!has(s, "c3", "d3", "d2"));
  assert.ok(has(s, "c3", "b3", "b4"));
  assert.ok(!has(s, "c3", "b3", "c4"), "building under a worker");
  assert.ok(!has(s, "c3", "d2", "d3"), "building on a dome");
  assert.ok(!has(s, "c3", "b3", "d4"), "building out of reach");
});

test("building adds a level, also where the worker was, and a dome on the third", () => {
  const s = position({ white: ["c3", "a1"], black: ["e5", "e4"], levels: { c3: 1, b4: 3 } });
  const t = game.clone(s);
  game.applyMove(s, mv("c3", "b3", "c3"));
  assert.equal(s.levels[sq("c3")], 2);
  assert.equal(s.cells[sq("b3")], WHITE);
  assert.equal(s.cells[sq("c3")], 0);
  assert.equal(game.toMove(s), BLACK);
  game.applyMove(t, mv("c3", "b3", "b4"));
  assert.equal(t.levels[sq("b4")], 4);
});

test("climbing to the third level wins at once, without a build", () => {
  const s = position({ white: ["c3", "a1"], black: ["e5", "e4"], levels: { c3: 2, c4: 3 } });
  assert.ok(has(s, "c3", "c4"));
  assert.ok(!game.legalMoves(s).some((m) => m.length === 3 && m[1] === sq("c4")));
  assert.equal(describeMove(game, game.clone(s), mv("c3", "c4"), null, null), "c3–c4");
  game.applyMove(s, mv("c3", "c4"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(game.legalMoves(s).length, 0);
});

test("a player who cannot move loses", () => {
  const s = position({
    white: ["c3", "e5"], black: ["a1", "a2"],
    levels: { b1: 2, b2: 2, b3: 2, a3: 1, c3: 0, c4: 0 },
  });
  game.applyMove(s, mv("c3", "c4", "b4"));
  assert.equal(game.outcome(s), null, "a2 may still climb to a3");
  s.turn = WHITE;
  s.moves = null;
  game.applyMove(s, mv("c4", "b4", "a3"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "stuck");
});

test("the log names the move and the build", () => {
  const s = position({ white: ["b2", "a1"], black: ["e5", "e4"] });
  assert.equal(describeMove(game, s, mv("b2", "c3", "d4"), null, null), "b2–c3 +d4");
});

test("the AI climbs to win, and caps the opponent's only winning square", () => {
  const opts = { timeMs: 200, rng: seededRng(1) };
  const win = position({ white: ["c3", "a1"], black: ["e5", "e4"], levels: { c3: 2, c4: 3 } });
  assert.deepEqual(alphaBeta(game, win, opts), mv("c3", "c4"));
  const threat = position({ white: ["c3", "a1"], black: ["e5", "a5"], levels: { e5: 2, d4: 3 } });
  const reply = alphaBeta(game, threat, opts);
  assert.equal(reply[2], sq("d4"));
});
