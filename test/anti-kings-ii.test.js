import { test } from "node:test";
import assert from "node:assert/strict";
import game, { antiInCheck } from "../games/anti-kings-ii/game.js";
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

// A custom position: { e1: "wK", d6: "wA", ... }, `turn` to move.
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

test("the setup: Anti-Kings on d6 and d3, attacked by the enemy Pawns", () => {
  const s = newGame(game, {});
  assert.equal(pieceAt(s, "d6"), "wA");
  assert.equal(pieceAt(s, "d3"), "bA");
  assert.equal(pieceAt(s, "e1"), "wK");
  assert.equal(pieceAt(s, "d8"), "bQ");
  assert.equal(antiInCheck(s, WHITE), false);
  assert.equal(antiInCheck(s, BLACK), false);
  // White's Anti-King may not step away from Black's Pawns, and Black's
  // blocks the d-Pawn: 14 Pawn moves, 4 Knight moves and 2 Anti-King moves.
  assert.deepEqual(movesFrom(s, "d6"), ["c6", "e6"]);
  assert.equal(game.legalMoves(s).length, 20);
});

test("a move must leave the Anti-King attacked", () => {
  // Black's Rook on a6 is the only attacker of White's Anti-King on d6, and
  // White's Bishop on f3 the only attacker of Black's on h1.
  const s = position({ e1: "wK", d6: "wA", f3: "wB", a6: "bR", h8: "bK", h1: "bA" });
  assert.equal(antiInCheck(s, WHITE), false);
  // The Anti-King stays on the sixth rank, in the Rook's line.
  assert.deepEqual(movesFrom(s, "d6"), ["c6", "e6"]);
  // Taking the Bishop off the long diagonal leaves Black's Anti-King
  // unattacked, with no square in reach that White attacks: mate.
  assert.equal(game.moveText(s, toMove(s, "f3-e4")), "Be4");
  assert.equal(game.moveText(s, toMove(s, "f3-g4")), "Bg4#");
});

test("an Anti-King in check must step back into attack", () => {
  // White's Anti-King on c4 is attacked by nothing; Black's Rook on b8
  // covers the b-file.
  const s = position({ e1: "wK", c4: "wA", f3: "wB", b8: "bR", h8: "bK", h1: "bA" });
  assert.equal(antiInCheck(s, WHITE), true);
  assert.equal(game.turnHint(s), "White to move. Anti-King in check!");
  const legal = game.legalMoves(s).map((m) => name(s.board, m[0]) + "-" + name(s.board, m[1])).sort();
  assert.deepEqual(legal, ["c4-b3", "c4-b4", "c4-b5"]);
  const glow = game.markers(s).filter((m) => m.kind === "check").map((m) => name(s.board, m.id));
  assert.deepEqual(glow, ["c4"]);
});

test("Kings do not attack Anti-Kings", () => {
  // Only Black's King touches White's Anti-King on d4, so it is in check,
  // and White has no answer: checkmate.
  const s = position({ e1: "wK", d4: "wA", a1: "wR", c3: "bK", a8: "bA" });
  assert.equal(antiInCheck(s, WHITE), true);
  assert.equal(game.outcome(s).winner, BLACK);
  assert.equal(s.reason, "checkmate");
});

test("Anti-Kings give no check, and Kings cannot take them", () => {
  // Black's Anti-King on d2, next to White's King, does not check it.
  const s = position({ e1: "wK", d6: "wA", c7: "bP", d2: "bA", a2: "wR", h8: "bK" });
  assert.equal(game.turnHint(s), "White to move.");
  assert.deepEqual(movesFrom(s, "e1"), ["d1", "e2", "f1", "f2"]);
});

test("the Anti-King captures only friendly pieces, and is never captured", () => {
  // The Bishop on b8 attacks White's Anti-King on d6; the Pawn on d7
  // attacks c6 and e6.
  const s = position({ e1: "wK", d6: "wA", c6: "wN", d7: "bP", b8: "bB", f3: "wB", h8: "bK", h1: "bA" });
  const targets = movesFrom(s, "d6");
  assert.ok(targets.includes("c6"), "takes its own Knight");
  assert.ok(!targets.includes("d7"), "may not take an enemy Pawn");
  assert.equal(game.moveText(s, toMove(s, "d6-c6")), "Axc6");
  assert.equal(game.moveText(s, toMove(s, "d6-e6")), "Ae6");
  play(s, "d6-c6");
  assert.equal(pieceAt(s, "c6"), "wA");
  assert.equal(s.clock, 0);
  // Black's Pawn on d7 attacks c6 but cannot take the Anti-King there.
  assert.deepEqual(movesFrom(s, "d7"), ["d5", "d6"]);
});

test("the Anti-King may not take its own King", () => {
  const s = position({ e1: "wK", d2: "wA", e2: "wP", d1: "wB", c3: "bN", h8: "bK", a8: "bA", a1: "wR" });
  const targets = movesFrom(s, "d2");
  assert.ok(targets.includes("e2") && targets.includes("d1"));
  assert.ok(!targets.includes("e1"));
});

test("checkmate by leaving the enemy Anti-King unattacked", () => {
  // Black's Anti-King on h1 is attacked only by White's Rook on h3, and
  // Black has nothing that could attack it once the Rook leaves.
  const s = position({ e1: "wK", h3: "wR", d6: "wA", c7: "bP", a8: "bK", h1: "bA" });
  assert.equal(game.moveText(s, toMove(s, "h3-b3")), "Rb3#");
  play(s, "h3-b3");
  assert.equal(game.outcome(s).winner, WHITE);
  assert.equal(s.reason, "checkmate");
  assert.deepEqual(game.outcomeLines(s, game.outcome(s)), ["Black is checkmated."]);
  const glow = game.markers(s).filter((m) => m.kind === "check").map((m) => name(s.board, m.id));
  assert.deepEqual(glow, ["h1"]);
});
