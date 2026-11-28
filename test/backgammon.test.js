import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/backgammon/game.js";
import { newGame, replay, CHANCE } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, BAR, OFF, cellOf } = internals;

// A position with White to play `dice`: `white` and `black` map each
// player's own point numbers (25 the bar, 0 off) to checker counts; the rest
// of the 15 are borne off.
function position(white, black, dice, turn = WHITE) {
  const s = newGame(game);
  for (const [p, spec] of [[WHITE, white], [BLACK, black]]) {
    const a = new Int8Array(26);
    let n = 0;
    for (const [i, c] of Object.entries(spec)) { a[i] = c; n += c; }
    a[OFF] += 15 - n;
    s.pos[p] = a;
  }
  s.phase = "move";
  s.turn = turn;
  s.rolled = dice.slice(0, 2);
  s.dice = dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice();
  s.steps = null;
  return s;
}

// The legal moves as "from/to" in the mover's numbering.
function steps(s) {
  return internals.legalSteps(s).map((m) => `${m.from}/${m.to}`).sort();
}

test("backgammon: starting position and pip counts", () => {
  const s = newGame(game);
  for (const p of [WHITE, BLACK]) {
    assert.equal(s.pos[p].reduce((a, b) => a + b, 0), 15);
    assert.equal(internals.pips(s.pos[p]), 167);
  }
  // White's 24-point is Black's 1-point.
  assert.equal(cellOf(WHITE, 24), cellOf(BLACK, 1));
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), null);
});

test("backgammon: the opening roll rerolls ties and the higher die plays both", () => {
  const { state: s } = replay(game, {}, ["roll:4", "roll:4", "roll:3", "roll:5"]);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(s.dice, [3, 5]);
  const { state: t } = replay(game, {}, ["roll:6", "roll:1"]);
  assert.equal(game.toMove(t), WHITE);
  assert.deepEqual(t.dice, [6, 1]);
});

test("backgammon: points held by two or more opposing checkers are blocked", () => {
  // White on 13 with 6-5; Black holds White's 8 and 7 (Black's 17, 18).
  const s = position({ 13: 1 }, { 17: 2, 18: 2 }, [6, 5]);
  assert.deepEqual(steps(s), []);
  assert.deepEqual(game.legalMoves(s), ["pass"]);
});

test("backgammon: a checker on the bar must enter first", () => {
  const s = position({ [BAR]: 1, 13: 5 }, { 6: 2 }, [6, 3]);
  // Black's 6-point is White's 19: entering with a 6 is blocked.
  assert.deepEqual(steps(s), ["25/22"]);
  game.applyMove(s, [cellOf(WHITE, BAR), cellOf(WHITE, 22)]);
  assert.ok(steps(s).every((m) => m.endsWith(`/${Number(m.split("/")[0]) - 6}`)));
});

test("backgammon: hitting a blot sends it to the bar", () => {
  const s = position({ 13: 2 }, { 15: 1 }, [3, 1]);
  const info = game.applyMove(s, [cellOf(WHITE, 13), cellOf(WHITE, 10)]);
  assert.equal(info.hit, true);
  assert.equal(s.pos[BLACK][BAR], 1);
  assert.equal(s.pos[BLACK][15], 0);
});

test("backgammon: you must play both dice if you can", () => {
  // White's 5 and 8 (Black's 20 and 17) are blocked. 13/7 leaves no 2 to
  // play, so only the starts of a full 6-2 are legal.
  const s = position({ 13: 1, 10: 1 }, { 20: 2, 17: 2 }, [6, 2]);
  assert.deepEqual(steps(s), ["10/4", "13/11"]);
});

test("backgammon: if only one die can be played, it must be the larger", () => {
  // 20-6 = 14 and 20-4 = 16 are open, but White's 10 (Black's 15) is
  // blocked, so either die leaves the other unplayable: play the 6.
  const s = position({ 20: 1 }, { 15: 2 }, [4, 6]);
  assert.deepEqual(steps(s), ["20/14"]);
});

test("backgammon: bearing off, with higher dice from the highest point", () => {
  const s = position({ 4: 1, 2: 1 }, { 24: 1 }, [6, 1]);
  // 6 bears off from the 4 (highest); 1 moves 4/3 or 2/1.
  assert.deepEqual(steps(s), ["2/1", "4/0", "4/3"]);
  // A checker outside the home board blocks bearing off.
  const t = position({ 7: 1, 2: 1 }, { 24: 1 }, [2, 5]);
  assert.ok(!steps(t).includes("2/0"));
  // Two dice that both bear off one checker: the smaller is used.
  const u = position({ 2: 1, 1: 1 }, { 24: 1 }, [5, 3]);
  game.applyMove(u, [cellOf(WHITE, 2), cellOf(WHITE, OFF)]);
  assert.deepEqual(u.dice, [5]);
});

test("backgammon: bearing off the last checker wins; gammons and backgammons", () => {
  const s = position({ 1: 1 }, { 24: 1, 6: 14 }, [3, 2]);
  game.applyMove(s, [cellOf(WHITE, 1), cellOf(WHITE, OFF)]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(internals.winKind(s), "backgammon");
  assert.deepEqual(game.legalMoves(s), []);
  const t = position({ 1: 1 }, { 6: 15 }, [3, 2]);
  game.applyMove(t, [cellOf(WHITE, 1), cellOf(WHITE, OFF)]);
  assert.equal(internals.winKind(t), "gammon");
  const u = position({ 1: 1 }, { 6: 14 }, [3, 2]);
  game.applyMove(u, [cellOf(WHITE, 1), cellOf(WHITE, OFF)]);
  assert.equal(internals.winKind(u), "single");
});

test("backgammon: doubles play four times, and the turn passes after", () => {
  const s = position({ 13: 4 }, { 24: 1 }, [2, 2]);
  for (let i = 0; i < 4; i++) {
    assert.equal(game.toMove(s), WHITE);
    game.applyMove(s, [cellOf(WHITE, 13), cellOf(WHITE, 11)]);
  }
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), BLACK);
});

test("backgammon: the log uses the mover's point numbers", () => {
  const moves = ["roll:6", "roll:1", [cellOf(WHITE, 13), cellOf(WHITE, 7)], [cellOf(WHITE, 8), cellOf(WHITE, 7)],
    "roll:3", "roll:1", [cellOf(BLACK, 8), cellOf(BLACK, 5)], [cellOf(BLACK, 6), cellOf(BLACK, 5)]];
  let s = newGame(game);
  const texts = [];
  for (const m of moves) {
    const before = game.clone(s);
    const info = game.applyMove(s, m);
    texts.push(describeMove(game, before, m, info));
  }
  assert.deepEqual(texts, ["", "White rolled 6, Black rolled 1: White starts", "13/7", "8/7", "", "rolled 3-1", "8/5", "6/5"]);
});
