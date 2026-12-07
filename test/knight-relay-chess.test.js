import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/knight-relay-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, ownerOf, typeOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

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

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move.
function position(pieces, { turn = WHITE, castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = castling;
  s.clock = 0;
  return game.refresh(s);
}

// The example from the rules (after Pritchard).
const EXAMPLE = {
  d8: "bK", b7: "wN", e6: "wP", a5: "bP", d4: "wN", a3: "wQ", c3: "bN", c2: "bN", e1: "wK",
};

test("from the start, the Knights relay power to the d- and e-Pawns", () => {
  const s = newGame(game, {});
  assert.deepEqual(movesFrom(s, "d2"), ["b3", "c4", "d3", "d4", "e4", "f3"]);
  assert.deepEqual(movesFrom(s, "e2"), ["c3", "d4", "e3", "e4", "f4", "g3"]);
  assert.equal(game.legalMoves(s).length, 20 + 8);
});

test("a Pawn defended by a Knight also moves as a Knight, but not to its last rank", () => {
  const s = position(EXAMPLE);
  assert.deepEqual(movesFrom(s, "e6"), ["c5", "c7", "e7", "f4", "g5", "g7"]);
  assert.equal(game.turnHint(s), "White to move.");   // the Pawn gives no check to d8
});

test("Knights cannot capture or be captured, and give no check", () => {
  const s = position(EXAMPLE);
  assert.ok(!movesFrom(s, "b7").includes("a5"));
  assert.ok(!movesFrom(s, "b7").includes("d8"));
  assert.ok(!movesFrom(s, "a3").includes("c3"));
  // Squares the black Knights "attack" are open to the King.
  assert.ok(movesFrom(s, "e1").includes("d1"));
  assert.ok(movesFrom(s, "e1").includes("e2"));
});

test("Qd6 mates: relayed power covers c8 and e8", () => {
  const s = position(EXAMPLE);
  assert.equal(text(s, "a3-d6"), "Qd6#");
  play(s, "a3-d6");
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "checkmate");
});

test("a relayed piece captures as a Knight while defended, and loses the power when not", () => {
  const s = position({ e1: "wK", h8: "bK", d4: "wR", b3: "wN", e6: "bB", f5: "bP" });
  // b3 defends d4: the Rook may also leap to e6 (capturing) and the rest.
  assert.ok(movesFrom(s, "d4").includes("e6"));
  assert.equal(text(s, "d4-e6"), "Rxe6");
  const t = position({ e1: "wK", h8: "bK", d4: "wR", b2: "wN", e6: "bB" });
  assert.ok(!movesFrom(t, "d4").includes("e6"));
});

test("the King never gains Knight power", () => {
  const s = position({ e1: "wK", h8: "bK", g2: "wN" });
  assert.ok(!movesFrom(s, "e1").includes("f3"));
  assert.ok(!movesFrom(s, "e1").includes("d3"));
});

test("a relayed attack gives check and must be answered", () => {
  // The black Bishop on f6, defended by the Knight on h7, checks e4 as a Knight.
  const s = position({ e4: "wK", a8: "bK", f6: "bB", h7: "bN", a1: "wR" });
  assert.equal(game.turnHint(s), "White to move. Check!");
  for (const m of game.legalMoves(s)) assert.equal(m[0], sq(s.board, "e4"));
  // The King may not step onto a square the Bishop attacks as a Knight either.
  assert.ok(!movesFrom(s, "e4").includes("d5"));
  assert.ok(movesFrom(s, "e4").includes("e3"));
});

test("castling may not pass through a relayed attack", () => {
  // The black Rook on e3, defended by the Knight on d5, attacks f1 as a Knight.
  const s = position({ e1: "wK", h1: "wR", a8: "bK", e3: "bR", d5: "bN", e2: "wP" }, { castling: 1 });
  // e3's Rook is stopped by e2 on the file, but leaps to f1.
  assert.ok(!movesFrom(s, "e1").includes("g1"));
  const t = position({ e1: "wK", h1: "wR", a8: "bK", e3: "bR", d6: "bN", e2: "wP" }, { castling: 1 });
  assert.ok(movesFrom(t, "e1").includes("g1"));
});

test("a Pawn relayed back to its second rank may double-step again; no en passant", () => {
  const s = position({ e1: "wK", h8: "bK", e3: "wP", f4: "wN", a7: "bP" });
  assert.ok(!movesFrom(s, "e3").includes("d1"));   // not to the first rank
  play(s, "e3-g2");
  assert.equal(text(s, "a7-a6"), "a6");
  play(s, "a7-a6");
  assert.ok(movesFrom(s, "g2").includes("g4"));
  const t = position({ e1: "wK", h8: "bK", e2: "wP", d4: "bP" });
  play(t, "e2-e4");
  assert.equal(t.ep, -1);
  assert.ok(!movesFrom(t, "d4").includes("e3"));
});

test("a Pawn's relayed move names its file", () => {
  const s = position(EXAMPLE);
  assert.match(text(s, "e6-c7"), /^ec7/);
  assert.equal(text(s, "e6-g5"), "eg5");
});

test("a Pawn promoted to a Knight relays power", () => {
  const s = position({ a1: "wK", h5: "bK", b7: "wP", d7: "wR", f8: "bB" });
  assert.ok(!movesFrom(s, "d7").includes("f8"));
  play(s, "b7-b8", "promote:N");
  assert.equal(pieceAt(s, "b8"), "wN");
  play(s, "h5-h4");
  assert.ok(movesFrom(s, "d7").includes("f8"));
});

test("Knights' squares are shaded and relayed pieces framed; relayed moves are strong targets", () => {
  const s = position(EXAMPLE);
  const marks = game.positionMarkers(s).map((m) => `${m.kind}:${name(s.board, m.id)}`).sort();
  assert.deepEqual(marks, ["corners:e6", "shade:b7", "shade:c2", "shade:c3", "shade:d4"]);
  assert.ok(game.strongTarget(s, toMove(s, "e6-c7")));
  assert.ok(!game.strongTarget(s, toMove(s, "e6-e7")));
  assert.ok(!game.strongTarget(s, toMove(s, "d4-f5")));   // a Knight's own move
});
