import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/mixtour/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, positionKey, generateMoves } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const at = (s, n) => s.stacks[sq(s, n)];
// "b4<e4" for one piece from e4 onto b4, "b4<e4x2" for two.
const key = (s, m) => {
  if (m === "pass" || m.length === 1) return m === "pass" ? m : name(s, m[0]);
  const k = m.length - 1;
  return `${name(s, m[k])}<${name(s, m[0])}${k > 1 ? `x${k}` : ""}`;
};
const stackMoves = (s) => s.moves.filter((m) => m !== "pass" && m.length > 1).map((m) => key(s, m)).sort();
const move = (s, from, to, k = 1) => [...Array(k).fill(sq(s, from)), sq(s, to)];

// A position from { square: stack }, stacks bottom to top as player digits.
function position(stacks, { turn = WHITE, opts = {}, reserve } = {}) {
  const s = newGame(game, opts);
  s.stacks.fill("");
  for (const [n, st] of Object.entries(stacks)) s.stacks[sq(s, n)] = st;
  if (reserve) s.reserve = [0, ...reserve];
  s.turn = turn;
  s.history = [positionKey(s)];
  s.moves = generateMoves(s);
  return s;
}

test("the board starts empty and White may enter on any square", () => {
  const s = newGame(game, {});
  assert.equal(s.moves.length, 25);
  assert.deepEqual(s.reserve.slice(1), [20, 20]);
  game.applyMove(s, [sq(s, "c3")]);
  assert.equal(at(s, "c3"), "1");
  assert.equal(s.reserve[WHITE], 19);
  assert.equal(s.turn, BLACK);
});

test("a stack is reached from exactly its height away, past empty squares only (figure 2)", () => {
  // b4 is three high; e4 is three squares away. e1 is blocked by d2 and c3.
  const s = position({ b4: "212", e4: "2", e1: "12", d2: "22", c3: "222" });
  const moves = stackMoves(s);
  assert.ok(moves.includes("b4<e4"));
  assert.ok(!moves.some((m) => m.startsWith("b4<e1")));
  // Not the other way round: e4 is one high, and b4 is three away.
  assert.ok(!moves.some((m) => m.startsWith("e4<b4")));
});

test("a single piece is reached from every adjacent stack (figure 3)", () => {
  const s = position({ b2: "1", a2: "212", c2: "1", c3: "222", c1: "21", a1: "", a3: "" });
  const into = stackMoves(s).filter((m) => m.startsWith("b2<")).map((m) => m.replace(/x\d$/, ""));
  assert.deepEqual([...new Set(into)].sort(), ["b2<a2", "b2<c1", "b2<c2", "b2<c3"]);
});

test("any number of pieces of either color may be taken off the top", () => {
  const s = position({ b2: "1", c3: "122" });
  assert.deepEqual(stackMoves(s), ["b2<c3", "b2<c3x2", "b2<c3x3"]);
  game.applyMove(s, move(s, "c3", "b2", 2));
  assert.equal(at(s, "b2"), "122");
  assert.equal(at(s, "c3"), "1");
  assert.equal(describeMove(game, s, move(s, "b2", "c3")), "b2–c3");
});

test("the opponent's last move may not be taken straight back", () => {
  const s = position({ a1: "11", b2: "2", e5: "2" }, { reserve: [0, 0] });
  // a1 is two high: b2 cannot reach it, but a1 can reach b2.
  game.applyMove(s, move(s, "a1", "b2"));
  assert.equal(at(s, "a1"), "1");
  assert.equal(at(s, "b2"), "21");
  // Now a1 is one high, so b2's top piece could go straight back.
  const moves = stackMoves(s);
  assert.ok(!moves.includes("a1<b2"));
  assert.ok(moves.includes("a1<b2x2"));
});

test("a stack of five scores for the player on top and returns to the reserves", () => {
  const s = position({ a1: "2", b1: "1121" }, { reserve: [10, 10] });
  assert.equal(describeMove(game, s, move(s, "a1", "b1")), "a1–b1, Black scores");
  game.applyMove(s, move(s, "a1", "b1"));
  assert.equal(at(s, "b1"), "");
  assert.deepEqual(s.score.slice(1), [0, 1]);
  assert.deepEqual(s.reserve.slice(1), [13, 12]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("with more points to win, play goes on after a score", () => {
  const s = position({ a1: "1", b1: "2222" }, { opts: { target: 2 } });
  game.applyMove(s, move(s, "a1", "b1"));
  assert.deepEqual(s.score.slice(1), [1, 0]);
  assert.equal(game.outcome(s), null);
  assert.equal(s.turn, BLACK);
});

test("with no move you pass, and two passes draw", () => {
  const s = position({ a1: "1", c3: "2" }, { reserve: [0, 0] });
  assert.deepEqual(s.moves, ["pass"]);
  game.applyMove(s, "pass");
  assert.deepEqual(s.moves, ["pass"]);
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("Ouvert: the reserve never runs out", () => {
  const s = newGame(game, { supply: "ouvert" });
  for (let i = 0; i < 25; i++) game.applyMove(s, [i]);
  assert.equal(s.reserve[WHITE], Infinity);
});

test("a third repetition draws", () => {
  // A piece hopping round a square of single pieces.
  const s = position({ a1: "12", b1: "1", b2: "2", a2: "1" }, { reserve: [0, 0] });
  const ring = ["a1", "b1", "b2", "a2"];
  for (let i = 0; i < 8; i++) {
    assert.equal(game.outcome(s), null);
    game.applyMove(s, move(s, ring[i % 4], ring[(i + 1) % 4]));
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");
});
