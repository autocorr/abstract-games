import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/turkish-draughts/game.js";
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

test("16 checkers each on ranks 2-3 and 6-7; men step forward or sideways", () => {
  const s = newGame(game, {});
  const count = (p) => [...s.cells].filter((v) => v === p).length;
  assert.equal(count(WHITE), 16);
  assert.equal(count(BLACK), 16);
  assert.deepEqual(keys(s, game.legalMoves(s)), ["a3-a4", "b3-b4", "c3-c4", "d3-d4", "e3-e4", "f3-f4", "g3-g4", "h3-h4"]);
  const t = position({ white: ["d4"], black: ["h8"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["d4-c4", "d4-d5", "d4-e4"]);
});

test("capturing is compulsory and the longest route must be taken", () => {
  // d4 can take d5 alone, or e4 then f5... route e4: d4xf4, then f5: f4xf6.
  const s = position({ white: ["d4", "a2"], black: ["d5", "e4", "f5", "h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-f4-f6"]);
  assert.equal(describeMove(game, s, path(s, "d4-f4-f6")), "d4×f4×f6");
  game.applyMove(s, path(s, "d4-f4-f6"));
  assert.equal(s.cells[sq(s, "e4")], 0);
  assert.equal(s.cells[sq(s, "f5")], 0);
  assert.equal(s.cells[sq(s, "d5")], BLACK);
  assert.equal(s.cells[sq(s, "f6")], WHITE);
});

test("men do not capture backward", () => {
  const s = position({ white: ["d4"], black: ["d3", "h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["d4-c4", "d4-d5", "d4-e4"]);
});

test("a king flies and captures at a distance, landing anywhere beyond", () => {
  const s = position({ white: ["A1"], black: ["a5", "h8"] });
  assert.deepEqual(keys(s, game.legalMoves(s)), ["a1-a6", "a1-a7", "a1-a8"]);
  const t = position({ white: ["D4"], black: ["h8"] });
  assert.equal(game.legalMoves(t).length, 14);
});

test("a king may not turn straight back between jumps", () => {
  // After a1xa5 landing a6/a7, turning back down to take a3 would be a U-turn.
  const s = position({ white: ["A4"], black: ["a6", "a2", "h8"] });
  const moves = keys(s, game.legalMoves(s));
  assert.ok(moves.every((m) => m.split("-").length === 2), moves.join(" "));
});

test("captured pieces are removed at once, so a king may cross their squares", () => {
  const s = position({ white: ["A1"], black: ["a3", "c4", "d2", "h8"] });
  const moves = game.legalMoves(s);
  assert.ok(moves.every((m) => m.length === 4));
  assert.ok(keys(s, moves).includes("a1-a4-d4-d1"));
  // A loop back across the king's own starting square, c3.
  const t = position({ white: ["C3"], black: ["c5", "e6", "f4", "b3"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["c3-c6-f6-f3-a3"]);
  assert.equal(describeMove(game, t, path(t, "c3-c6-f6-f3-a3")), "c3×c6×f6×f3×a3");
  game.applyMove(t, path(t, "c3-c6-f6-f3-a3"));
  assert.deepEqual(t.captured.map((id) => name(t, id)).sort(), ["b3", "c5", "e6", "f4"]);
});

test("a man promotes only when it ends its turn on the far rank", () => {
  const s = position({ white: ["c7"], black: ["a1"] });
  game.applyMove(s, path(s, "c7-c8"));
  assert.equal(s.cells[sq(s, "c8")], WHITE | KING);
  // Jumping onto rank 8 and on sideways: still a man at the end.
  const t = position({ white: ["b6"], black: ["b7", "c8", "a1", "a2"] });
  assert.deepEqual(keys(t, game.legalMoves(t)), ["b6-b8-d8"]);
  assert.equal(describeMove(game, t, path(t, "b6-b8-d8")), "b6×b8×d8=K");
});

test("wins: all captured, blocked, a single king against a single checker; quiet draw", () => {
  const s = position({ white: ["d4"], black: ["d5"] });
  game.applyMove(s, path(s, "d4-d6"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  // Black's a1 cannot step to b1 or jump it (c1 is taken).
  const blocked = position({ white: ["b1", "c1", "h3"], black: ["a1"] });
  game.applyMove(blocked, path(blocked, "h3-h4"));
  assert.deepEqual(game.outcome(blocked), { winner: WHITE });
  const two = position({ white: ["H1"], black: ["c6", "d6"], turn: BLACK });
  game.applyMove(two, path(two, "c6-c5"));
  assert.equal(game.outcome(two), null);
  const lone = position({ white: ["H1"], black: ["c6"] });
  game.applyMove(lone, path(lone, "h1-h3"));
  assert.deepEqual(game.outcome(lone), { winner: WHITE });
  const draw = position({ white: ["A1"], black: ["H8"] });
  draw.quiet = QUIET_LIMIT - 1;
  game.applyMove(draw, path(draw, "a1-b1"));
  assert.deepEqual(game.outcome(draw), { winner: 0 });
});
