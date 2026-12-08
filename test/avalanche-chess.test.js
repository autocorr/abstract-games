import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/avalanche-chess/game.js";
import { newGame } from "../common/engine.js";
import { logEntries } from "../common/log.js";
import { pieceCode, ownerOf, typeOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => (m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m);
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };
const movesFrom = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at))
  .map((m) => name(s.board, m[1])).sort();
const legalNames = (s) => game.legalMoves(s).map((m) => (Array.isArray(m) ? m.map((id) => name(s.board, id)).join("-") : m)).sort();
const pieceAt = (s, at) => {
  const x = s.cells[sq(s.board, at)];
  return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : null;
};

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move, past
// White's first turn.
function position(pieces, { turn = WHITE } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.turns = 1;
  s.castling = 0;
  s.clock = 0;
  return game.refresh(s);
}

test("White's first turn has no push; then each move is followed by a push", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 0);
  play(s, "d7-d5");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 1);
  // Black pushes one of White's Pawns, one square, toward Black.
  assert.deepEqual(legalNames(s), ["a2-a3", "b2-b3", "c2-c3", "d2-d3", "e4-e5", "f2-f3", "g2-g3", "h2-h3"]);
  play(s, "e4-e5");
  assert.equal(s.turn, WHITE);
  assert.equal(pieceAt(s, "e5"), "wP");
  play(s, "g1-f3", "d5-d4");
  assert.equal(s.turn, BLACK);
  assert.equal(pieceAt(s, "d4"), "bP");
});

test("a push needs an empty square and never captures", () => {
  const s = position({ e1: "wK", e8: "bK", d4: "bP", d3: "wN", f4: "bP", e3: "wP", a7: "bP" });
  play(s, "e1-f1");
  // d4 is blocked by the Knight, and f4 can't take e3; a7 can step.
  assert.deepEqual(legalNames(s), ["a7-a6", "f4-f3"]);
});

test("no pawn to push ends the turn after the move", () => {
  const s = position({ e1: "wK", e8: "bK", a7: "bP", a6: "wN" });
  play(s, "e1-f1");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 0);
});

test("the log lists the push with the move", () => {
  const s = newGame(game, {});
  const moves = [];
  for (const m of ["e2-e4", "d7-d5", "e4-e5"]) {
    moves.push(toMove(s, m));
    play(s, m);
  }
  const entries = logEntries(game, {}, moves);
  assert.deepEqual(entries.map((e) => [e.player, e.text]), [[WHITE, "e4"], [BLACK, "d5"], [BLACK, "e5"]]);
});

test("a move may not leave the King in check for the push to fix", () => {
  // The Bishop is pinned: no push could shield the King, as the move comes
  // first.
  const s = position({ e1: "wK", e2: "wB", e8: "bR", h8: "bK", a2: "wP" });
  assert.deepEqual(movesFrom(s, "e2"), []);
});

test("a push that checks the pusher loses, even with mate", () => {
  const s = position({ g1: "wK", a1: "wR", f3: "bP", h8: "bK", g7: "bP", h7: "bP" });
  play(s, "a1-a8");   // back-rank mate, unless the push undoes it
  assert.deepEqual(legalNames(s), ["f3-f2", "g7-g6", "h7-h6"]);
  play(s, "f3-f2");   // the Pawn on f2 checks g1
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "pushCheck");
});

test("checkmate after the push wins", () => {
  const s = position({ g1: "wK", a1: "wR", f4: "bP", h8: "bK", g7: "bP", h7: "bP" });
  play(s, "a1-a8", "f4-f3");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "checkmate");
});

test("a push can open an escape from the check", () => {
  const s = position({ g1: "wK", a1: "wR", a3: "bP", h8: "bK", g7: "bP", h7: "bP" });
  play(s, "a1-a8");
  assert.deepEqual(legalNames(s), ["a3-a2", "g7-g6", "h7-h6"]);
  play(s, "h7-h6");
  assert.equal(game.outcome(s), null);
  assert.deepEqual(movesFrom(s, "h8"), ["h7"]);
});

test("a pushed Pawn's owner promotes it, and a check from it loses for the pusher", () => {
  const s = position({ e1: "wK", h1: "wR", e8: "bK", b2: "bP" });
  play(s, "h1-h2", "b2-b1");
  assert.equal(s.phase, "promote");
  assert.equal(game.toMove(s), BLACK);   // the Pawn's owner chooses
  assert.deepEqual(game.legalMoves(s), ["promote:Q", "promote:R", "promote:B", "promote:N"]);
  const q = game.clone(s);
  play(q, "promote:Q");                  // checks e1 along the rank
  assert.deepEqual(game.outcome(q), { winner: BLACK });
  assert.equal(q.reason, "pushCheck");
  const n = game.clone(s);
  play(n, "promote:N");
  assert.equal(game.outcome(n), null);
  assert.equal(n.turn, BLACK);
  assert.equal(pieceAt(n, "b1"), "bN");
});

test("the mover's own promotion comes before the push", () => {
  const s = position({ e1: "wK", b7: "wP", h8: "bK", a7: "bP" });
  play(s, "b7-b8");
  assert.equal(game.toMove(s), WHITE);
  play(s, "promote:Q");
  assert.equal(s.half, 1);
  assert.deepEqual(legalNames(s), ["a7-a6"]);
});

test("no en passant", () => {
  const s = position({ e1: "wK", e5: "wP", e8: "bK", d7: "bP", a2: "wP" }, { turn: BLACK });
  play(s, "d7-d5", "a2-a3");
  assert.deepEqual(movesFrom(s, "e5"), ["e6"]);
});

test("a check given by the move is marked before the push", () => {
  const s = position({ e1: "wK", a1: "wR", e8: "bK", h7: "bP" });
  const before = game.clone(s);
  play(s, "a1-a8");
  assert.equal(game.moveText(before, toMove(before, "a1-a8")), "Ra8+");
  assert.ok(game.markers(s).some((m) => m.kind === "check" && m.id === sq(s.board, "e8")));
});
