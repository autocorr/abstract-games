import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/dameo/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, KING, QUIET_LIMIT } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const keys = (s, moves) => moves.map((m) => m.map((id) => name(s, id)).join("-")).sort();
const path = (s, text) => text.split("-").map((n) => sq(s, n));

// A position with pieces on the named squares; upper-case names are kings.
function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [list, p] of [[white, WHITE], [black, BLACK]]) {
    for (const n of list) s.cells[sq(s, n.toLowerCase())] = n === n.toLowerCase() ? p : p | KING;
  }
  s.turn = turn;
  s.moves = null;
  return s;
}

test("18 men each in a trapezoid; 26 opening moves", () => {
  const s = newGame(game, {});
  const names = (p) => [...s.cells].flatMap((v, id) => (v === p ? [name(s, id)] : [])).sort();
  assert.deepEqual(names(WHITE), [
    "a1", "b1", "b2", "c1", "c2", "c3", "d1", "d2", "d3",
    "e1", "e2", "e3", "f1", "f2", "f3", "g1", "g2", "h1",
  ]);
  assert.equal(names(BLACK).length, 18);
  assert.ok(names(BLACK).includes("c6") && names(BLACK).includes("a8"));
  // 26 unique openings and their mirror images; d3-e4 and e3-d4 are each
  // other's mirror images, so 52 in all.
  assert.equal(game.legalMoves(s).length, 52);
});

test("men move straight or diagonally forward, singly or as a line", () => {
  const s = position({ white: ["d4"], black: ["h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-c5", "d4-d5", "d4-e5"]);
  // A line b2-c3 moves up the diagonal: from b2 to d4; d2-d3 up the file.
  const t = position({ white: ["b2", "c3", "d2", "d3"], black: ["h8"] });
  const moves = keys(t, game.legalMoves(t));
  assert.ok(moves.includes("b2-d4"));
  assert.ok(moves.includes("d2-d4"));
  game.applyMove(t, path(t, "d2-d4"));
  assert.equal(t.cells[sq(t, "d2")], 0);
  assert.equal(t.cells[sq(t, "d3")], WHITE);
  assert.equal(t.cells[sq(t, "d4")], WHITE);
  assert.deepEqual(t.last.map((id) => name(t, id)), ["d2", "d3", "d4"]);
  // A king breaks a line.
  const k = position({ white: ["d2", "D3"], black: ["h8"] });
  assert.ok(!keys(k, game.legalMoves(k)).includes("d2-d4"));
});

test("a line reaching the far rank crowns only its front man", () => {
  const s = position({ white: ["c6", "c7"], black: ["a1"] });
  assert.equal(describeMove(game, s, path(s, "c6-c8")), "c6–c8=K");
  game.applyMove(s, path(s, "c6-c8"));
  assert.equal(s.cells[sq(s, "c8")], WHITE | KING);
  assert.equal(s.cells[sq(s, "c7")], WHITE);
});

test("men capture straight in all four directions, never diagonally", () => {
  const s = position({ white: ["d4"], black: ["d3", "h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-d2"]);
  const t = position({ white: ["d4"], black: ["e5", "h8"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["d4-c5", "d4-d5"]);
});

test("majority capture; captured pieces stay until the turn ends", () => {
  const s = position({ white: ["d4", "a2"], black: ["d5", "e4", "f5", "h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-f4-f6"]);
  assert.equal(describeMove(game, s, path(s, "d4-f4-f6")), "d4×f4×f6");
  game.applyMove(s, path(s, "d4-f4-f6"));
  assert.equal(s.cells[sq(s, "e4")], 0);
  assert.equal(s.cells[sq(s, "f5")], 0);
  assert.equal(s.cells[sq(s, "d5")], BLACK);
  // A man may land back on its starting square, round a loop either way.
  const loop = position({ white: ["d4"], black: ["d5", "e6", "f5", "e4", "h8"] });
  assert.deepEqual(keys(loop, game.legalMoves(loop)).sort(), ["d4-d6-f6-f4-d4", "d4-f4-f6-d6-d4"]);
  // A king cannot pass over a piece it has already jumped.
  const k = position({ white: ["A1"], black: ["a3", "c5", "h8"] });
  // a1xa3 to a4/a5..., then along rank 5 x c5; turning back down the a-file
  // is blocked by a3, still on the board.
  const km = keys(k, game.legalMoves(k));
  assert.ok(km.every((m) => m.startsWith("a1-a5-")), km.join(" "));
});

test("a king moves like a Queen but captures only straight, at a distance", () => {
  const s = position({ white: ["D4"], black: ["a8"] });
  assert.equal(game.legalMoves(s).length, 27);
  const t = position({ white: ["A1"], black: ["a5", "c3", "h7"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["a1-a6", "a1-a7", "a1-a8"]);
});

test("a man promotes only when it ends its turn on the far rank", () => {
  const t = position({ white: ["b6"], black: ["b7", "c8", "a1", "a2"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["b6-b8-d8"]);
  assert.equal(describeMove(game, t, path(t, "b6-b8-d8")), "b6×b8×d8=K");
  const u = position({ white: ["b6"], black: ["b7", "c8", "d7", "a1"] });
  assert.deepEqual(keys(u, game.legalMoves(u)), ["b6-b8-d8-d6"]);
  game.applyMove(u, path(u, "b6-b8-d8-d6"));
  assert.equal(u.cells[sq(u, "d6")], WHITE);
});

test("wins: all captured, blocked; draws: king against king, quiet kings", () => {
  const s = position({ white: ["d4"], black: ["d5"] });
  game.applyMove(s, path(s, "d4-d6"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  // Black's a2 can neither step onto a1 or b1 nor jump them.
  const blocked = position({ white: ["a1", "b1", "h3"], black: ["a2"] });
  game.applyMove(blocked, path(blocked, "h3-h4"));
  assert.deepEqual(game.outcome(blocked), { winner: WHITE });
  const kings = position({ white: ["D4"], black: ["d5", "H8"] });
  game.applyMove(kings, path(kings, "d4-d6"));
  assert.deepEqual(game.outcome(kings), { winner: 0 });
  const quiet = position({ white: ["A1", "B1"], black: ["H8", "g8"], turn: WHITE });
  quiet.quiet = QUIET_LIMIT - 1;
  game.applyMove(quiet, path(quiet, "a1-a2"));
  assert.deepEqual(game.outcome(quiet), { winner: 0 });
});
