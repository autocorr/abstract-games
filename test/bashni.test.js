import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/bashni/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, QUIET_LIMIT, positionKey } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const keys = (s, moves) => moves.map((m) => m.map((id) => name(s, id)).join("-")).sort();
const path = (s, text) => text.split("-").map((n) => sq(s, n));
const at = (s, n) => s.towers[sq(s, n)];

// A position from { square: tower }, towers written bottom to top ("w" a
// white man, "W" a white king, "b" and "B" for Black).
function position(towers, turn = WHITE) {
  const s = newGame(game, {});
  s.towers.fill("");
  for (const [n, t] of Object.entries(towers)) s.towers[sq(s, n)] = t;
  s.turn = turn;
  s.moves = null;
  s.history = [positionKey(s)];
  return s;
}

const play = (s, text) => game.applyMove(s, path(s, text));

test("12 checkers each on the dark squares of the first three ranks", () => {
  const s = newGame(game, {});
  const count = (t) => s.towers.filter((x) => x === t).length;
  assert.equal(count("w"), 12);
  assert.equal(count("b"), 12);
  assert.equal(at(s, "a1"), "w");
  assert.equal(at(s, "h8"), "b");
  assert.deepEqual(keys(s, game.legalMoves(s)), ["a3-b4", "c3-b4", "c3-d4", "e3-d4", "e3-f4", "g3-f4", "g3-h4"]);
});

test("a capture puts the top checker under the capturer and frees the tower below", () => {
  const s = position({ c3: "w", d4: "wb", h8: "b" });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["c3-e5"]);
  assert.equal(describeMove(game, s, path(s, "c3-e5")), "c3×e5");
  play(s, "c3-e5");
  assert.equal(at(s, "e5"), "bw");
  assert.equal(at(s, "d4"), "w");
  assert.equal(at(s, "c3"), "");
});

test("men capture backward, and capturing is compulsory", () => {
  const s = position({ d4: "w", c3: "b", a1: "w" }, WHITE);
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-b2"]);
});

test("free choice among capture routes, carried to the end; no tower jumped twice", () => {
  // Abstract Play's test: a black king topping a tower at c1.
  const s = position({ c1: "wB", b2: "ww", b4: "Bw", b6: "w", d6: "w", d4: "w", f2: "w" }, BLACK);
  assert.deepEqual(keys(s, game.legalMoves(s)), [
    "c1-a3-c5-a7-e3-g1",
    "c1-a3-c5-e3-a7-g1",
    "c1-a3-c5-e3-g1-a7",
    "c1-a3-c5-e7",
    "c1-a3-c5-f8",
  ]);
  play(s, "c1-a3-c5-e7");
  assert.equal(at(s, "e7"), "wwwwB");
  assert.equal(at(s, "b2"), "w");
  assert.equal(at(s, "b4"), "B");
});

test("a tower jumped once may not be jumped again in the same move", () => {
  const s = position({ a1: "W", b2: "bb", h8: "b" });
  const moves = keys(s, game.legalMoves(s));
  assert.deepEqual(moves, ["a1-c3", "a1-d4", "a1-e5", "a1-f6", "a1-g7"]);
});

test("a man crowned mid-capture goes on capturing as a king", () => {
  const s = position({ b6: "w", c7: "b", f6: "b" });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["b6-d8-g5", "b6-d8-h4"]);
  assert.equal(describeMove(game, s, path(s, "b6-d8-g5")), "b6×d8=K×g5");
  play(s, "b6-d8-g5");
  assert.equal(at(s, "g5"), "bbW");
});

test("a king must land where it can capture again, if it can", () => {
  const s = position({ a1: "W", c3: "b", f4: "b" });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["a1-e5-g3", "a1-e5-h2"]);
});

test("crowning turns only the top checker into a king", () => {
  const s = position({ a6: "ww", b7: "b", h2: "b" });
  play(s, "a6-c8");
  assert.equal(at(s, "c8"), "bwW");
  const t = position({ g7: "bw", a1: "b" });
  play(t, "g7-h8");
  assert.equal(at(t, "h8"), "bW");
});

test("a captured king keeps its crown and returns when freed", () => {
  const s = position({ c3: "w", d4: "Bw", g7: "b" });
  play(s, "c3-e5");
  assert.equal(at(s, "d4"), "B");
  assert.equal(at(s, "e5"), "ww");
  assert.equal(s.turn, BLACK);
  assert.ok(keys(s, game.legalMoves(s)).includes("d4-f6"));
});

test("no legal move loses: blocked, or no towers left", () => {
  const u = position({ c3: "w", d4: "b" }, WHITE);
  play(u, "c3-e5");
  assert.deepEqual(game.outcome(u), { winner: WHITE });
  assert.equal(u.reason, "captured");
  const v = position({ a3: "w", h8: "b", g7: "w", f6: "w" }, WHITE);
  play(v, "a3-b4");
  assert.deepEqual(game.outcome(v), { winner: WHITE });
  assert.equal(v.reason, "blocked");
});

test("draws: 15 moves each without a capture or crowning, or a third repetition", () => {
  const s = position({ a1: "W", h8: "B" });
  s.quiet = QUIET_LIMIT - 1;
  play(s, "a1-b2");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "quiet");

  const t = position({ a1: "W", h8: "B" });
  const cycle = ["a1-b2", "h8-g7", "b2-a1", "g7-h8"];
  for (const m of cycle) play(t, m);
  assert.equal(game.outcome(t), null);
  for (const m of cycle) play(t, m);
  assert.deepEqual(game.outcome(t), { winner: 0 });
  assert.equal(t.reason, "repeated");
});

test("men moves and captures reset the repetition history", () => {
  const s = position({ a1: "W", h8: "B", c3: "w" });
  play(s, "a1-b2");
  assert.equal(s.history.length, 2);
  play(s, "h8-g7");
  play(s, "c3-d4");
  assert.equal(s.history.length, 1);
});
