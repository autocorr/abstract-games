import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/hordes-realm/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";

const BLACK = 1, WHITE = 2;
const E = 0, NE = 1, W = 3, SW = 4, SE = 5;

// A position from rows of ".", "b" and "w", top row first, as in the
// designer's figures.
function position(rows, { turn = WHITE, columns = "any", white = SW, black = E } = {}) {
  const s = newGame(game, { size: (rows.length + 1) / 2, columns });
  const text = rows.join("").replace(/\s/g, "");
  assert.equal(text.length, s.board.count);
  [...text].forEach((c, id) => { s.cells[id] = c === "b" ? BLACK : c === "w" ? WHITE : 0; });
  Object.assign(s, { phase: "play", turn, markers: { [BLACK]: black, [WHITE]: white } });
  return game.refresh(s);
}
const rowsOf = (s) => {
  const rows = [];
  for (const c of s.board.cells.slice(0, s.board.count)) (rows[c.coord.r + s.board.side - 1] ??= []).push(".bw"[s.cells[c.id]]);
  return rows.map((r) => r.join(""));
};
// The cell number `i` (from 0) of row `r`, both from the top left.
const at = (s, r, i) => s.board.cells.filter((c) => c.id < s.board.count && c.coord.r === r - s.board.side + 1)[i].id;
const has = (s, move) => game.legalMoves(s).some((m) => String(m) === String(move));
function play(s, ...moves) {
  for (const m of moves) {
    assert.ok(has(s, m), `${m} is legal`);
    game.applyMove(s, m);
  }
  return s;
}

// The first of the three boards in the designer's figure. White advances 2 to the east.
const FIGURE = [
  ".ww.",
  "wwbwb",
  "www.b.",
  "www..b.",
  "wwwwbb",
  ".wwwb",
  ".wbb",
];

test("the setup: a white center, two black pieces on the edge, then the markers", () => {
  const s = newGame(game, { size: 4 });
  assert.equal(s.cells[s.board.center], WHITE);
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.legalMoves(s).length, 18);
  play(s, [0]);
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.legalMoves(s).length, 17);
  play(s, [s.board.count - 1]);
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.legalMoves(s).length, 6);
  play(s, [s.board.count + E]);
  assert.equal(game.toMove(s), BLACK);
  assert.ok(!has(s, [s.board.count + E]), "a corner holds one marker");
  play(s, [s.board.count + W]);
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(s.markers, { [BLACK]: W, [WHITE]: E });
});

const FIGURE_AFTER = [
  ".ww.",
  "..wwb",
  "w..w..",
  "w..wwb.",
  "ww..wb",
  ".wwwb",
  ".wbb",
];
const two = (s, r, i) => [at(s, r, i), at(s, r, i + 2)];

test("the designer's figure: columns of two advance east, trading one for one", () => {
  const s = position(FIGURE);
  assert.ok(!has(s, two(s, 0, 1)), "the top row has no room for two");
  play(s, two(s, 2, 1));
  assert.equal(game.toMove(s), WHITE, "more columns can join");
  assert.ok(has(s, [at(s, 1, 0)]) && has(s, [at(s, 3, 1)]));
  assert.ok(!has(s, [at(s, 4, 2)]), "not next to a column that has moved");
  play(s, [at(s, 1, 0)], [at(s, 3, 1)], [at(s, 4, 2)]);
  assert.ok(has(s, [at(s, 5, 2)]), "the green column could join, but need not");
  play(s, "done");
  assert.deepEqual(rowsOf(s), FIGURE_AFTER);
  assert.equal(game.toMove(s), BLACK);
});

test("the figure's columns, but the top one, can also move three", () => {
  const s = position(FIGURE);
  play(s, [at(s, 2, 0), at(s, 2, 3)]);
  assert.ok(!has(s, [at(s, 1, 0)]));
  // "The back piece would have ended at #30."
  assert.equal(rowsOf(s)[2], "...ww.");
});

test("with columns that must join, they all do at once", () => {
  const s = position(FIGURE, { columns: "all" });
  play(s, two(s, 2, 1));
  assert.equal(game.toMove(s), BLACK);
  // The fifth row's column too, as far as the enemy there.
  assert.deepEqual(rowsOf(s), [...FIGURE_AFTER.slice(0, 5), ".w..w", ".wbb"]);
});

test("reinforcing fills the cells toward the marker that touch no enemy", () => {
  const s = position([
    "....",
    ".w...",
    "......",
    "..w....",
    "......",
    "b...w",
    "....",
  ], { white: E });
  const corner = (d) => s.board.count + d;
  assert.ok(!has(s, [corner(E), corner(E)]) && has(s, [corner(E), corner(W)]));
  play(s, [corner(E), corner(NE)]);
  assert.deepEqual(rowsOf(s), ["....", ".ww..", "......", "..ww...", "......", "b...w", "...."]);
  assert.equal(s.markers[WHITE], NE);
  assert.equal(game.toMove(s), BLACK);

  const t = position(["....", ".....", "......", "..w.b..", "......", ".....", "...."], { white: E });
  assert.ok(!game.legalMoves(t).some((m) => m[0] >= t.board.count), "an enemy is next to the only cell");
});

test("where two columns in one line could join, one may: a choice even if columns must join", () => {
  const rows = ["....", ".....", ".ww...", "wwbww..", "......", ".....", "b..."];
  for (const columns of ["any", "all"]) {
    for (const [rear, result] of [[0, "..www.."], [3, "wwb..ww"]]) {
      const s = position(rows, { columns });
      play(s, [at(s, 2, 1), at(s, 2, 3)]);
      const joins = game.legalMoves(s).filter((m) => m !== "done").map(String).sort();
      assert.deepEqual(joins, [at(s, 3, 0), at(s, 3, 3)].map(String).sort());
      assert.equal(game.legalMoves(s).includes("done"), columns === "any");
      play(s, [at(s, 3, rear)]);
      assert.equal(rowsOf(s)[3], result);
      assert.equal(game.toMove(s), BLACK, "no other column can join");
    }
  }
});

test("eliminating the enemy wins, also with one's own last piece", () => {
  const s = position(["....", ".....", "......", "..wwb..", "......", ".....", "...."]);
  play(s, [at(s, 3, 2), at(s, 3, 4)]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  const t = position(["....", ".....", "......", "...wb..", "......", ".....", "...."]);
  play(t, [at(t, 3, 3), at(t, 3, 4)]);
  assert.deepEqual(game.outcome(t), { winner: WHITE });
  assert.deepEqual(game.legalMoves(t), []);
});

test("losing your last piece to a bigger enemy loses", () => {
  const s = position(["....", ".....", "......", "...wbb.", "......", ".....", "...."]);
  play(s, [at(s, 3, 3), at(s, 3, 4)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("a turn may not bring back a position", () => {
  const s = position(["w...", ".....", "......", ".......", "......", ".....", "...b"]);
  const w = [at(s, 0, 0), at(s, 0, 1)], b = [at(s, 6, 3), at(s, 6, 2)];
  play(s, w, b, [...w].reverse());
  assert.ok(!has(s, [...b].reverse()), "this would be the first position again");
  assert.ok(game.legalMoves(s).length > 0);
});

test("three turns each with no change in the counts: more pieces win, and White wins ties", () => {
  const cases = [["...b", WHITE], ["..bb", BLACK]];
  for (const [last, winner] of cases) {
    const s = position(["w...", ".....", "......", ".......", "......", ".....", last]);
    let w = at(s, 0, 0), b = at(s, 6, last.indexOf("b"));
    for (let i = 0; i < 3; i++) {
      assert.equal(game.outcome(s), null);
      const to = s.board.nbr[w * 6 + E], back = s.board.nbr[b * 6 + W];
      play(s, [w, to]);
      if (i < 2) play(s, [b, back]);
      else play(s, game.legalMoves(s).find((m) => m[0] < s.board.count && !s.cells[m[1]]));
      if (s.front) play(s, "done");
      w = to; b = back;
    }
    assert.deepEqual(game.outcome(s), { winner });
    assert.equal(s.reason, "stalemate");
  }
});

test("the marker shows as a tile in its owner's color", () => {
  const s = position(FIGURE, { black: E, white: SE });
  const tiles = game.piecesOf(s).filter((p) => p.tile);
  assert.equal(game.piecesOf(s).filter((p) => p.image).length, 2, "with an arrow on each");
  assert.deepEqual(tiles, [{ id: s.board.count + E, player: BLACK, tile: true }, { id: s.board.count + SE, player: WHITE, tile: true }]);
});

test("the AI plays whole turns that are legal, and finishes off the enemy", () => {
  const s = position(["....", ".....", "......", ".wwwbb.", "......", ".....", "...."]);
  play(s, mcts(game, s, { iterations: 50, rng: seededRng(1) }));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  for (const columns of ["any", "all"]) {
    const t = newGame(game, { columns }), rng = seededRng(3);
    let plies = 0;
    while (!game.outcome(t)) {
      play(t, game.aiMove(t, { iterations: 10, rng }));
      assert.ok(++plies < 2000);
    }
  }
});

test("the AI opens on two edge cells on every board, and answers any first cell", () => {
  for (const size of [4, 5, 6, 7, 8]) {
    for (let seed = 1; seed < 20; seed++) {
      const s = newGame(game, { size }), rng = seededRng(seed);
      const legal = game.legalMoves(s);
      play(s, seed % 2 ? game.aiMove(s, { rng }) : legal[seed % legal.length]);
      play(s, game.aiMove(s, { rng }));
      assert.equal(s.phase, "markers");
    }
  }
});

test("the AI beats random play from either side", () => {
  for (const me of [BLACK, WHITE]) {
    const s = newGame(game), rng = seededRng(5 + me);
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s);
      game.applyMove(s, s.turn === me ? game.aiMove(s, { iterations: 10, rng }) : legal[Math.floor(rng() * legal.length)]);
    }
    assert.equal(game.outcome(s).winner, me);
  }
});
