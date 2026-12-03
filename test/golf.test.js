import { test } from "node:test";
import assert from "node:assert/strict";
import { COLUMNS, OPTIONS, ROWS, SPEC } from "../games/golf/rules.js";
import { fits, isFree, newGame } from "../common/cards/waste.js";
import * as registered from "../games/golf/game.js";

test("the layout: seven columns of five, each card covered by the one below", () => {
  assert.equal(SPEC.slots.length, COLUMNS * ROWS);
  const s = newGame(SPEC, 1);
  assert.equal(s.stock.length, 52 - 35 - 1);
  assert.ok(s.up.every(Boolean), "every card is face up");
  const free = SPEC.slots.map((_, i) => i).filter((i) => isFree(SPEC, s, i));
  assert.deepEqual(free, [4, 9, 14, 19, 24, 29, 34]);
});

test("by default nothing goes on a King, and Ace and King do not wrap", () => {
  assert.ok(!fits(SPEC, 13, 12));
  assert.ok(!fits(SPEC, 13, 1) && !fits(SPEC, 1, 13));
  assert.ok(fits(SPEC, 12, 13));
});

test("the module exports a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
});

test("the Kings option: Block by default, Queen, or Wrap", () => {
  const [kings] = OPTIONS;
  assert.equal(kings.key, "kings");
  assert.equal(kings.value, SPEC.kings);
  assert.deepEqual(kings.choices.map((c) => c.value), ["block", "queen", "wrap"]);
});
