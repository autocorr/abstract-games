import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS, GOAL, LIMIT, PER_COLUMN, canPlay, cardsLeft, count, go, isOver, isWon, mustGo, newGame, play, playable,
  scoreStack, scoringName, value,
} from "../games/cribbage-solitaire/rules.js";
import * as registered from "../games/cribbage-solitaire/game.js";
import { pushScores, solve, winnableDeal } from "../games/cribbage-solitaire/solver.js";
import { seededRng } from "../common/rng.js";
import { DEALS } from "../games/cribbage-solitaire/rules.js";

const card = (rank, suit = "S") => ({ rank, suit });
const stack = (...ranks) => ranks.map((r, i) => card(r, "SHDC"[i % 4]));
const points = (st) => scoreStack(st).reduce((t, p) => t + p.points, 0);
const kinds = (st) => scoreStack(st).map((p) => p.kind);

test("the deal: four columns of 13 face-up cards, every card once", () => {
  const s = newGame(7);
  assert.equal(s.columns.length, COLUMNS);
  assert.ok(s.columns.every((col) => col.length === PER_COLUMN));
  assert.equal(new Set(s.columns.flat().map((c) => c.id)).size, 52);
  assert.deepEqual(newGame(7), s, "a deal number gives the same deal");
  assert.equal(s.score, 0);
  assert.equal(s.stack.length, 0);
});

test("values: Ace 1, face cards 10", () => {
  assert.equal(value(card(1)), 1);
  assert.equal(value(card(9)), 9);
  assert.equal(value(card(10)), 10);
  assert.equal(value(card(11)), 10);
  assert.equal(value(card(13)), 10);
});

test("Jack first, fifteen and thirty-one score 2", () => {
  assert.deepEqual(kinds(stack(11)), ["heels"]);
  assert.equal(points(stack(11)), 2);
  assert.equal(points(stack(12)), 0);
  assert.equal(points(stack(11, 2)), 0, "a Jack scores only as the first card");
  assert.deepEqual(kinds(stack(8, 7)), ["15"]);
  assert.deepEqual(kinds(stack(10, 12, 11, 1)), ["31"]);
});

test("sets of 2, 3 and 4 score 2, 6 and 12", () => {
  assert.equal(points(stack(4, 4)), 2);
  assert.equal(points(stack(4, 4, 4)), 6);
  assert.equal(points(stack(2, 4, 4, 4, 4)), 12);
  assert.equal(points(stack(4, 4, 2)), 0, "the set must end with the top card");
  assert.equal(points(stack(5, 5, 5)), 2 + 6, "a fifteen and three of a kind");
});

test("runs of 3 to 7 in any order score one a card", () => {
  assert.equal(points(stack(13, 11, 12)), 3);
  assert.equal(points(stack(2, 4, 3, 1)), 4);
  assert.equal(points(stack(1, 2, 3, 4, 5, 6, 7)), 7);
  assert.equal(points(stack(5, 3, 4)), 3);
  assert.equal(points(stack(6, 3, 4, 5, 6)), 4, "the longest run ending with the top card");
  assert.equal(points(stack(9, 3, 5)), 0);
  assert.equal(points(stack(12, 13, 1)), 0, "no wrapping from King to Ace");
  assert.equal(points(stack(4, 4, 5, 6)), 3, "a repeated rank ends the run");
  assert.equal(points(stack(4, 6, 5)), 2 + 3, "a fifteen and a run");
});

test("play: only cards that keep the count at 31 or under; go only when none fits", () => {
  // Deal by column: column k gets cards k, k+4, ...; the last card dealt to
  // a column is its playable one.
  const ranks = [];
  for (let i = 0; i < 52; i++) ranks.push({ rank: (i % 13) + 1, suit: "SHDC"[Math.floor(i / 13)] });
  // Make the playable cards 10, 10, 10, 2.
  const deck = ranks.slice();
  const tail = [card(10, "S"), card(10, "H"), card(10, "D"), card(2, "C")];
  const s = newGame(1, { deck: [...deck.slice(0, 48), ...tail] });
  assert.deepEqual(s.columns.map((col) => col.at(-1).rank), [10, 10, 10, 2]);
  play(s, 0);
  play(s, 1);
  assert.equal(count(s), 20);
  assert.ok(!mustGo(s));
  assert.throws(() => go(s));
  play(s, 3);
  assert.equal(count(s), 22);
  assert.ok(playable(s).every((c) => canPlay(s, c)));
  while (!mustGo(s)) play(s, playable(s)[0]);
  assert.ok(count(s) <= LIMIT);
  const before = s.stack.length;
  go(s);
  assert.equal(s.stack.length, 0);
  assert.equal(s.done, before);
  assert.equal(cardsLeft(s) + s.done, 52);
});

test("a whole game plays out every card, and 61 wins", () => {
  for (let n = 1; n <= 20; n++) {
    const s = newGame(n);
    while (!isOver(s)) {
      if (mustGo(s)) go(s);
      else play(s, playable(s)[0]);
      assert.ok(count(s) <= LIMIT);
    }
    assert.equal(s.done + s.stack.length, 52);
    assert.equal(isWon(s), s.score >= GOAL);
  }
});

test("scoring names", () => {
  assert.deepEqual(scoreStack(stack(5, 5, 5)).map(scoringName), ["Fifteen", "Three of a kind"]);
  assert.deepEqual(scoreStack(stack(1, 2, 3, 4)).map(scoringName), ["Run of 4"]);
  assert.deepEqual(scoreStack(stack(11)).map(scoringName), ["Jack first"]);
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(typeof registered.newGame, "function");
});

// Play a solver line through the rules.
function replay(s, line) {
  for (const m of line) {
    if (m === "go") go(s);
    else play(s, m);
  }
  return s;
}

test("the solver's winning lines follow the rules and reach 61", () => {
  let won = 0;
  for (let n = 1; n <= 10; n++) {
    const line = solve(newGame(n));
    if (!line) continue;
    won++;
    assert.ok(isWon(replay(newGame(n), line)), `deal ${n}`);
  }
  assert.ok(won >= 5, `the solver wins most deals (${won} of 10)`);
});

test("the solver finds no line past what a deal allows", () => {
  // Near the end of a game, a target far above the score is out of reach.
  const s = newGame(3);
  while (cardsLeft(s) > 8) {
    if (mustGo(s)) go(s);
    else play(s, playable(s)[0]);
  }
  assert.equal(solve(s, { target: s.score + 100 }), null);
  const line = solve(s, { target: s.score });
  assert.deepEqual(line, []);
});

test("the solver plays on from a game in progress", () => {
  const s = newGame(5);
  for (let k = 0; k < 10; k++) {
    if (mustGo(s)) go(s);
    else play(s, playable(s)[0]);
  }
  const line = solve(s, { target: s.score + 10 });
  assert.ok(line, "ten more points are within reach");
  const before = s.score;
  assert.ok(replay(s, line).score >= before + 10);
});

test("winnable deals are deals the solver wins", () => {
  let k = 0;
  const rng = () => [0.25, 0.5][k++ % 2];
  const n = winnableDeal(rng);
  assert.ok(Number.isInteger(n) && n >= 1 && n <= DEALS);
  assert.ok(solve(newGame(n)));
});

test("the solver scores stacks as the rules do", () => {
  const rng = seededRng(11);
  for (let k = 0; k < 5000; k++) {
    // A random stack of up to 31, from ranks drawn small enough to make long runs and sets.
    const top = 1 + Math.floor(rng() * 13);
    const ranks = [];
    let total = 0;
    for (;;) {
      const r = 1 + Math.floor(rng() * top);
      if (total + value(card(r)) > LIMIT || ranks.filter((x) => x === r).length === 4) break;
      ranks.push(r);
      total += value(card(r));
    }
    const expected = ranks.map((_, i) => points(stack(...ranks.slice(0, i + 1))));
    assert.deepEqual(pushScores(ranks), expected, ranks.join(","));
  }
});
