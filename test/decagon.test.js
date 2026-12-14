import { test } from "node:test";
import assert from "node:assert/strict";
import { searchTilings, replayTiling, classify } from "../games/decagon/tiling.js";
import { BOARDS } from "../games/decagon/boards.js";
import { sandbox } from "../games/decagon/game.js";

test("the 40-cell decagon has 9 five-fold symmetric tilings up to turns and mirrors", () => {
  const seen = new Set();
  let all = 0;
  searchTilings(2, (t) => { all++; seen.add(classify(t.tiles).canonical); return false; });
  assert.equal(all, 25);
  assert.equal(seen.size, 9);
  assert.equal(BOARDS[2].length, 9);
});

test("every listed board replays to 10k^2 rhombi, half thick, all distinct", () => {
  for (const [k, list] of Object.entries(BOARDS)) {
    const seen = new Set();
    for (const [code, sym] of list) {
      const tiler = replayTiling(+k, code);
      assert.equal(tiler.tiles.length, 10 * k * k);
      assert.equal(tiler.tiles.filter((t) => t.t === 2 || t.t === 3).length, 5 * k * k);
      const c = classify(tiler.tiles);
      assert.equal(c.sym, sym);
      seen.add(c.canonical);
    }
    assert.equal(seen.size, list.length);
  }
});

test("a board's cells are its tiling's rhombi, half of them thick", () => {
  const b = sandbox.createBoard({ size: 160, board: 1 });
  assert.equal(b.size, 160);
  assert.equal(b.cells.filter((c) => c.tags.thick).length, 80);
});
