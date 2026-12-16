import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/super-chinese-checkers/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, HOME, movesOf, positionKey, STALL_PLIES } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();

function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  s.turn = turn;
  s.moves = movesOf(s.cells, turn);
  s.seen = [positionKey(s)];
  return s;
}

const play = (s, a, b) => {
  const m = [sq(s, a), sq(s, b)];
  assert.ok(s.moves.some((x) => moveKey(x) === moveKey(m)), `${a}-${b} is legal`);
  return game.applyMove(s, m);
};

test("15 stones each in opposite houses; White moves first", () => {
  const s = newGame(game, {});
  assert.equal(s.turn, WHITE);
  assert.equal(HOME[WHITE].length, 15);
  assert.equal(s.cells.filter((v) => v === WHITE).length, 15);
  assert.equal(s.cells.filter((v) => v === BLACK).length, 15);
  for (const id of HOME[BLACK]) assert.equal(s.cells[id], BLACK);
});

test("steps go to empty neighbors", () => {
  const s = position({ white: ["e5"], black: ["a1"] });
  assert.deepEqual(targets(s, "e5"), ["d5", "d6", "e4", "e6", "f4", "f5"]);
});

test("a long jump needs equal empty spaces before and after the pivot", () => {
  // e5 east: f5, g5 empty, pivot h5? Ray e5 -> f5 g5 h5 i5: pivot at g5
  // (one empty before), lands on i5 (one empty after).
  let s = position({ white: ["e5"], black: ["g5", "a1"] });
  assert.ok(targets(s, "e5").includes("i5"));
  // Blocked when a space after the pivot is occupied.
  s = position({ white: ["e5"], black: ["g5", "h5", "a1"] });
  assert.ok(!targets(s, "e5").includes("i5"));
  // Off the board: no landing.
  s = position({ white: ["e5"], black: ["h5", "a1"] });
  assert.deepEqual(targets(s, "e5").filter((t) => t[1] === "5"), ["d5", "f5"]);
});

test("jumps chain, the moving stone's start counts as empty, and the log shows the path", () => {
  // e5 over f5 to g5, then over g6 to g7.
  const s = position({ white: ["e5"], black: ["f5", "g6", "a1"] });
  assert.ok(targets(s, "e5").includes("g7"));
  const before = game.clone(s);
  const m = [sq(s, "e5"), sq(s, "g7")];
  const info = game.applyMove(s, m);
  assert.equal(describeMove(game, before, m, info), "e5–g5–g7");
  // Jumping back over its own start: c5 over d5 to e5 with e5 vacated.
  const t = position({ white: ["a5"], black: ["b5", "d5", "a1"] });
  // a5 over b5 to c5, then over d5 to e5.
  assert.ok(targets(t, "a5").includes("e5"));
});

test("filling the opponent's house wins", () => {
  const black = HOME[BLACK].slice(1);
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const id of black) s.cells[id] = WHITE;
  const last = HOME[BLACK][0];
  const n = s.board.cells.find((c) => s.board.neighbours[c.id].includes(last) && !HOME[BLACK].includes(c.id)).id;
  s.cells[n] = WHITE;
  s.cells[sq(s, "a1")] = BLACK;
  s.moves = movesOf(s.cells, WHITE);
  game.applyMove(s, [n, last]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("a full house with any of your stones in it wins (spoiling)", () => {
  const s = newGame(game, {});
  s.cells.fill(0);
  const [a, b, ...rest] = HOME[BLACK];
  for (const id of rest) s.cells[id] = BLACK;
  s.cells[a] = WHITE;
  const n = s.board.neighbours[b].find((id) => !HOME[BLACK].includes(id));
  s.cells[n] = WHITE;
  s.moves = movesOf(s.cells, WHITE);
  game.applyMove(s, [n, b]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("a player with no move wins", () => {
  // Black's lone stone in the corner i9: its neighbors h9 and i8 and the
  // landings beyond them, g9 and i7, end up all White.
  const s = position({ white: ["h9", "i8", "g9", "i6"], black: ["i9"] });
  play(s, "i6", "i7");
  assert.equal(s.reason, "stalemate");
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("draw after 20 turns each without progress", () => {
  // Each stone snakes along its own rows, never repeating a position.
  const snake = (rows) => rows.flatMap((r, i) => [..."abcdefghi"].map((c) => `${c}${r}`)[i % 2 ? "reverse" : "slice"]());
  const w = snake([1, 2, 3]), b = snake([7, 8, 9]);
  const s = position({ white: [w[0]], black: [b[0]] });
  s.best = [0, 0, 0];   // no move can be progress
  let plies = 0;
  for (let i = 1; !game.outcome(s); i++) {
    play(s, w[i - 1], w[i]);
    plies++;
    if (game.outcome(s)) break;
    play(s, b[i - 1], b[i]);
    plies++;
  }
  assert.equal(s.reason, "stalled");
  assert.equal(plies, STALL_PLIES);
});

test("threefold repetition is a draw", () => {
  const s = position({ white: ["e5"], black: ["a1"] });
  s.best = [0, 0, 0];
  for (let i = 0; i < 2; i++) {
    play(s, "e5", "e4"); play(s, "a1", "b1"); play(s, "e4", "e5"); play(s, "b1", "a1");
  }
  assert.equal(s.reason, "repeated");
  assert.deepEqual(game.outcome(s), { winner: 0 });
});
