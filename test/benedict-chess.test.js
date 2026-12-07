import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/benedict-chess/game.js";
import { newGame } from "../common/engine.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, ownerOf, typeOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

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

test("Two Kings puts a King in place of each Queen; the AI is always alpha-beta", () => {
  const s = newGame(game, { setup: "twoKings" });
  const kind = (at) => s.board.chess.types[typeOf(s.cells[sq(s.board, at)])].key;
  assert.equal(kind("d1"), "K");
  assert.equal(kind("d8"), "K");
  assert.equal(s.cells.filter((x) => x).length, 32);
  assert.equal(name(s.board, s.royal[WHITE]), "e1");
  assert.equal(name(s.board, s.royal[BLACK]), "e8");
  assert.deepEqual(Object.keys(game.options), ["setup", "swap"]);
});

// A Two Kings game with only the given pieces.
function twoKings(pieces, { turn = WHITE, castling = 0 } = {}) {
  const s = position(pieces, { turn, castling });
  s.twoKings = true;
  return s;
}

test("Two Kings: flipping one King does not win; flipping the last one does", () => {
  const s = twoKings({ d1: "wK", e1: "wK", a6: "bK", h8: "bK", b1: "wR", h1: "wR" });
  play(s, "b1-b6");
  assert.equal(ownerAt(s, "a6"), WHITE);
  assert.equal(game.outcome(s), null);
  play(s, "h8-g8");
  play(s, "h1-h8");
  assert.equal(ownerAt(s, "g8"), WHITE);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "flippedBoth");
});

test("Two Kings: a flipped King may be flipped back, but may not castle", () => {
  const s = twoKings({ e1: "wK", h1: "wR", a3: "wK", d5: "wR", g5: "bN", a8: "bK" }, { turn: BLACK, castling: 15 });
  play(s, "g5-f3");
  assert.equal(ownerAt(s, "e1"), BLACK);
  assert.equal(game.outcome(s), null);
  play(s, "d5-d1");
  assert.equal(ownerAt(s, "e1"), WHITE);
  assert.equal(game.outcome(s), null);
  play(s, "a8-b8");
  assert.ok(!movesFrom(s, "e1").includes("g1"));
});

const search = (s, nodes = 30000) => alphaBeta(game, s, { timeMs: 60000, maxNodes: nodes, rng: seededRng(1) });
const pieceAt = (s, at) => {
  const x = s.cells[sq(s.board, at)];
  return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : null;
};

test("the swap is off by default", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.ok(!game.legalMoves(s).includes("swap"));
  assert.equal(game.toMove(s), BLACK);
});

test("1 move: Black may swap after White's first move; White moves next", () => {
  const s = newGame(game, { swap: "1" });
  play(s, "g1-f3");
  assert.ok(game.legalMoves(s).includes("swap"));
  game.applyMove(s, "swap");
  assert.equal(s.turn, WHITE);
  assert.equal(game.toMove(s), WHITE);
  assert.equal(pieceAt(s, "f6"), "bN");
  assert.equal(pieceAt(s, "g8"), null);
  assert.equal(pieceAt(s, "g1"), "wN");
  assert.equal(pieceAt(s, "e1"), "wK");
  assert.equal(name(s.board, s.royal[BLACK]), "e8");
  assert.equal(s.castling, 15);
  assert.deepEqual(s.last.map((id) => name(s.board, id)).sort(), ["f6", "g8"]);
  assert.ok(!game.legalMoves(s).includes("swap"));
  play(s, "e2-e4");
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("1 move: declining the swap is playing a move", () => {
  const s = newGame(game, { swap: "1" });
  play(s, "e2-e4", "e7-e5");
  assert.equal(s.turn, WHITE);
  assert.ok(!game.legalMoves(s).includes("swap"));
  play(s, "d2-d4");
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("3 moves: White plays the first three moves, then Black may swap", () => {
  const s = newGame(game, { swap: "3" });
  assert.equal(game.toMove(s), WHITE);
  play(s, "e2-e4");
  assert.equal(s.turn, BLACK);
  assert.equal(game.toMove(s), WHITE, "White moves for Black");
  assert.equal(game.turnHint(s, null), "White to move for Black.");
  assert.ok(!game.legalMoves(s).includes("swap"));
  play(s, "e7-e5");
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!game.legalMoves(s).includes("swap"));
  play(s, "g1-h3");
  assert.equal(game.toMove(s), BLACK);
  assert.ok(game.legalMoves(s).includes("swap"));
  const declined = game.clone(s);
  play(declined, "b8-c6");
  assert.ok(!game.legalMoves(declined).includes("swap"));
  game.applyMove(s, "swap");
  // White's pieces (e4, Nh3) are now Black's (e5, Nh6), and Black's e5 is
  // White's e4: White, with one move made, moves next.
  assert.equal(game.toMove(s), WHITE);
  assert.equal(pieceAt(s, "e5"), "bP");
  assert.equal(pieceAt(s, "h6"), "bN");
  assert.equal(pieceAt(s, "e4"), "wP");
  assert.equal(pieceAt(s, "g1"), "wN");
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("3 moves: no opening move may flip a King", () => {
  const s = newGame(game, { swap: "3" });
  play(s, "e2-e4", "d7-d6");
  const bb5 = toMove(s, "f1-b5");
  assert.ok(!game.legalMoves(s).some((m) => String(m) === String(bb5)));
  assert.ok(movesFrom(s, "f1").includes("c4"));
  // Without the swap opening, 2. Bb5 wins.
  const off = newGame(game, {});
  play(off, "e2-e4", "d7-d6", "f1-b5");
  assert.deepEqual(game.outcome(off), { winner: WHITE });
});

test("the AI swaps a lopsided opening and declines one it can win", () => {
  // 1. Nc3 Nf6 2. Nd5 flips the f6 Knight and the c7 and e7 Pawns.
  const good = newGame(game, { swap: "3" });
  play(good, "b1-c3", "g8-f6", "c3-d5");
  assert.equal(pieceAt(good, "f6"), "wN");
  assert.equal(search(good), "swap");
  // 1. f3 e5 2. g4 opens the e1-h4 diagonal: Qh4 flips the King.
  const bad = newGame(game, { swap: "3" });
  play(bad, "f2-f3", "e7-e5", "g2-g4");
  assert.deepEqual(search(bad).map((id) => name(bad.board, id)), ["d8", "h4"]);
});

test("the AI moves for Black in the 3-move opening", () => {
  const s = newGame(game, { swap: "3" });
  play(s, "e2-e4");
  const move = search(s, 5000);
  assert.ok(game.legalMoves(s).some((m) => String(m) === String(move)));
  assert.equal(ownerOf(s.cells[move[0]]), BLACK);
});
