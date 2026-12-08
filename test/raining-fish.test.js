import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/raining-fish/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, dropSlot, handCount, typeOf, WHITE, BLACK } from "../common/chess/rules.js";
import { describeMove } from "../common/log.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const type = (s, key) => s.board.chess.byKey[key];
const cellMove = (s, m) => m.split("-").map((n) => sq(s.board, n));
const text = (s, move) => describeMove(game, game.clone(s), move, null);
const names = (s) => game.legalMoves(s).map((m) => text(s, m)).sort();
const play = (s, ...moves) => { for (const m of moves) game.applyMove(s, typeof m === "string" && !m.includes("-") ? m : cellMove(s, m)); };
const fish = (s, player) => handCount(s, player, type(s, "F"));
const at = (s, name) => s.cells[sq(s.board, name)];

// A custom position with `turn` to move and optional Fish in hand.
function position(pieces, { turn = WHITE, hands = {} } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.castling = 0;
  for (const [name, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, name)] = pieceCode(type(s, code.slice(1)), code[0] === "w" ? WHITE : BLACK);
  }
  for (const [player, n] of Object.entries(hands)) s.hand[(player - 1) * s.board.chess.types.length + type(s, "F")] = n;
  s.turn = turn;
  return game.refresh(s);
}

test("a capture, when there is one, is compulsory", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5");
  assert.deepEqual(names(s), ["exd5"]);
  assert.match(game.turnHint(s, null), /You must capture\./);
});

test("a captured piece goes to the capturer's hand as a Fish", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5", "e4-d5");
  assert.equal(fish(s, WHITE), 1);
  play(s, "d8-d5");
  assert.equal(fish(s, BLACK), 1);
  const moves = names(s);
  assert.ok(moves.includes("F@e4") && moves.includes("F@h6") && moves.includes("Nc3"));
  assert.ok(!moves.some((m) => /^[PNBRQK]@/.test(m)));
});

test("a Fish neither moves nor captures, but blocks and can be captured", () => {
  const s = position({ a1: "wF", b2: "bP", d1: "wR", d4: "bF", h8: "bK" });
  // The Fish on a1 cannot take b2; the Rook must take the Fish on d4.
  assert.deepEqual(names(s), ["Rxd4"]);
  play(s, "d1-d4");
  assert.equal(fish(s, WHITE), 1);
  // Black's King is blocked by nothing; the Fish on d4 is now a Rook.
  assert.equal(s.board.chess.types[typeOf(at(s, "d4"))].key, "R");
});

test("drops are not open when a capture is", () => {
  const s = position({ d4: "wN", e6: "bP", h8: "bK" }, { hands: { [WHITE]: 2 } });
  assert.deepEqual(names(s), ["Nxe6"]);
});

test("the King is not royal: no check, and it may be captured", () => {
  const s = position({ e1: "wK", e8: "bK", e2: "wR", a8: "bR" });
  // The white King may walk into the Rook's line; Rxe8 is compulsory anyway.
  assert.deepEqual(names(s), ["Rxe8"]);
  play(s, "e2-e8");
  assert.equal(s.winner, null);
  assert.equal(fish(s, WHITE), 1);
});

test("no castling", () => {
  const s = newGame(game, {});
  play(s, "g2-g4", "a7-a6", "g1-f3", "a6-a5", "f1-h3", "a5-a4");
  assert.ok(!names(s).some((m) => m.startsWith("O-O")));
});

test("a player with no legal move wins", () => {
  // White's Pawn is blocked and White's hand is empty.
  const s = position({ e4: "wP", e5: "bF", a8: "bK" });
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "stalemate");
  assert.deepEqual(game.outcomeLines(s, null, null), ["Stalemate: the player with no legal move wins."]);
  // With a Fish in hand, White can drop instead.
  const t = position({ e4: "wP", e5: "bF", a8: "bK" }, { hands: { [WHITE]: 1 } });
  assert.equal(t.winner, null);
});

test("Fish captures and drops do not reset the repetition history", () => {
  const s = position({ c3: "wK", d4: "bF", h8: "bK" }, { hands: { [BLACK]: 1 } });
  const clock = s.clock;
  assert.deepEqual(names(s), ["Kxd4"]);
  play(s, "c3-d4");
  assert.equal(s.clock, clock + 1);
  game.applyMove(s, [dropSlot(s, BLACK, type(s, "F")), sq(s.board, "a1")]);
  assert.equal(s.clock, clock + 2);
  // A capture of a piece that moves does reset it.
  const t = position({ c3: "wK", d4: "bN", h8: "bK" });
  play(t, "c3-d4");
  assert.equal(t.clock, 0);
});
