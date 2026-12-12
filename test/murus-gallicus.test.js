import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/murus-gallicus/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { ROMANS, GAULS, WALL, TOWER, generateMoves, positionKey, isSacrifice } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, a, b) => [sq(s, a), sq(s, b)];
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
// The far squares of the distributions of the tower on `from`.
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from) && !isSacrifice(m)).map((m) => name(s, m[1])).sort();

// A position with the named towers and walls, otherwise empty.
function position({ romans = {}, gauls = {}, turn = ROMANS }) {
  const s = newGame(game);
  s.cells.fill(0);
  for (const [p, pieces] of [[ROMANS, romans], [GAULS, gauls]]) {
    for (const n of pieces.towers || []) s.cells[sq(s, n)] = TOWER[p];
    for (const n of pieces.walls || []) s.cells[sq(s, n)] = WALL[p];
  }
  s.turn = turn;
  s.moves = generateMoves(s.cells, turn);
  s.seen = [positionKey(s)];
  return s;
}

test("8x7 board, eight towers a side on rows 1 and 7; the Romans move first", () => {
  const s = newGame(game);
  assert.equal(s.board.cells.length, 56);
  for (const f of "abcdefgh") {
    assert.equal(s.cells[sq(s, f + "1")], TOWER[ROMANS]);
    assert.equal(s.cells[sq(s, f + "7")], TOWER[GAULS]);
  }
  assert.equal(game.toMove(s), ROMANS);
  assert.deepEqual(targets(s, "a1"), ["a3", "c3"], "not sideways onto a friendly tower");
  assert.deepEqual(targets(s, "d1"), ["b3", "d3", "f3"]);
  assert.equal(s.moves.length, 20);
});

test("a tower distributes onto empty squares and friendly walls, not enemies or towers", () => {
  // The igGameCenter example: the tower on d3 may go west, north-west,
  // east (onto its own wall on e3) and south, but not north or north-east
  // (dark walls on d5, f5) nor south-west or south-east (light towers on b1, f1).
  const s = position({
    romans: { towers: ["d3", "b1", "f1"], walls: ["e3", "d4"] },
    gauls: { walls: ["d5", "f5"], towers: ["h7"] },
  });
  assert.deepEqual(targets(s, "d3"), ["b3", "b5", "d1", "f3"]);
  game.applyMove(s, move(s, "d3", "f3"));
  assert.equal(s.cells[sq(s, "d3")], 0);
  assert.equal(s.cells[sq(s, "e3")], TOWER[ROMANS], "the wall became a tower");
  assert.equal(s.cells[sq(s, "f3")], WALL[ROMANS]);
  assert.equal(game.toMove(s), GAULS);
  assert.equal(game.outcome(s), null);
});

test("a sacrifice removes an adjacent enemy wall, not a tower, and leaves a wall", () => {
  const s = position({
    romans: { towers: ["e5", "a1"] },
    gauls: { towers: ["d4", "h7"] },
    turn: GAULS,
  });
  const m = move(s, "d4", "e5");
  assert.ok(!has(s, m), "an enemy tower cannot be removed");
  s.cells[sq(s, "e5")] = WALL[ROMANS];
  s.moves = generateMoves(s.cells, GAULS);
  assert.ok(has(s, m));
  assert.ok(!has(s, move(s, "d4", "f6")), "no distribution through an enemy wall");
  assert.equal(describeMove(game, s, m), "d4×e5");
  game.applyMove(s, m);
  assert.equal(s.cells[sq(s, "d4")], WALL[GAULS]);
  assert.equal(s.cells[sq(s, "e5")], 0);
  assert.equal(game.outcome(s), null);
});

test("a stone on the far row wins; row 6 does not", () => {
  const s = position({ romans: { towers: ["c6", "a1"] }, gauls: { towers: ["h7"] } });
  assert.deepEqual(targets(s, "c6"), ["a4", "a6", "c4", "e4", "e6"], "no forward move from row 6");
  game.applyMove(s, move(s, "a1", "a3"));
  assert.equal(game.outcome(s), null);
  for (const to of ["b7", "d7", "f7"]) {
    const x = position({ romans: { towers: ["d5"] }, gauls: { towers: ["h7"] } });
    game.applyMove(x, move(x, "d5", to));
    assert.deepEqual(game.outcome(x), { winner: ROMANS }, to);
    assert.equal(x.reason, "breakthrough");
    assert.deepEqual(game.legalMoves(x), []);
    assert.deepEqual(game.outcomeLines(x), ["The Romans reached the far row."]);
  }
  const g = position({ romans: { towers: ["a1"] }, gauls: { towers: ["e3"] }, turn: GAULS });
  game.applyMove(g, move(g, "e3", "e1"));
  assert.deepEqual(game.outcome(g), { winner: GAULS });
});

test("a player with no move loses", () => {
  // The Gauls' only tower, on h7, is blocked by Roman towers on f7, f5 and h5.
  const s = position({ romans: { towers: ["a1", "f7", "f5", "h5"] }, gauls: { towers: ["h7"] } });
  game.applyMove(s, move(s, "a1", "a3"));
  assert.deepEqual(game.outcome(s), { winner: ROMANS });
  assert.equal(s.reason, "stuck");
  assert.deepEqual(game.outcomeLines(s), ["The Gauls cannot move."]);
});

test("a position coming up a third time is a draw; a sacrifice clears the record", () => {
  const s = position({ romans: { towers: ["a1"] }, gauls: { towers: ["h7"] } });
  const t = game.clone(s);
  game.applyMove(t, move(t, "a1", "a3"));
  const after = positionKey(t);
  s.seen = [after, positionKey(s), after];
  game.applyMove(s, move(s, "a1", "a3"));
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");

  const u = position({ romans: { towers: ["b2", "a1"] }, gauls: { walls: ["c3"], towers: ["h7"] } });
  game.applyMove(u, move(u, "b2", "c3"));
  assert.equal(u.seen.length, 1);
});

test("the AI takes an immediate breakthrough", () => {
  const s = position({ romans: { towers: ["d5", "a1"] }, gauls: { towers: ["h7", "a7", "b7"] } });
  const m = mcts(game, s, { iterations: 200, timeMs: 1000, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: ROMANS });
});

test("log text: distributions with a dash", () => {
  const s = newGame(game);
  assert.equal(describeMove(game, s, move(s, "c1", "c3")), "c1–c3");
});
