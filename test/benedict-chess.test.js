import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/benedict-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, ownerOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => (m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m);
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };
const ownerAt = (s, at) => ownerOf(s.cells[sq(s.board, at)]);
const flipped = (s) => s.flipped.map((id) => name(s.board, id)).sort();
const movesFrom = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at))
  .map((m) => name(s.board, m[1])).sort();

// A custom position: { e1: "wK", e8: "bR", ... }, `turn` to move.
function position(pieces, { turn = WHITE, castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = castling;
  return game.refresh(s);
}

test("pieces move only to empty squares", () => {
  const s = position({ e1: "wK", d4: "wR", d6: "bP", f4: "bN", e8: "bK", c3: "wP", d2: "wP" });
  assert.deepEqual(movesFrom(s, "d4"), ["a4", "b4", "c4", "d3", "d5", "e4"]);
  // A Pawn with an enemy piece diagonally ahead still only moves forward.
  const p = position({ e1: "wK", e4: "wP", d5: "bP", f5: "bN", e8: "bK" });
  assert.deepEqual(movesFrom(p, "e4"), ["e5"]);
  assert.deepEqual(movesFrom(p, "e1").length, 5);
});

test("the moved piece flips the enemy pieces it attacks", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "e7-e5", "d1-h5");
  assert.deepEqual(flipped(s), ["e5", "f7", "h7"]);
  for (const at of ["e5", "f7", "h7"]) assert.equal(ownerAt(s, at), WHITE);
  // Pieces behind the first one on a line are not attacked.
  assert.equal(ownerAt(s, "e8"), BLACK);
  assert.equal(game.outcome(s), null);
});

test("only the moved piece flips", () => {
  // The Rook on a1 attacks a8, but the King moves: a8 stays Black.
  const s = position({ e1: "wK", a1: "wR", a8: "bR", h8: "bK" });
  play(s, "e1-e2");
  assert.equal(ownerAt(s, "a8"), BLACK);
  assert.deepEqual(flipped(s), []);
});

test("Pawns flip diagonally ahead", () => {
  const s = position({ e1: "wK", e4: "wP", d6: "bN", f6: "bB", e6: "bR", h8: "bK" });
  play(s, "e4-e5");
  assert.deepEqual(flipped(s), ["d6", "f6"]);
  assert.equal(ownerAt(s, "e6"), BLACK);
});

test("a flipped Pawn moves toward its new owner's far rank", () => {
  const s = position({ e1: "wK", c4: "wB", d5: "bP", h8: "bK" }, { turn: BLACK });
  play(s, "h8-g8", "c4-b3");
  assert.equal(ownerAt(s, "d5"), WHITE);
  play(s, "g8-h8");
  assert.deepEqual(movesFrom(s, "d5"), ["d6"]);
});

test("flipping the enemy King wins", () => {
  const s = position({ e1: "wK", a1: "wR", a8: "bK", b8: "bN" });
  assert.equal(game.moveText(s, toMove(s, "a1-a2")), "Ra2#");
  play(s, "a1-a2");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(ownerAt(s, "a8"), WHITE);
  assert.deepEqual(game.outcomeLines(s, game.outcome(s), null), ["Black's King changed color."]);
});

test("a King may stand attacked: there is no check", () => {
  const s = position({ e1: "wK", e8: "bK", e5: "bR" });
  assert.ok(movesFrom(s, "e1").includes("e2"));
  assert.ok(movesFrom(s, "e1").includes("d1"));
  assert.doesNotMatch(game.turnHint(s), /Check/);
});

test("in castling only the King flips; a flipped Rook may not castle", () => {
  const s = position({ e1: "wK", h1: "wR", a1: "wR", h8: "bK", h5: "bR", g2: "bP", f3: "bN" }, { castling: 15 });
  assert.ok(movesFrom(s, "e1").includes("g1"));
  play(s, "e1-g1");
  // The King on g1 attacks g2; the Rook on f1 would attack f3 but does not flip.
  assert.deepEqual(flipped(s), ["g2"]);
  assert.equal(ownerAt(s, "f3"), BLACK);

  // Black flips the a1 Rook and White flips it back: O-O-O is gone.
  const c = position({ e1: "wK", a1: "wR", h8: "bK", a7: "bR", c3: "wB" }, { castling: 3, turn: BLACK });
  play(c, "a7-a6");
  assert.equal(ownerAt(c, "a1"), BLACK);
  play(c, "c3-b2");
  assert.equal(ownerAt(c, "a1"), WHITE);
  play(c, "h8-h7");
  assert.ok(!movesFrom(c, "e1").includes("c1"));
});

test("no en passant", () => {
  const s = position({ e1: "wK", e5: "wP", h8: "bK", d7: "bP" }, { turn: BLACK });
  play(s, "d7-d5");
  assert.deepEqual(movesFrom(s, "e5"), ["e6"]);
});

test("a promoted Pawn flips as its new piece", () => {
  const s = position({ e1: "wK", b7: "wP", b2: "bR", h8: "bK", h1: "bN" });
  play(s, "b7-b8", "promote:Q");
  assert.equal(ownerAt(s, "b2"), WHITE);
  assert.equal(ownerAt(s, "h8"), WHITE);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("the alternate setup leaves out both Queens; the AI is always alpha-beta", () => {
  const s = newGame(game, { setup: "noQueens" });
  assert.equal(s.cells[sq(s.board, "d1")], 0);
  assert.equal(s.cells[sq(s.board, "d8")], 0);
  assert.equal(s.cells.filter((x) => x).length, 30);
  assert.ok(movesFrom(s, "e1").includes("d1"));
  assert.deepEqual(Object.keys(game.options), ["setup"]);
  assert.ok(game.alphaBeta.enabled(s));
});
