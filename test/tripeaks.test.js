import { test } from "node:test";
import assert from "node:assert/strict";
import { ROWS, SPEC } from "../games/tripeaks/rules.js";
import { fits, isFree, newGame } from "../common/cards/waste.js";
import * as registered from "../games/tripeaks/game.js";

test("the layout: three peaks of 28 cards in rows of 3, 6, 9 and 10", () => {
  assert.equal(SPEC.slots.length, 28);
  const counts = new Map();
  for (const p of SPEC.slots) counts.set(p.y, (counts.get(p.y) ?? 0) + 1);
  assert.deepEqual([...counts.values()], ROWS);
});

test("each covered card lies under the two cards half a card to either side of it in the next row", () => {
  for (const p of SPEC.slots) {
    if (!p.coveredBy.length) continue;
    assert.equal(p.coveredBy.length, 2);
    const [a, b] = p.coveredBy.map((j) => SPEC.slots[j]);
    assert.ok(a.y > p.y && b.y === a.y);
    assert.deepEqual([a.x, b.x], [p.x - 0.5, p.x + 0.5]);
  }
});

test("the deal: the bottom row face up and free, the rest face down, 23 in the stock", () => {
  const s = newGame(SPEC, 1);
  const bottom = SPEC.slots.map((_, i) => i).filter((i) => SPEC.slots[i].y === 1.5);
  assert.deepEqual(s.up.map((u, i) => u === bottom.includes(i)), s.up.map(() => true));
  assert.ok(bottom.every((i) => isFree(SPEC, s, i)));
  assert.equal(s.stock.length, 23);
});

test("Ace and King wrap, and a King does not block", () => {
  assert.ok(fits(SPEC, 13, 1) && fits(SPEC, 1, 13) && fits(SPEC, 13, 12));
});

test("the module exports a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
});
