import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/meridians/game.js";
import { newGame, moveKey } from "../common/engine.js";

const { WHITE, BLACK, PASS, KEEP, deadStones } = internals;
const keys = (moves) => new Set(moves.map(moveKey));

// A size-7 position past the opening with only the given stones ([q, r]
// axial coords), `turn` to move.
function position(white, black, turn = WHITE) {
  const s = newGame(game, { swap: "off" });
  for (const [q, r] of white) s.cells[at(s, q, r)] = WHITE;
  for (const [q, r] of black) s.cells[at(s, q, r)] = BLACK;
  s.turns = [0, 5, 5];
  s.turn = turn;
  return s;
}
function at(s, q, r) {
  const id = s.board.at(q, r);
  assert.ok(id >= 0, `no point at ${q},${r}`);
  return id;
}
const play = (s, move) => game.applyMove(s, move);

test("the board: two short sides, 114 points at size 7", () => {
  for (const [size, n] of [[6, 80], [7, 114], [8, 154]]) {
    assert.equal(newGame(game, { size, swap: "off" }).board.size, n);
  }
  const s = newGame(game, { swap: "off" });
  // Rows of 6 to 12 points and back.
  assert.equal(s.board.at(5, 0), -1);
  assert.ok(s.board.at(6, 0) >= 0 && s.board.at(11, 0) >= 0);
  assert.ok(s.board.at(0, 6) >= 0 && s.board.at(11, 6) >= 0);
  assert.equal(s.board.at(6, 12), -1);
  const names = new Set(s.board.cells.map((c) => c.tags.name));
  assert.equal(names.size, 114);
  assert.ok(names.has("a1") && names.has("g12") && names.has("m6") && !names.has("a7"));
});

test("opening: anywhere, then a path to your first stone", () => {
  const s = newGame(game, { swap: "off" });
  assert.equal(game.legalMoves(s).length, 114);
  play(s, [at(s, 5, 6)]);                     // White
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.legalMoves(s).length, 113);
  play(s, [at(s, 7, 6)]);                     // Black, two points east
  const moves = keys(game.legalMoves(s));
  assert.ok(moves.has(moveKey([at(s, 5, 4)])), "in line, one empty point between");
  assert.ok(moves.has(moveKey([at(s, 3, 6)])), "the other way along the row");
  assert.ok(!moves.has(moveKey([at(s, 5, 5)])), "adjacent: no path");
  assert.ok(!moves.has(moveKey([at(s, 8, 6)])), "past Black's stone");
  assert.ok(!moves.has(moveKey([at(s, 6, 4)])), "not in line");
});

test("place: in line of sight of a friendly stone, through friendly stones but not enemy ones", () => {
  const s = position([[2, 6], [3, 6]], [[6, 6]]);
  const moves = keys(game.legalMoves(s));
  assert.ok(moves.has(moveKey([at(s, 5, 6)])), "up to the black stone");
  assert.ok(moves.has(moveKey([at(s, 4, 6)])), "next to a white stone");
  assert.ok(moves.has(moveKey([at(s, 0, 6)])), "beyond a white stone");
  assert.ok(!moves.has(moveKey([at(s, 7, 6)])), "behind the black stone");
});

test("paths: a lone group is dead, two groups in line live, an enemy stone between kills", () => {
  assert.equal(deadStones(position([[2, 6], [3, 6]], []), WHITE).length, 2, "one group alone");
  assert.equal(deadStones(position([[2, 6], [5, 6]], []), WHITE).length, 0);
  assert.equal(deadStones(position([[2, 6], [3, 6], [5, 6]], []), WHITE).length, 0, "group of two sees a stone");
  assert.equal(deadStones(position([[2, 6], [5, 6]], [[4, 6]]), WHITE).length, 2, "blocked");
  assert.equal(deadStones(position([[2, 6], [5, 6], [2, 8]], [[4, 6]]), WHITE).length, 1, "the stone at 5,6 alone is cut off");
});

test("removal: dead groups go after their owner's move, which may save them", () => {
  // Black cuts White's two stones apart; they stay until White has moved.
  const s = position([[2, 6], [6, 6]], [[4, 3], [4, 9]], BLACK);
  play(s, [at(s, 4, 6)]);
  assert.equal(s.cells[at(s, 2, 6)], WHITE);
  assert.equal(deadStones(s, WHITE).length, 2);
  assert.ok(game.markers(s, null, null).some((m) => m.kind === "dot" && m.color));
  const saved = game.clone(s);
  // A third stone in line with both saves them.
  play(saved, [at(saved, 6, 2)]);
  assert.equal(saved.cells[at(saved, 2, 6)], WHITE);
  assert.equal(saved.cells[at(saved, 6, 6)], WHITE);
  // A stone that sees only one of them saves that one, and itself.
  play(s, [at(s, 6, 4)]);
  assert.equal(s.cells[at(s, 2, 6)], 0, "removed");
  assert.equal(s.cells[at(s, 6, 6)], WHITE);
  assert.deepEqual(s.last.removed, [at(s, 2, 6)]);
});

test("winning: joining your only two stones into one group loses", () => {
  const s = position([[5, 6], [7, 6]], [[3, 3], [3, 9]]);
  play(s, [at(s, 6, 6)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.deepEqual(game.legalMoves(s), []);
});

test("pass: only with nowhere in sight, and it loses", () => {
  // White's stone in the corner, walled in by Black.
  const s = position([[6, 0]], [[7, 0], [5, 1], [6, 1], [0, 6], [11, 6]]);
  assert.deepEqual(game.legalMoves(s), [PASS]);
  play(s, PASS);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("swap rule: White places both colors, then Black keeps or swaps", () => {
  const s = newGame(game, { swap: "on" });
  const a = at(s, 5, 6), b = at(s, 8, 3);
  play(s, [a]);
  assert.equal(game.toMove(s), WHITE);
  assert.match(game.turnHint(s), /black stone/);
  play(s, [b]);
  assert.equal(s.cells[a], WHITE);
  assert.equal(s.cells[b], BLACK);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(keys(game.legalMoves(s)), keys([KEEP, "swap"]));

  const kept = game.clone(s);
  play(kept, KEEP);
  assert.equal(game.toMove(kept), WHITE);
  assert.ok(!keys(game.legalMoves(kept)).has(moveKey([at(kept, 5, 5)])), "second turn: a path to the first stone");

  play(s, "swap");
  assert.equal(s.cells[a], BLACK);
  assert.equal(s.cells[b], WHITE);
  assert.equal(game.toMove(s), BLACK);
  const moves = keys(game.legalMoves(s));
  assert.ok(moves.has(moveKey([at(s, 5, 8)])) && !moves.has(moveKey([at(s, 5, 7)])));
  assert.ok(!moves.has("swap"));
});

test("log text: the point, and stones lost", () => {
  const s = position([[2, 6], [6, 6]], [[8, 3], [8, 8], [4, 6]]);
  const before = game.clone(s);
  const info = play(s, [at(s, 6, 4)]);
  assert.equal(game.moveText(before, [at(before, 6, 4)], info), `${before.board.cells[at(before, 6, 4)].tags.name} (loses 1)`);
});
