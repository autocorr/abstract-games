import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/melting-king-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, m.split("-").map((n) => sq(s.board, n))); };
const movesFrom = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at))
  .map((m) => name(s.board, m[1])).sort();
const badges = (s) => Object.fromEntries(game.piecesOf(s).filter((p) => p.badge).map((p) => [name(s.board, p.id), p.badge]));

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move, King
// moves left per player.
function position(pieces, { turn = WHITE, castling = 0, kingMoves = [10, 10] } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = castling;
  s.clock = 0;
  s.kingMoves = [0, ...kingMoves];
  return game.refresh(s);
}

test("each King starts with the chosen number of moves, shown as a badge", () => {
  assert.deepEqual(badges(newGame(game, {})), { e1: "10", e8: "10" });
  assert.deepEqual(badges(newGame(game, { kingMoves: 25 })), { e1: "25", e8: "25" });
});

test("a King move uses one of its moves; other moves do not", () => {
  const s = newGame(game, { kingMoves: 5 });
  play(s, "e2-e4", "e7-e5", "e1-e2");
  assert.deepEqual(badges(s), { e2: "4", e8: "5" });
  play(s, "e8-e7");
  assert.deepEqual(badges(s), { e2: "4", e7: "4" });
});

test("castling counts as a King move", () => {
  const s = position({ e1: "wK", h1: "wR", e8: "bK" }, { castling: 15, kingMoves: [3, 3] });
  play(s, "e1-g1");
  assert.deepEqual(badges(s), { g1: "2", e8: "3" });
});

test("a King with no moves left may not move or castle", () => {
  const s = position({ e1: "wK", h1: "wR", a8: "bK" }, { castling: 15, kingMoves: [0, 3] });
  assert.deepEqual(movesFrom(s, "e1"), []);
  assert.ok(movesFrom(s, "h1").length > 0);
  assert.match(game.turnHint(s, null), /no moves left/);
});

test("a check that only a King move could escape is checkmate once the King is out of moves", () => {
  const pieces = { e1: "wK", e8: "bR", a8: "bK" };
  const free = position(pieces, { kingMoves: [1, 3] });
  assert.deepEqual(movesFrom(free, "e1"), ["d1", "d2", "f1", "f2"]);
  const stuck = position(pieces, { kingMoves: [0, 3] });
  assert.deepEqual(game.outcome(stuck), { winner: BLACK });
  assert.equal(stuck.reason, "checkmate");
});

test("stalemate loses", () => {
  const s = position({ h1: "wK", a8: "bK", b2: "bR" }, { kingMoves: [0, 3] });
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "stalemate");
  assert.match(game.outcomeLines(s, game.outcome(s), null)[0], /stalemate loses/);
});

test("a King's moves left are part of the position for repetition", () => {
  const s = newGame(game, {});
  play(s, "e2-e3", "e7-e6");
  // Each King steps out and back twice: the pieces repeat, the counts don't.
  for (let i = 0; i < 2; i++) play(s, "e1-e2", "e8-e7", "e2-e1", "e7-e8");
  assert.equal(game.outcome(s), null);
  assert.deepEqual(badges(s), { e1: "6", e8: "6" });
  // Knight moves alone repeat the position.
  play(s, "g1-f3", "g8-f6", "f3-g1", "f6-g8");
  assert.equal(game.outcome(s), null);
  play(s, "g1-f3", "g8-f6", "f3-g1", "f6-g8");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repetition");
});

test("clones keep their own counts", () => {
  const s = newGame(game, {});
  const copy = game.clone(s);
  play(copy, "e2-e4", "e7-e5", "e1-e2");
  assert.deepEqual(badges(s), { e1: "10", e8: "10" });
});
