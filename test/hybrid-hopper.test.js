import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/hybrid-hopper/game.js";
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

test("from the start, the pieces hop over the Pawns", () => {
  const s = newGame(game, {});
  assert.deepEqual(movesFrom(s, "a1"), ["a3", "c3"]);
  assert.deepEqual(movesFrom(s, "b1"), ["b3", "d3"]);
  assert.deepEqual(movesFrom(s, "e1"), ["c3", "e3", "g3"]);
  assert.deepEqual(movesFrom(s, "e2"), ["e3", "e4"]);
  // Pawns 16; a, b, g and h pieces 2 each; c to f pieces 3 each.
  assert.equal(game.legalMoves(s).length, 16 + 4 * 2 + 4 * 3);
});

test("a hop goes just past the first piece, near or far, of either color", () => {
  const s = position({ h1: "wK", a8: "bK", d4: "wN", d6: "wP", g4: "bP", b2: "bP", c4: "wP", b4: "wP" });
  // Up over d6, right over g4, down-left over b2; b4 blocks the hop over c4.
  assert.deepEqual(movesFrom(s, "d4"), ["a1", "d7", "h4"]);
  play(s, "d4-h4");
  assert.equal(pieceAt(s, "h4"), "wN");
  assert.equal(pieceAt(s, "g4"), "bP");
});

test("pieces capture as in chess, and a hop never captures", () => {
  const s = position({ h1: "wK", a8: "bK", d4: "wR", d6: "bP", d7: "bP", f6: "bP", e6: "bN" });
  // The Rook takes d6 but may not hop onto d7; f6 is on a diagonal.
  assert.deepEqual(movesFrom(s, "d4"), ["d6", "g7"]);
  const t = position({ h1: "wK", a8: "bK", d4: "wN", e6: "bP", f5: "bP", d5: "bP" });
  assert.deepEqual(movesFrom(t, "d4"), ["d6", "e6", "f5"]);
});

test("the King hops to move, captures next to it, and never steps", () => {
  const s = position({ e1: "wK", a8: "bK", e2: "bP", e5: "wP", h4: "bN" });
  // Takes e2 or hops to e3; h4 is hurdle to nothing, being on the edge.
  assert.deepEqual(movesFrom(s, "e1"), ["e2", "e3"]);
  play(s, "e1-e3");
  assert.equal(s.royal[WHITE], sq(s.board, "e3"));
});

test("the King may not hop into check or capture a defended piece", () => {
  const s = position({ e1: "wK", a8: "bK", e2: "bP", h3: "bR", b5: "bB" });
  assert.deepEqual(movesFrom(s, "e1"), []);   // h3 covers e3, b5 covers e2
});

test("check is by capture only: a hop reaching the King's square gives none", () => {
  const s = position({ e1: "wK", a8: "bK", e3: "wP", e4: "bR", a2: "wP" });
  assert.equal(game.turnHint(s), "White to move.");
  const t = position({ e1: "wK", a8: "bK", e4: "bR", d2: "wP" });
  assert.equal(game.turnHint(t), "White to move. Check!");
});

test("a check may be answered by hopping between", () => {
  const s = position({ a1: "wK", h8: "bK", a8: "bR", c5: "wN", b5: "wP" });
  assert.ok(movesFrom(s, "c5").includes("a5"));
  play(s, "c5-a5");
  assert.equal(s.winner, null);
});

test("a King with nothing to hop is mated by a lone check, or stalemated, which also loses", () => {
  const s = position({ a1: "wK", c2: "wR", h8: "bK", h2: "wP" });
  // Black to move, not in check: h2 is a hurdle to h1.
  assert.equal(s.winner, null);
  const mate = position({ b1: "wK", c5: "wR", f5: "wP", g8: "bK" });
  play(mate, "c5-g5");
  assert.equal(mate.reason, "checkmate");
  assert.equal(mate.winner, WHITE);
  const stale = position({ a1: "wK", c2: "wR", h7: "bK" }, { turn: BLACK });
  assert.equal(stale.reason, "stalemate");
  assert.equal(stale.winner, WHITE);
});

test("no castling", () => {
  const s = position({ e1: "wK", h1: "wR", a1: "wR", a8: "bK" });
  assert.deepEqual(movesFrom(s, "e1"), []);
});

test("Pawns move as in chess: double step, en passant, promotion", () => {
  const s = position({ e1: "wK", h8: "bK", e2: "wP", d4: "bP", b7: "wP" });
  play(s, "e2-e4");
  assert.deepEqual(movesFrom(s, "d4"), ["d3", "e3"]);
  play(s, "d4-e3");
  assert.equal(pieceAt(s, "e4"), null);
  play(s, "b7-b8", "promote:Q");
  assert.equal(pieceAt(s, "b8"), "wQ");
});
