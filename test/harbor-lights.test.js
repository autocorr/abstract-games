import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals, sideColor } from "../games/harbor-lights/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";
import { makePattern } from "../games/harbor-lights/patterns.js";
import { hexHexBoard } from "../common/board/hex.js";

const { scores } = internals;
const buildFresh = (side, pattern) => makePattern(hexHexBoard(side), pattern);

// An empty side-4 board with stones at axial coords [q, r].
function position({ black = [], white = [] } = {}) {
  const s = newGame(game, { size: 4, opening: "komi", komi: 2.5 });
  const at = ([q, r]) => s.board.at(q, r);
  for (const c of black) s.cells[at(c)] = 1;
  for (const c of white) s.cells[at(c)] = 2;
  return { s, at, score: () => scores(s.board, s.cells) };
}

test("the cells are checkered: no two neighbors share a color", () => {
  const { board } = newGame(game, { size: 7, pattern: "checkered", komi: 5.5 });
  for (const c of board.cells) for (const n of board.neighbours[c.id]) assert.notEqual(board.color[c.id], board.color[n]);
});

test("opposite sides share a color, and the three pairs differ", () => {
  for (let d = 0; d < 3; d++) assert.equal(sideColor(d), sideColor(d + 3));
  assert.deepEqual(new Set([0, 1, 2].map(sideColor)).size, 3);
});

test("a group off the edges scores nothing", () => {
  const { score } = position({ black: [[0, 0], [1, 0], [0, 1]] });
  assert.deepEqual(score(), [0, 0, 0]);
});

test("a group on one side scores its stones matching that side's color", () => {
  // Side 0 runs between the E corner (3, 0) and the NE corner (3, -3): q = 3.
  const { s, at, score } = position({ black: [[3, -1], [3, -2], [2, -1]] });
  assert.deepEqual(s.board.cells[at([3, -1])].tags.edges, [0]);
  const want = [[3, -1], [3, -2], [2, -1]].filter((c) => s.board.color[at(c)] === sideColor(0)).length;
  assert.equal(score()[1], want);
});

test("a group scores separately for every side it touches, corners on two", () => {
  // The E corner (3, 0) lies on sides 0 and 5.
  const { s, at, score } = position({ white: [[3, 0]] });
  assert.deepEqual(s.board.cells[at([3, 0])].tags.edges.sort(), [0, 5]);
  const color = s.board.color[at([3, 0])];
  const want = [0, 5].filter((d) => sideColor(d) === color).length;
  assert.equal(score()[2], want);
  // A line from W to E touches two opposite sides of one color and counts twice.
  const line = [-3, -2, -1, 0, 1, 2, 3].map((q) => [q, 0]);
  const p = position({ black: line });
  const sides = new Set(line.flatMap((c) => p.s.board.cells[p.at(c)].tags.edges));
  let expected = 0;
  for (const d of sides) expected += line.filter((c) => p.s.board.color[p.at(c)] === sideColor(d)).length;
  assert.equal(p.score()[1], expected);
  assert.ok(sides.has(2) || sides.has(3));
});

test("the game ends when the board is full and komi decides close games", () => {
  const s = newGame(game, { size: 4, opening: "komi", komi: 2.5 });
  game.playout(s, seededRng(7));
  assert.equal(s.empty, 0);
  assert.deepEqual(game.legalMoves(s), []);
  const t = scores(s.board, s.cells);
  assert.equal(game.outcome(s).winner, t[1] > t[2] + 2.5 ? 1 : 2);
  assert.equal(s.cells.filter((p) => p === 1).length, 19, "Black places the extra stone");
});

test("the edge bands follow the color scheme, opposite sides alike", () => {
  const board = game.createBoard({ size: 5, pattern: "checkered", komi: 5.5 });
  for (const scheme of Object.values(game.colorSchemes)) {
    const fills = game.boardDecor(board, scheme).map((d) => d.fill);
    assert.equal(fills.length, 6);
    for (let d = 0; d < 6; d++) assert.equal(fills[d], scheme.edges[sideColor(d)]);
  }
  assert.deepEqual(game.boardDecor(board, null), game.boardDecor(board, Object.values(game.colorSchemes)[0]));
});

test("every cell pattern but rings uses the three colors in roughly equal numbers", () => {
  for (const { value: pattern } of game.options.pattern.choices) {
    for (const size of game.options.size.choices) {
      const { board } = newGame(game, { size, pattern });
      const counts = [0, 0, 0];
      for (const c of board.cells) {
        assert.equal(c.tags.color, board.color[c.id]);
        counts[board.color[c.id]]++;
      }
      if (pattern === "rings") { assert.ok(counts.every((n) => n > 0)); continue; }
      for (const n of counts) assert.ok(Math.abs(n - board.size / 3) < board.size * 0.15, `${pattern} ${size}: ${counts}`);
    }
  }
});

test("rosettes are seven-cell flowers, and neighboring flowers differ", () => {
  const { board } = newGame(game, { size: 7, pattern: "rosettes" });
  const centre = board.at(0, 0);
  for (const n of board.neighbours[centre]) assert.equal(board.color[n], board.color[centre]);
  const next = board.at(2, 1);   // the next rosette's centre
  assert.notEqual(board.color[next], board.color[centre]);
});

test("wedges take the color of their side, and patterns are fixed per size", () => {
  const { board } = newGame(game, { size: 6, pattern: "wedges" });
  for (const c of board.cells) for (const d of c.tags.edges) {
    if (c.tags.edges.length === 1) assert.equal(board.color[c.id], sideColor(d));
  }
  for (const pattern of ["patches", "patches2", "patches3", "scattered", "scattered2", "scattered3"]) {
    const a = game.createBoard({ size: 5, pattern }), b = buildFresh(5, pattern);
    assert.deepEqual(Array.from(a.color), Array.from(b));
  }
});

test("offset wedges meet each side's color along about half of it, and variants differ", () => {
  const { board } = newGame(game, { size: 7, pattern: "offset-wedges" });
  for (let d = 0; d < 6; d++) {
    const side = board.cells.filter((c) => c.tags.edges.length === 1 && c.tags.edges[0] === d);
    const match = side.filter((c) => board.color[c.id] === sideColor(d)).length;
    assert.ok(match > 0 && match < side.length, `side ${d}: ${match}/${side.length}`);
  }
  for (const base of ["patches", "scattered"]) {
    const [a, b, c] = [base, base + "2", base + "3"].map((p) => buildFresh(6, p).join(""));
    assert.ok(a !== b && b !== c && a !== c, base);
  }
});

test("fully offset wedges meet each side's color only at corners", () => {
  for (const size of game.options.size.choices) {
    const { board } = newGame(game, { size, pattern: "full-offset-wedges" });
    for (const c of board.cells) {
      const { edges } = c.tags;
      if (edges.length === 1) assert.notEqual(board.color[c.id], sideColor(edges[0]));
      if (edges.length === 2) assert.ok(edges.some((d) => board.color[c.id] === sideColor(d)));
    }
  }
});

test("the two-stone swap opening is the default; the komi opening adds 5.5", () => {
  assert.equal(game.options.opening.default, "swap");
  assert.equal(newGame(game, { opening: "komi" }).komi, 5.5);
  const s = newGame(game, { size: 4 });
  assert.equal(s.komi, 0);
  game.applyMove(s, [0]);
  game.applyMove(s, [1]);
  assert.deepEqual([s.cells[0], s.cells[1]], [1, 2], "Black places a black stone and a white one");
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.deepEqual([s.cells[0], s.cells[1], game.toMove(s)], [2, 1, 1], "the stones exchange colors, and Black moves");
  game.playout(s, seededRng(5));
  const t = scores(s.board, s.cells);
  assert.equal(game.outcome(s).winner, t[1] > t[2] ? 1 : 2, "White wins ties");
});
