import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/enso/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, movesOf } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, a, b) => [sq(s, a), sq(s, b)];
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const stones = (s, p) => s.board.cells.filter((c) => s.cells[c.id] === p).map((c) => c.tags.name).sort();

function position({ black = [], white = [], turn = BLACK }) {
  const s = newGame(game);
  s.cells.fill(0);
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  s.turn = turn;
  s.moves = movesOf(s.cells, turn);
  return s;
}

function playAll(s, ...moves) {
  for (const text of moves) {
    const [a, b] = text.split(/[-x]/);
    const m = move(s, a, b);
    assert.ok(has(s, m), `${text} is legal`);
    game.applyMove(s, m);
  }
}

test("16 stones a side in the rulebook's setup; Black moves first", () => {
  const s = newGame(game);
  assert.deepEqual(stones(s, BLACK), [
    "a4", "a5", "a6", "b4", "b5", "b6", "c5", "c6",
    "d1", "d2", "e1", "e2", "e3", "f1", "f2", "f3",
  ]);
  assert.equal(stones(s, WHITE).length, 16);
  assert.equal(game.toMove(s), BLACK);
  // b4 touches White's a3 and b3: it must capture them.
  assert.deepEqual(targets(s, "b4"), ["a3", "b3", "e4"]);
  // a6 touches only Black: nothing it can reach is next to White or alone.
  assert.deepEqual(targets(s, "a6"), []);
});

test("Fig. 2: a stone next to an enemy must capture, along any open line", () => {
  const s = position({
    black: ["a6", "b6", "c6", "a5", "e5", "d4", "b2", "f2", "e1"],
    white: ["d6", "f6", "d5", "f5", "a4", "b4", "f3", "a2", "b1", "c1"],
    turn: WHITE,
  });
  assert.deepEqual(targets(s, "c1"), ["b2", "c6", "e1"]);
  const info = game.applyMove(s, move(s, "c1", "c6"));
  assert.equal(info.captured, true);
  assert.equal(s.cells[sq(s, "c6")], WHITE);
  assert.equal(s.cells[sq(s, "c1")], 0);
});

test("Fig. 3: next to friends only, a stone ends next to an enemy or alone; a lone stone cannot move", () => {
  const s = position({
    black: ["b6", "e5", "d4", "d3", "f3", "d2", "c1"],
    white: ["c6", "f6", "b5", "f5", "a2"],
  });
  assert.deepEqual(targets(s, "d3"), ["a3", "b1", "b3", "c4", "e4", "f1"]);
  assert.deepEqual(targets(s, "f3"), []);
});

test("Fig. 4: a stone with eight empty squares around it wins", () => {
  const s = position({
    black: ["c6", "b5", "e5", "a3", "d1"],
    white: ["d6", "d5", "a4", "f3", "c1", "d3", "e4"],
    turn: WHITE,
  });
  // e4 is next to e5, so it must capture, and that leaves d3 alone.
  assert.deepEqual(targets(s, "e4"), ["e5"]);
  playAll(s, "e4xe5");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "enso");
  const starred = game.piecesOf(s).filter((x) => x.image).map((x) => name(s, x.id));
  assert.deepEqual(starred, ["d3"]);
});

test("a stone alone on the edge is not an Enso stone, and cannot move", () => {
  const s = position({ black: ["a1", "b1"], white: ["f6", "e6"] });
  // Along rank 1 b1 may stop anywhere: c1 to f1 are next to no stone.
  assert.deepEqual(targets(s, "b1").filter((n) => n[1] === "1"), ["c1", "d1", "e1", "f1"]);
  playAll(s, "b1-f1");
  assert.equal(game.outcome(s), null);
  // Black's a1 and f1 are both alone: Black has no move.
  assert.deepEqual(movesOf(s.cells, BLACK), []);
});

test("an opponent's move can make your Enso stone, and the mover wins if both have one", () => {
  // White's b4 must capture; taking a5 leaves Black's c3 alone.
  const s = position({ black: ["c3", "a5"], white: ["b4", "f1"], turn: WHITE });
  playAll(s, "b4xa5");
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  // c2 takes b3: White's b3 and Black's d3 are both alone, and White moved.
  const t = position({ black: ["b3", "d3"], white: ["c2", "f6"], turn: WHITE });
  playAll(t, "c2xb3");
  assert.deepEqual(new Set(internals.ensoStones(t.cells, BLACK)), new Set([sq(t, "d3")]));
  assert.deepEqual(game.outcome(t), { winner: WHITE });
});

test("a player who cannot move loses", () => {
  const s = position({ black: ["a1"], white: ["f6", "e6"], turn: WHITE });
  playAll(s, "e6-e1");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "stuck");
  assert.deepEqual(game.legalMoves(s), []);
});

test("the log names the squares, × for a capture", () => {
  const s = newGame(game);
  const before = game.clone(s);
  const m = move(s, "b4", "b3");
  const info = game.applyMove(s, m);
  assert.equal(game.moveText(before, m, info), "b4×b3");
});

test("the AI takes an immediate Enso", () => {
  const s = position({
    black: ["c6", "b5", "e5", "a3", "d1"],
    white: ["d6", "d5", "a4", "f3", "c1", "d3", "e4"],
    turn: WHITE,
  });
  const m = mcts(game, s, { iterations: 300, rng: seededRng(1) });
  const t = game.clone(s);
  game.applyMove(t, m);
  assert.deepEqual(game.outcome(t), { winner: WHITE });
});
