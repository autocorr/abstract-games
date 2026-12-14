import { test } from "node:test";
import assert from "node:assert/strict";
import { games } from "../games.js";
import { defaultOf } from "../common/sandbox/options.js";
import { newPosition, nextStone, act, clear, undo, count, lastCell, BLACK, WHITE } from "../common/sandbox/position.js";

test("alternate and 1-2-2 modes", () => {
  const pos = newPosition(40);
  const seq = [];
  for (let id = 0; id < 7; id++) { seq.push(nextStone(pos, "one-two").color); act(pos, "one-two", id); }
  assert.deepEqual(seq, [BLACK, WHITE, WHITE, BLACK, BLACK, WHITE, WHITE]);
  assert.equal(nextStone(pos, "alternate").color, BLACK);
  act(pos, "white", 10);
  assert.equal(nextStone(pos, "alternate").color, BLACK);
  clear(pos);
  assert.equal(nextStone(pos, "alternate").color, BLACK);
  assert.equal(nextStone(pos, "one-two").color, BLACK);
  undo(pos);
  assert.equal(count(pos, WHITE), 5);
});

test("remove and undo", () => {
  const pos = newPosition(40);
  act(pos, "black", 3);
  assert.equal(act(pos, "black", 3), false);
  assert.equal(act(pos, "remove", 4), false);
  act(pos, "remove", 3);
  assert.equal(pos.cells[3], 0);
  assert.equal(lastCell(pos), 3);
  undo(pos);
  assert.equal(pos.cells[3], BLACK);
  undo(pos);
  assert.equal(pos.cells[3], 0);
  assert.equal(undo(pos), false);
});

// Every registered sandbox: its module exports its spec (sandbox) and a
// thumbnail, and each choice of its first option gives a well-formed board.
for (const entry of games.filter((g) => g.sandbox)) {
  test(`${entry.id}: sandbox spec builds its boards`, async () => {
    const module = await import(new URL(`../${entry.module}`, import.meta.url));
    const spec = module.sandbox;
    assert.equal(spec.id, entry.id);
    assert.equal(typeof module.thumbnail, "function");
    const [first, ...rest] = Object.keys(spec.options);
    const choices = (key, values) => {
      const c = spec.options[key].choices;
      return (typeof c === "function" ? c(values) : c).map((x) => (typeof x === "object" ? x.value : x));
    };
    for (const v of choices(first, {})) {
      const values = { [first]: v };
      for (const key of rest) {
        const d = defaultOf(spec.options[key], values);
        assert.ok(choices(key, values).includes(d), `${key} default ${d} offered`);
        values[key] = d;
      }
      const board = spec.createBoard(values);
      assert.equal(board.cells.length, board.size);
      for (const c of board.cells) {
        assert.ok(c.poly.length >= 3);
        assert.equal(typeof spec.cellFill(c, false), "string");
        assert.equal(typeof spec.cellFill(c, true), "string");
      }
    }
  });
}
