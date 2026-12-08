import { test } from "node:test";
import assert from "node:assert/strict";
import game, { capturable } from "../games/raining-fish/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, typeOf, WHITE, BLACK } from "../common/chess/rules.js";
import { describeMove } from "../common/log.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const type = (s, key) => s.board.chess.byKey[key];
const cellMove = (s, m) => (m.includes("-") ? m.split("-") : [m]).map((n) => sq(s.board, n));
const text = (s, move) => describeMove(game, game.clone(s), move, null);
const names = (s) => game.legalMoves(s).map((m) => text(s, m)).sort();
// Moves as "e2-e4", drops as "e4", promotions as "promote:Q".
const play = (s, ...moves) => { for (const m of moves) game.applyMove(s, m.startsWith("promote:") ? m : cellMove(s, m)); };
const keyAt = (s, name) => {
  const x = s.cells[sq(s.board, name)];
  return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : null;
};
const ownerOf = (x) => (x & 1) + 1;

// A custom position with `turn` to move.
function position(pieces, { turn = WHITE } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.castling = 0;
  for (const [name, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, name)] = pieceCode(type(s, code.slice(1)), code[0] === "w" ? WHITE : BLACK);
  }
  s.turn = turn;
  return game.refresh(s);
}

test("a capture, when there is one, is compulsory", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5");
  assert.deepEqual(names(s), ["exd5"]);
  assert.match(game.turnHint(s, null), /You must capture\./);
});

test("a capture is followed at once by dropping a Fish", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5", "e4-d5");
  assert.equal(s.turn, WHITE);
  assert.match(game.turnHint(s, null), /drop your Fish/);
  const drops = names(s);
  assert.equal(drops.length, 64 - 31);
  assert.ok(drops.every((m) => /^F@/.test(m)));
  play(s, "e4");
  assert.equal(keyAt(s, "e4"), "wF");
  assert.equal(s.turn, BLACK);
  assert.equal(game.hands, undefined);
});

test("a Fish neither moves nor captures, but blocks and can be captured", () => {
  const s = position({ a1: "wF", b2: "bP", d1: "wR", d4: "bF", d6: "bK" });
  // The Fish on a1 cannot take b2; the Rook must take the Fish on d4, and
  // the Fish blocks it from d6.
  assert.deepEqual(names(s), ["Rxd4"]);
});

test("a captured Fish brings no drop", () => {
  const s = position({ d1: "wR", d4: "bF", h8: "bK", a8: "bP" });
  play(s, "d1-d4");
  assert.equal(s.turn, BLACK);
  assert.equal(s.cells.filter((x) => x).length, 3);
});

test("a capture that promotes is followed by the promotion, then the drop", () => {
  const s = position({ b7: "wP", a8: "bR", h1: "bK" });
  play(s, "b7-a8", "promote:Q");
  assert.equal(s.turn, WHITE);
  play(s, "c3");
  assert.equal(keyAt(s, "a8"), "wQ");
  assert.equal(keyAt(s, "c3"), "wF");
});

test("a Pawn may promote to a King", () => {
  const s = position({ b7: "wP", h1: "bK", h3: "bP" });
  play(s, "b7-b8");
  assert.deepEqual(game.legalMoves(s).slice().sort(), ["promote:B", "promote:K", "promote:N", "promote:Q", "promote:R"]);
  play(s, "promote:K");
  assert.equal(keyAt(s, "b8"), "wK");
});

test("the King is not royal: no check, and it may be captured", () => {
  const s = position({ e1: "wK", e8: "bK", e2: "wR", a8: "bR" });
  assert.deepEqual(names(s), ["Rxe8"]);
  play(s, "e2-e8", "e7");
  assert.equal(s.winner, null);
});

test("no castling", () => {
  const s = newGame(game, {});
  play(s, "g2-g4", "a7-a6", "g1-f3", "a6-a5", "f1-h3", "a5-a4");
  assert.ok(!names(s).some((m) => m.startsWith("O-O")));
});

test("a player with no legal move wins", () => {
  // White's Pawn is blocked by a Fish.
  const s = position({ e4: "wP", e5: "bF", a8: "bK" });
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "stalemate");
  assert.deepEqual(game.outcomeLines(s, null, null), ["Stalemate: the player with no legal move wins."]);
});

test("the aid marks the pieces either side could capture", () => {
  // White's Rook takes the Fish or the Knight; Black's Knight takes the Pawn.
  const s = position({ d1: "wR", d4: "bF", a1: "bN", h8: "bK", b3: "wP" });
  const at = (ids) => ids.map((id) => s.board.cells[id].tags.name).sort();
  assert.deepEqual(at(capturable(s)), ["a1", "b3", "d4"]);
  assert.deepEqual(game.aidMarkers(s).map((m) => m.kind), ["corners", "corners", "corners"]);
});

test("the aid marks a Pawn that can be taken en passant", () => {
  const s = position({ e5: "wP", d7: "bP", h1: "wK", a8: "bK" }, { turn: BLACK });
  play(s, "d7-d5");
  const names = capturable(s).map((id) => s.board.cells[id].tags.name);
  assert.ok(names.includes("d5"));
});
