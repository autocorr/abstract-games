import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/coffeehouse/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, dropSlot, handCount, WHITE, BLACK } from "../common/chess/rules.js";
import { describeMove } from "../common/log.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const type = (s, key) => s.board.chess.byKey[key];
const cellMove = (s, m) => m.split("-").map((n) => sq(s.board, n));
const drop = (s, key, at, player = s.turn) => [dropSlot(s, player, type(s, key)), sq(s.board, at)];
const text = (s, move) => describeMove(game, game.clone(s), move, null);
const names = (s) => game.legalMoves(s).map((m) => text(s, m)).sort();
const play = (s, ...moves) => { for (const m of moves) game.applyMove(s, typeof m === "string" && !m.includes("-") ? m : cellMove(s, m)); };

// A custom position with `turn` to move and optional hands ({ N: 1 }).
function position(pieces, { turn = WHITE, hands = {} } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.royal = [-1, -1, -1];
  s.castling = 0;
  for (const [at, code] of Object.entries(pieces)) {
    const player = code[0] === "w" ? WHITE : BLACK, key = code.slice(1);
    s.cells[sq(s.board, at)] = pieceCode(type(s, key), player);
    if (key === "K") s.royal[player] = sq(s.board, at);
  }
  for (const [player, hand] of Object.entries(hands)) {
    for (const [key, n] of Object.entries(hand)) s.hand[(player - 1) * s.board.chess.types.length + type(s, key)] = n;
  }
  s.turn = turn;
  return game.refresh(s);
}

test("a capture, when there is one, is compulsory; any capture will do", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5");
  assert.deepEqual(names(s), ["exd5"]);
  assert.match(game.turnHint(s, null), /You must capture\./);
  play(s, "e4-d5");
  // Black may recapture with the Queen, or take nothing else: Qxd5 is the only capture.
  assert.deepEqual(names(s), ["Qxd5"]);
});

test("captured pieces go to the capturer's hand and may be dropped", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5", "e4-d5");
  assert.equal(handCount(s, WHITE, type(s, "P")), 1);
  play(s, "d8-d5");
  assert.equal(handCount(s, BLACK, type(s, "P")), 1);
  // White has no capture, so moves and drops are open.
  assert.ok(!/must capture/.test(game.turnHint(s, null)));
  const moves = names(s);
  assert.ok(moves.includes("P@e4") && moves.includes("Nc3"));
  assert.ok(!moves.some((m) => /^P@.[18]$/.test(m)));   // no Pawn drops on the first or last rank
});

test("drops are not open when a capture is", () => {
  const s = position({ e1: "wK", e8: "bK", d4: "wN", e6: "bP" }, { hands: { [WHITE]: { Q: 1 } } });
  assert.deepEqual(names(s), ["Nxe6"]);
});

test("in check, a capture is compulsory only if it gets the King out of check", () => {
  // Black's Rook on e8 checks; the Knight can take a5 but that leaves the King in check.
  const s = position({ e1: "wK", h8: "bK", e8: "bR", c4: "wN", a5: "bP" });
  assert.ok(!names(s).includes("Nxa5"));
  assert.ok(names(s).includes("Kd1"));
  assert.ok(!/must capture/.test(game.turnHint(s, null)));
  // Taking the checker is then the only legal move.
  const t = position({ e1: "wK", h8: "bK", e8: "bR", d6: "wN", a5: "bP" });
  assert.deepEqual(names(t), ["Nxe8"]);
});

test("en passant counts as a capture", () => {
  const s = position({ e1: "wK", e8: "bK", e5: "wP", d7: "bP" }, { turn: BLACK });
  play(s, "d7-d5");
  assert.deepEqual(names(s), ["exd6"]);
});

test("a promoted piece returns to the hand as a Pawn", () => {
  const s = position({ a1: "wK", h8: "bK", b7: "wP", c8: "bN" });
  play(s, "b7-c8", "promote:PQ");
  assert.equal(handCount(s, WHITE, type(s, "N")), 1);
  // Black takes nothing yet; the Queen moves away, then the Bishop takes it.
  const t = position({ a1: "wK", h8: "bK", c8: "wPQ", d7: "bB" }, { turn: BLACK });
  play(t, "d7-c8");
  assert.equal(handCount(t, BLACK, type(t, "P")), 1);
  assert.equal(handCount(t, BLACK, type(t, "Q")), 0);
});

test("promotions are written as the piece promoted to", () => {
  const s = position({ a1: "wK", h8: "bK", b7: "wP", c8: "bN" });
  assert.equal(text(s, cellMove(s, "b7-c8")), "bxc8");
  play(s, "b7-c8");
  assert.equal(game.moveLabel(s, "promote:PQ"), "Promote to Queen");
  assert.equal(text(s, "promote:PQ"), "=Q+");
});

test("checkmate by a drop wins", () => {
  const s = position({ h1: "wK", h8: "bK", g7: "bP", h7: "bP" }, { hands: { [WHITE]: { R: 1 } } });
  // g6 is not a capture and nothing else captures, so the drop is open.
  game.applyMove(s, drop(s, "R", "a8"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "checkmate");
});

test("threefold repetition draws", () => {
  const s = position({ a1: "wK", h8: "bK", c3: "wN", f6: "bN" });
  play(s, "c3-b1", "f6-g8", "b1-c3", "g8-f6", "c3-b1", "f6-g8", "b1-c3");
  assert.equal(s.winner, null);
  play(s, "g8-f6");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repetition");
});

test("captures and drops do not restart the repetition count, but castling does", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5", "e4-d5", "d8-d5");
  assert.equal(s.history.length, 5);
  game.applyMove(s, drop(s, "P", "e4"));
  assert.equal(s.history.length, 6);
  const t = position({ e1: "wK", h1: "wR", e8: "bK" });
  t.castling = 1;
  game.refresh(t);
  play(t, "e1-g1");
  assert.equal(t.history.length, 1);
});

test("there is no fifty-move rule", () => {
  const s = position({ a1: "wK", h8: "bK", c3: "wN" });
  s.clock = 500;
  play(s, "c3-b5");
  assert.equal(s.winner, null);
  assert.equal(game.turnHint(s, null), "Black to move.");
});

test("a dropped Pawn on its second rank may double-step", () => {
  const s = position({ a1: "wK", h8: "bK" }, { hands: { [WHITE]: { P: 1 } } });
  game.applyMove(s, drop(s, "P", "e2"));
  play(s, "h8-g8");
  assert.ok(names(s).includes("e4"));
});
