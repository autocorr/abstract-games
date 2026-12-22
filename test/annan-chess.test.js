import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/annan-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, ownerOf, typeOf, findRoyals, dropSlot, handCount, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => (m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m);
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };
const movesFrom = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at))
  .map((m) => name(s.board, m[1])).sort();
const pieceAt = (s, at) => {
  const x = s.cells[sq(s.board, at)];
  return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : null;
};
const text = (s, m) => game.moveText(s, toMove(s, m));
const type = (s, key) => s.board.chess.byKey[key];

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move, hands
// ({ [WHITE]: { N: 1 } }).
function position(pieces, { turn = WHITE, castling = 0, hands = {} } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(type(s, code.slice(1)), code[0] === "w" ? WHITE : BLACK);
  }
  for (const [player, hand] of Object.entries(hands)) {
    for (const [key, n] of Object.entries(hand)) s.hand[(player - 1) * s.board.chess.types.length + type(s, key)] = n;
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = castling;
  s.clock = 0;
  return game.refresh(s);
}

test("the a-, d- and h-Pawns start on the third rank, without a double step", () => {
  const s = newGame(game, {});
  for (const at of ["a3", "d3", "h3"]) assert.equal(pieceAt(s, at), "wP");
  for (const at of ["a6", "d6", "h6"]) assert.equal(pieceAt(s, at), "bP");
  for (const at of ["a2", "d2", "h2", "a7", "d7", "h7"]) assert.equal(pieceAt(s, at), null);
  assert.deepEqual(movesFrom(s, "a3"), ["a4"]);
  assert.deepEqual(movesFrom(s, "d3"), ["d4"]);
});

test("the alternate opening: every Pawn on the third rank, nothing empowered", () => {
  const s = newGame(game, { opening: "all" });
  for (const file of "abcdefgh") {
    assert.equal(pieceAt(s, file + "3"), "wP");
    assert.equal(pieceAt(s, file + "6"), "bP");
    assert.equal(pieceAt(s, file + "2"), null);
    assert.equal(pieceAt(s, file + "7"), null);
    assert.deepEqual(movesFrom(s, file + "3"), [file + "4"]);
  }
  assert.deepEqual(movesFrom(s, "b1"), ["d2"]);
  assert.deepEqual(movesFrom(s, "e1"), ["d2", "e2", "f2"]);
});

test("the standard opening: every Pawn on the second rank, moving as the piece behind it", () => {
  const s = newGame(game, { opening: "standard" });
  for (const file of "abcdefgh") {
    assert.equal(pieceAt(s, file + "2"), "wP");
    assert.equal(pieceAt(s, file + "7"), "bP");
  }
  assert.deepEqual(movesFrom(s, "a2"), ["a3", "a4", "a5", "a6", "a7"]);
  assert.deepEqual(movesFrom(s, "d2"), ["a5", "b4", "c3", "d3", "d4", "d5", "d6", "d7", "e3", "f4", "g5", "h6"]);
  assert.deepEqual(movesFrom(s, "e2"), ["d3", "e3", "f3"]);
});

test("at the start the Pawns in front of the King, Bishops and Knights move as those pieces", () => {
  const s = newGame(game, {});
  assert.deepEqual(movesFrom(s, "e2"), ["d2", "e3", "f3"]);
  assert.deepEqual(movesFrom(s, "b2"), ["a4", "c4"]);
  assert.deepEqual(movesFrom(s, "c2"), ["a4", "b3"]);
  assert.deepEqual(movesFrom(s, "f2"), ["a7", "b6", "c5", "d4", "e3", "g3", "h4"]);
  assert.equal(text(s, "e2-d2"), "e2-d2");
  assert.equal(text(s, "b2-c4"), "b2-c4");
});

test("an empowered piece moves only as the piece behind it", () => {
  // The Rook on d4 has a Knight behind it on d3.
  const s = position({ a1: "wK", h8: "bK", d4: "wR", d3: "wN" });
  assert.deepEqual(movesFrom(s, "d4"), ["b3", "b5", "c2", "c6", "e2", "e6", "f3", "f5"]);
  assert.equal(text(s, "d4-e6"), "Re6");
  // Black's piece is behind it from Black's side: d5 is behind d4.
  const t = position({ a1: "wK", h8: "bK", d4: "bR", d5: "bN" }, { turn: BLACK });
  assert.ok(movesFrom(t, "d4").includes("e2"));
  // An enemy piece behind does not empower.
  const u = position({ a1: "wK", h8: "bK", d4: "wR", d3: "bN" });
  assert.ok(movesFrom(u, "d4").includes("d8"));
});

test("the King moves as the piece behind it, and the piece in front of the King as a King", () => {
  const s = position({ e2: "wK", e1: "wN", h8: "bK", c5: "wB", c4: "wP" });
  assert.deepEqual(movesFrom(s, "e2"), ["c1", "c3", "d4", "f4", "g1", "g3"]);
  // The Bishop on c5 moves as the Pawn on c4 behind it: one step forward.
  assert.deepEqual(movesFrom(s, "c5"), ["c6"]);
  const t = position({ e2: "wK", e3: "wR", h8: "bK" });
  assert.deepEqual(movesFrom(t, "e3"), ["d2", "d3", "d4", "e4", "f2", "f3", "f4"]);
});

test("an empowered attack gives check, and capturing the piece behind can answer it", () => {
  // Black's Pawn on e5 moves as the Rook behind it on e6, checking e1.
  const s = position({ e1: "wK", a8: "bK", e5: "bP", e6: "bR", c4: "wB" });
  assert.equal(game.turnHint(s), "White to move. Check!");
  // The Bishop may block on e2, or take the Rook, which turns the Pawn back
  // into a Pawn and so ends the check.
  assert.deepEqual(movesFrom(s, "c4"), ["e2", "e6"]);
  play(s, "c4-e6");
  assert.equal(game.turnHint(s), "Black to move.");
});

test("moving or dropping a piece behind another can give check", () => {
  // The Knight on d3 leaves the Bishop on d4 free to move as a Bishop.
  const s = position({ a1: "wK", g7: "bK", d4: "wB", d3: "wN" });
  assert.equal(text(s, "d3-b2"), "Nb2+");
  assert.equal(text(s, "d3-e5"), "Ne5");
  // A Rook dropped behind the Pawn on e6 makes it a Rook.
  const t = position({ a1: "wK", e8: "bK", e6: "wP" }, { hands: { [WHITE]: { R: 1 } } });
  assert.equal(game.moveText(t, [dropSlot(t, WHITE, type(t, "R")), sq(t.board, "e5")]), "R@e5+");
});

test("a Pawn moving as another piece may reach its first rank, and promotes on its last", () => {
  const s = position({ a1: "wK", h4: "bK", c2: "wP", c1: "wB", e6: "wP", e5: "wR" });
  assert.ok(movesFrom(s, "c2").includes("d1"));
  assert.ok(movesFrom(s, "c2").includes("b1"));
  assert.deepEqual(movesFrom(s, "e6"), ["a6", "b6", "c6", "d6", "e7", "e8", "f6", "g6", "h6"]);
  play(s, "e6-e8");
  assert.equal(s.phase, "promote");
  play(s, "promote:PQ");
  assert.equal(pieceAt(s, "e8"), "wPQ");
});

test("Pawns may not be dropped on the first or last rank", () => {
  const s = position({ e1: "wK", e8: "bK" }, { hands: { [WHITE]: { P: 1 } } });
  const drops = game.legalMoves(s).filter((m) => m[0] === dropSlot(s, WHITE, type(s, "P"))).map((m) => name(s.board, m[1]));
  assert.equal(drops.length, 48);   // 62 empty squares, less 14 on the first and last ranks
  assert.ok(!drops.some((n) => /[18]$/.test(n)));
});

test("captures go to hand, a promoted piece as a Pawn", () => {
  const s = position({ a1: "wK", h8: "bK", d4: "wN", e6: "bPQ", c6: "bR" });
  play(s, "d4-e6");
  assert.equal(handCount(s, WHITE, type(s, "P")), 1);
  assert.equal(handCount(s, WHITE, type(s, "Q")), 0);
});

test("only a Pawn moving as a Pawn double-steps or takes part in en passant", () => {
  // A plain double step leaves an en passant square for a Pawn moving as a Pawn.
  const s = position({ a1: "wK", h8: "bK", e2: "wP", d4: "bP" }, { turn: WHITE });
  play(s, "e2-e4");
  assert.ok(movesFrom(s, "d4").includes("e3"));
  assert.equal(text(s, "d4-e3"), "dxe3");
  // A Pawn moving as a Bishop does not capture en passant on that square.
  const t = position({ a1: "wK", h8: "bK", e2: "wP", d4: "bP", d5: "bB" });
  play(t, "e2-e4");
  assert.ok(movesFrom(t, "d4").includes("e3"));
  play(t, "d4-e3");
  assert.equal(pieceAt(t, "e4"), "wP");   // not captured
  // A Pawn moving two squares forward as a Rook leaves no en passant square.
  const u = position({ a1: "wK", h8: "bK", e2: "wP", e1: "wR", d4: "bP" });
  play(u, "e2-e4");
  assert.equal(u.ep, -1);
  assert.ok(!movesFrom(u, "d4").includes("e3"));
});

test("castling is not allowed through an empowered attack", () => {
  // Black's Knight on f5 moves as the Rook on f6 behind it, attacking f1.
  const s = position({ e1: "wK", h1: "wR", a8: "bK", f5: "bN", f6: "bR" }, { castling: 1 });
  assert.ok(!movesFrom(s, "e1").includes("g1"));
  const t = position({ e1: "wK", h1: "wR", a8: "bK", f5: "bN", f7: "bR" }, { castling: 1 });
  assert.ok(movesFrom(t, "e1").includes("g1"));
});
