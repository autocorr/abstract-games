import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/focus/game.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, SIZE, slotOf, positionKey } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const at = (s, n) => s.stacks[sq(s, n)];
const move = (s, from, to) => [from === "reserve" ? slotOf(s.turn) : sq(s, from), sq(s, to)];
const targets = (s, from) => game.legalMoves(s).filter((m) => m[0] === sq(s, from)).map((m) => s.board.cells[m[1]].tags.name).sort();

// A position from { square: stack }, stacks bottom to top as player digits.
function position(stacks, { turn = WHITE, goal = "last", reserve = [0, 0], captured = [0, 0] } = {}) {
  const s = newGame(game, { goal });
  s.stacks.fill("");
  for (const [n, st] of Object.entries(stacks)) s.stacks[sq(s, n)] = st;
  s.reserve = [0, ...reserve];
  s.captured = [0, ...captured];
  s.turn = turn;
  s.moves = null;
  s.history = [positionKey(s)];
  return s;
}

test("the board lacks three squares in each corner, with 18 pieces a side in pairs", () => {
  const s = newGame(game, {});
  assert.equal(SIZE, 52);
  const names = s.board.cells.map((c) => c.tags.name);
  for (const n of ["a1", "b1", "a2", "h8", "g8", "h7", "a7", "b8", "g1", "h2"]) assert.ok(!names.includes(n), n);
  for (const n of ["a3", "b2", "c1", "f8", "g7", "h6"]) assert.ok(names.includes(n), n);
  for (const p of ["1", "2"]) assert.equal(s.stacks.filter((st) => st === p).length, 18);
  const row = (r) => [..."bcdefg"].map((c) => at(s, c + r)).join("");
  assert.deepEqual([7, 6, 5, 4, 3, 2].map(row), ["112211", "221122", "112211", "221122", "112211", "221122"]);
  assert.equal(at(s, "a4"), "");
});

test("pieces move exactly as many squares as are lifted, orthogonally, over anything", () => {
  const s = position({ d4: "221", d5: "2", e4: "12222", c3: "2" });
  assert.deepEqual(targets(s, "d4"), ["a4", "b4", "c4", "d1", "d2", "d3", "d5", "d6", "d7", "e4", "f4", "g4"]);
  assert.deepEqual(targets(s, "e4"), []);   // Black's
  game.applyMove(s, move(s, "d4", "d6"));   // over d5
  assert.equal(at(s, "d6"), "21");
  assert.equal(at(s, "d4"), "2");           // left to Black
  assert.equal(at(s, "d5"), "2");
});

test("a move may not leave the board or enter a missing corner", () => {
  const s = position({ c1: "11111", e8: "2" });
  assert.deepEqual(targets(s, "c1"), ["c2", "c3", "c4", "c5", "c6", "d1", "e1", "f1"]);
});

test("pieces beyond five come off the bottom: own to the reserve, opposing captured", () => {
  // The rules' figure 3: four pieces onto three make seven.
  const s = position({ b4: "2121", f4: "122", c6: "2" });
  const m = move(s, "b4", "f4");
  assert.equal(describeMove(game, s, m), "b4–f4, captures 1, reserves 1");
  assert.deepEqual(game.applyMove(s, m), { captured: 1, reserved: 1 });
  assert.equal(at(s, "f4"), "22121");
  assert.equal(at(s, "b4"), "");
  assert.equal(s.reserve[WHITE], 1);
  assert.equal(s.captured[WHITE], 1);
  assert.equal(s.captured[BLACK], 0);
});

test("a reserve piece may go on any square, and takes a turn", () => {
  const s = position({ d4: "12222", e4: "1" }, { reserve: [1, 0] });
  assert.equal(game.legalMoves(s).filter((m) => m[0] === slotOf(WHITE)).length, SIZE);
  game.applyMove(s, move(s, "reserve", "d4"));
  assert.equal(at(s, "d4"), "22221");       // its own bottom piece comes back
  assert.equal(s.reserve[WHITE], 1);
  assert.equal(s.winner, WHITE);            // Black has nothing left
  assert.equal(s.reason, "stuck");
  assert.deepEqual(game.legalMoves(s), []);
});

test("a player with only a reserve is still in the game", () => {
  const s = position({ d4: "1", d5: "2" }, { reserve: [0, 1] });
  game.applyMove(s, move(s, "d4", "d5"));
  assert.equal(game.outcome(s), null);
  assert.equal(game.legalMoves(s).length, SIZE);
});

test("a capture game is won by the sixth or tenth capture", () => {
  const setup = { b4: "2221", f4: "22", c6: "2" };
  for (const [goal, before, winner] of [
    ["captures6", 4, null], ["captures6", 5, WHITE], ["captures10", 5, null], ["captures10", 9, WHITE], ["last", 9, null], ["hegemony", 9, null],
  ]) {
    const s = position(setup, { goal, captured: [before, 0] });
    game.applyMove(s, move(s, "b4", "f4"));
    assert.equal(s.captured[WHITE], before + 1);
    assert.equal(s.winner, winner, `${goal} from ${before}`);
    assert.equal(s.reason, winner ? "captures" : null);
  }
});

test("a capture game is also won by leaving the opponent without a move", () => {
  const s = position({ d4: "1", d5: "2" }, { goal: "captures10" });
  game.applyMove(s, move(s, "d4", "d5"));
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "stuck");
});

test("Hegemony is won once the opponent has no stack, whatever their reserve", () => {
  const s = position({ d4: "1", d5: "2" }, { goal: "hegemony", reserve: [0, 3] });
  game.applyMove(s, move(s, "d4", "d5"));
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "hegemony");
  assert.deepEqual(game.legalMoves(s), []);
  const t = position({ d4: "1", d5: "2", c6: "2" }, { goal: "hegemony" });
  game.applyMove(t, move(t, "d4", "d5"));
  assert.equal(game.outcome(t), null);
});

test("a position's third occurrence is a draw", () => {
  const s = position({ c1: "1", f8: "2" });
  for (let i = 0; i < 2; i++) {
    assert.equal(game.outcome(s), null);
    for (const [a, b] of [["c1", "d1"], ["f8", "e8"], ["d1", "c1"], ["e8", "f8"]]) game.applyMove(s, move(s, a, b));
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");
});

test("50 moves each without a capture is a draw, and a capture starts the count again", () => {
  const s = position({ c1: "1", f8: "2" });
  s.quiet = 99;
  game.applyMove(s, move(s, "c1", "d1"));
  assert.equal(s.reason, "quiet");
  const t = position({ b4: "2121", f4: "122", c6: "2" });
  t.quiet = 99;
  game.applyMove(t, move(t, "b4", "f4"));
  assert.equal(t.quiet, 0);
  assert.equal(game.outcome(t), null);
});

test("positions that differ have different keys", () => {
  const keys = ["1", "2", "11", "12", "21", "111", "222", "11111", "22222", ""].map((st) => positionKey(position({ d4: st, a3: "1" })));
  assert.equal(new Set(keys).size, keys.length);
});

test("the AI takes a win", () => {
  const s = position({ d4: "11", d6: "22", b2: "1", g3: "1" });
  assert.deepEqual(mcts(game, s, { timeMs: 200, rng: seededRng(1) }), move(s, "d4", "d6"));
});
