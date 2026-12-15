import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/pair-switch/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, ownerOf, typeOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => (m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m);
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };
const named = (s) => game.legalMoves(s).map((m) => (Array.isArray(m) ? m.map((id) => name(s.board, id)).join("-") : m));
const has = (s, m) => named(s).includes(m);
const pieceAt = (s, at) => {
  const x = s.cells[sq(s.board, at)];
  return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : null;
};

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
  s.ep = -1;
  s.epPawn = -1;
  return game.refresh(s);
}

test("every opening move swaps with a piece of another type", () => {
  const s = newGame(game, {});
  // 16 Pawn moves with 8 partners, 4 Knight moves with 14.
  assert.equal(game.legalMoves(s).length, 16 * 8 + 4 * 14);
  assert.ok(!has(s, "g1-f3-b1"), "not Knight with Knight");
  assert.ok(!has(s, "e2-e4-d2"), "not Pawn with Pawn");
  play(s, "g1-f3-e1");
  assert.equal(pieceAt(s, "f3"), "wK");
  assert.equal(pieceAt(s, "e1"), "wN");
  assert.equal(name(s.board, s.royal[WHITE]), "f3");
});

test("there is no castling", () => {
  const s = position({ e1: "wK", h1: "wR", a2: "wP", e8: "bK" }, { castling: 1 });
  assert.ok(!named(s).some((m) => m.startsWith("e1-g1")));
});

test("the log names the move, then the piece swapped with", () => {
  const s = newGame(game, {});
  assert.equal(game.moveText(s, toMove(s, "g1-f3-e1")), "Nf3/Ke1");
  assert.equal(game.moveText(s, toMove(s, "e2-e4-e1")), "e4/Ke1");
});

test("the King may not be swapped into check", () => {
  const s = position({ e1: "wK", a2: "wP", h2: "wR", e6: "bK", h8: "bR" });
  assert.ok(has(s, "a2-a3-e1"));
  assert.ok(has(s, "h2-h7-a2"));
  assert.ok(!has(s, "h2-h7-e1"));
  assert.ok(!has(s, "h2-h3-e1"));
});

test("a swap may take the King out of check", () => {
  const s = position({ e1: "wK", b1: "wN", h2: "wP", a8: "bK", e8: "bR" });
  assert.ok(has(s, "h2-h3-e1"));
  assert.ok(!has(s, "h2-h3-b1"));
  play(s, "h2-h3-e1");
  assert.equal(pieceAt(s, "h3"), "wK");
  assert.equal(pieceAt(s, "e1"), "wP");
});

test("a Pawn swapped onto the last rank promotes; one swapped off it does not", () => {
  const s = position({ h1: "wK", b2: "wP", a8: "wR", e6: "bK" });
  play(s, "b2-b3-a8");
  assert.equal(s.phase, "promote");
  play(s, "promote:Q");
  assert.equal(pieceAt(s, "a8"), "wQ");
  assert.equal(pieceAt(s, "b3"), "wR");

  const t = position({ e1: "wK", b7: "wP", h2: "wR", e6: "bK" });
  play(t, "b7-b8-h2");
  assert.equal(t.phase, "move");
  assert.equal(t.turn, BLACK);
  assert.equal(pieceAt(t, "b8"), "wR");
  assert.equal(pieceAt(t, "h2"), "wP");
});

test("a double step swapped away leaves no en passant", () => {
  const s = newGame(game, {});
  play(s, "e2-e4-g1");
  assert.equal(s.ep, -1);
});

test("a bare King cannot swap, so it is stalemated and loses", () => {
  const s = position({ e1: "wK", e8: "bK", a8: "bR" });
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "stalemate");
});

test("a King with only Pawns must swap with a Pawn", () => {
  const s = position({ e1: "wK", a2: "wP", e8: "bK" });
  assert.deepEqual(named(s).sort(), ["a2-a3-e1", "a2-a4-e1", "e1-d1-a2", "e1-d2-a2", "e1-e2-a2", "e1-f1-a2", "e1-f2-a2"]);
});
