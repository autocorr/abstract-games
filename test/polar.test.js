import { test } from "node:test";
import assert from "node:assert/strict";
import game, { scores, triangle, internals } from "../games/polar/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const { place, legal } = internals;
const B = 1, W = 2;

// A position in play (setup and swap done) from rows of text, top row first:
// B, W or a dot. Stones are placed in reading order, so the position must
// stay legal along the way when it is legal at the end in that order.
function position(rows, turn = B) {
  const n = rows.length;
  const s = newGame(game, { size: n });
  s.phase = 2;
  s.swapClosed = true;
  s.turn = turn;
  const at = (col, row) => s.board.at(col, row);
  rows.forEach((line, r) => [...line].forEach((ch, col) => {
    if (ch !== ".") place(s, at(col, n - 1 - r), ch === "B" ? B : W);
  }));
  return { s, at: (name) => s.board.cells.findIndex((c) => c.tags.name === name) };
}

// The finished 13x13 game on mindsports.nl: "White holds the majority in 7
// groups, Black in 5 groups. White wins by 124 to 101."
const EXAMPLE = [
  ".W..WWB.WW..B",
  "B.BB.WW.W.BW.",
  "W.WB.W.BWW..B",
  ".B..W.BBW.B.W",
  "BBB.B.BBWW.B.",
  "BW.W.W.BW.BBB",
  "B.WWWWB.W..WW",
  ".BBBBBB..BB.W",
  "W...B..WBB.B.",
  ".WWB.WW.B.WWW",
  "B.WBB.B.BB..W",
  "B.WW.W.W..WB.",
  "B.WW.WB.WWWBB",
];

test("the worked example scores 101 to 124: n is the larger section's size", () => {
  const { s } = position(EXAMPLE);
  assert.deepEqual(scores(s), [0, 101, 124]);
});

test("the worked example is finished: neither player has a legal point", () => {
  const { s } = position(EXAMPLE);
  for (let p = 0; p < s.cells.length; p++) {
    if (s.cells[p]) continue;
    assert.equal(legal(s, p, B), false);
    assert.equal(legal(s, p, W), false);
  }
});

test("triangular numbers", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(triangle), [1, 3, 6, 10, 15]);
});

test("a group may hold at most two sections", () => {
  const { s, at } = position([
    ".........",
    ".........",
    ".........",
    ".........",
    "...BW....",
    ".........",
    ".........",
    ".........",
    ".........",
  ]);
  // d5 black, e5 white. Black may extend its own section...
  assert.equal(legal(s, at("c5"), B), true);
  assert.equal(legal(s, at("d4"), B), true);
  // ...and White its own...
  assert.equal(legal(s, at("f5"), W), true);
  // ...but a white stone next to d5 away from e5 makes a second white section.
  assert.equal(legal(s, at("c5"), W), false);
  assert.equal(legal(s, at("d4"), W), false);
  // e4 touches e5 only (d5 is diagonal): fine for White, but for Black a
  // second black section.
  assert.equal(legal(s, at("e4"), W), true);
  assert.equal(legal(s, at("e4"), B), false);
});

test("joining two groups needs every section to merge but one", () => {
  const { s, at } = position([
    ".........",
    ".........",
    ".........",
    ".........",
    "B.B......",
    "W........",
    ".........",
    ".........",
    ".........",
  ]);
  // a5 black over a4 white; c5 black alone. Black at b5 joins a5 and c5
  // into one black section with a4's white section: two sections.
  assert.equal(legal(s, at("b5"), B), true);
  // White at b5 would make three: a5, c5 black and b5 white (a4 apart).
  assert.equal(legal(s, at("b5"), W), false);
  place(s, at("b5"), B);
  assert.deepEqual(scores(s), [0, 6, 0]);
});

test("equal sections score nothing, and the larger section scores T(n)", () => {
  const { s, at } = position([
    ".........",
    ".........",
    ".........",
    ".........",
    "BW.......",
    ".........",
    ".........",
    ".........",
    "WWB......",
  ]);
  assert.deepEqual(scores(s), [0, 0, 3]);
  place(s, at("c5"), W);
  assert.deepEqual(scores(s), [0, 0, 6]);
});

test("the opening: Black places a pair, White keeps or swaps", () => {
  const s = newGame(game, { size: 9 });
  const pair = game.legalMoves(s);
  assert.ok(pair.every((m) => m.length === 2 && s.board.neighbours[m[0]].includes(m[1])));
  const [a, b] = pair[0];
  game.applyMove(s, [a, b]);
  assert.equal(s.cells[a], B);
  assert.equal(s.cells[b], W);
  assert.equal(game.toMove(s), W);
  assert.deepEqual(game.legalMoves(s), ["keep", SWAP]);

  const kept = game.clone(s);
  game.applyMove(kept, "keep");
  assert.equal(game.toMove(kept), B);

  game.applyMove(s, SWAP);
  assert.equal(s.cells[a], W);
  assert.equal(s.cells[b], B);
  assert.equal(game.toMove(s), W);
  assert.ok(game.legalMoves(s).every(Array.isArray));
  // The swap recolored the sections too: White may extend from a, not b.
  const nextTo = (id, other) => s.board.neighbours[id].find((n) => n !== other);
  assert.equal(legal(s, nextTo(a, b), W), true);
  assert.equal(legal(s, nextTo(b, a), W), false);
});

test("you pass only when you have no legal point, and the game ends when neither has one", () => {
  const rng = seededRng(7);
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, { size: 9 });
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      if (moves.includes("pass")) assert.deepEqual(moves, ["pass"]);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    for (let p = 0; p < s.cells.length; p++) {
      if (!s.cells[p]) assert.ok(!legal(s, p, B) && !legal(s, p, W));
    }
    const t = scores(s);
    assert.equal(game.outcome(s).winner, t[B] > t[W] ? B : t[W] > t[B] ? W : 0);
  }
});

test("playouts end in finished positions", () => {
  const rng = seededRng(3);
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, { size: 11 });
    game.playout(s, rng);
    assert.ok(game.outcome(s));
    for (let p = 0; p < s.cells.length; p++) {
      if (!s.cells[p]) assert.ok(!legal(s, p, B) && !legal(s, p, W));
    }
  }
});
