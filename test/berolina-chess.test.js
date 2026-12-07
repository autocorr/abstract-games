import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/berolina-chess/game.js";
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

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move.
function position(pieces, { turn = WHITE } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = 0;
  s.clock = 0;
  return game.refresh(s);
}

test("from the start, Pawns step one or two squares diagonally forward", () => {
  const s = newGame(game, {});
  assert.deepEqual(movesFrom(s, "a2"), ["b3", "c4"]);
  assert.deepEqual(movesFrom(s, "e2"), ["c4", "d3", "f3", "g4"]);
  // Knights 4; Pawns 2 (a, h) + 3 (b, g) + 4 each (c to f).
  assert.equal(game.legalMoves(s).length, 4 + 2 * 2 + 2 * 3 + 4 * 4);
});

test("a Pawn captures straight forward, never diagonally", () => {
  const s = position({ e1: "wK", e8: "bK", d4: "wP", d5: "bN", e5: "bR", c5: "bB", e2: "wB" });
  assert.deepEqual(movesFrom(s, "d4"), ["d5"]);
  play(s, "d4-d5");
  assert.equal(pieceAt(s, "d5"), "wP");
});

test("a double step may not pass over a piece", () => {
  const s = position({ e1: "wK", e8: "bK", b2: "wP", c3: "bN" });
  assert.deepEqual(movesFrom(s, "b2"), ["a3"]);
});

test("en passant: the Pawn straight in front of the passed square takes the double-stepper", () => {
  const s = position({ e1: "wK", e8: "bK", b2: "wP", c4: "bP", b4: "bP" });
  play(s, "b2-d4");
  assert.equal(name(s.board, s.ep), "c3");
  assert.ok(movesFrom(s, "c4").includes("c3"));
  // b4 may step to c3 too, but that is an ordinary move that takes nothing.
  const other = game.clone(s);
  play(other, "b4-c3");
  assert.equal(pieceAt(other, "d4"), "wP");
  play(s, "c4-c3");
  assert.equal(pieceAt(s, "c3"), "bP");
  assert.equal(pieceAt(s, "d4"), null);
  assert.equal(pieceAt(s, "c4"), null);
});

test("en passant is open on the next move only", () => {
  const s = position({ e1: "wK", e8: "bK", b2: "wP", c4: "bP", h7: "bP", h2: "wP" });
  play(s, "b2-d4", "h7-g6", "h2-g3");
  assert.deepEqual(movesFrom(s, "c4"), ["b3", "d3"]);
});

test("Pawns promote on the last rank", () => {
  const s = position({ e1: "wK", h8: "bK", b7: "wP" });
  play(s, "b7-a8");
  assert.equal(s.phase, "promote");
  play(s, "promote:N");
  assert.equal(pieceAt(s, "a8"), "wN");
});

test("notation names the file when two Pawns can reach a square", () => {
  const s = newGame(game, {});
  assert.equal(game.moveText(s, toMove(s, "c2-d3")), "cd3");
  assert.equal(game.moveText(s, toMove(s, "e2-d3")), "ed3");
  assert.equal(game.moveText(s, toMove(s, "a2-b3")), "ab3");
  assert.equal(game.moveText(s, toMove(s, "b2-d4")), "bd4");   // f2 reaches d4 too
  assert.equal(game.moveText(s, toMove(s, "a2-c4")), "ac4");
});
