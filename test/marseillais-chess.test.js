import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/marseillais-chess/game.js";
import { newGame } from "../common/engine.js";
import { logEntries } from "../common/log.js";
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

test("White's first turn is one move; then each turn is two", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.equal(s.turn, BLACK);
  play(s, "e7-e5");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 1);
  play(s, "d7-d5");
  assert.equal(s.turn, WHITE);
  play(s, "g1-f3", "f3-e5");   // the same piece twice
  assert.equal(s.turn, BLACK);
  assert.equal(pieceAt(s, "e5"), "wN");
});

test("the log groups a turn's two moves", () => {
  const s = newGame(game, {});
  const moves = [];
  for (const m of ["e2-e4", "e7-e5", "d7-d5"]) {
    moves.push(toMove(s, m));
    play(s, m);
  }
  const entries = logEntries(game, {}, moves);
  assert.deepEqual(entries.map((e) => [e.player, e.text]), [[WHITE, "e4"], [BLACK, "e5"], [BLACK, "d5"]]);
});

test("a check on the first move ends the turn", () => {
  const s = position({ e1: "wK", a2: "wR", h8: "bK", a7: "bP" });
  play(s, "a2-h2");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 0);
  // But a check on the second move is the usual end of the turn.
  const t = position({ e1: "wK", a2: "wR", h8: "bK", a7: "bP" });
  play(t, "e1-e2", "a2-h2");
  assert.equal(t.turn, BLACK);
});

test("a check must be escaped with the first move", () => {
  const s = position({ e1: "wK", h2: "wR", h8: "bK", a7: "bP", b8: "bN" }, { turn: BLACK });
  assert.deepEqual(movesFrom(s, "a7"), []);
  assert.deepEqual(movesFrom(s, "b8"), []);
  assert.deepEqual(movesFrom(s, "h8"), ["g7", "g8"]);
});

test("the second move may not leave the King in check", () => {
  const s = position({ e1: "wK", e2: "wB", h2: "wP", h8: "bK", e8: "bR" });
  assert.deepEqual(movesFrom(s, "e2"), []);   // pinned
  play(s, "h2-h3");
  assert.equal(s.half, 1);
  assert.deepEqual(movesFrom(s, "e2"), []);   // still pinned
});

test("no legal second move ends the turn after one", () => {
  // White's King is boxed in (g1 and g2 by the King, h2 by the Pawn), and
  // the a-Pawn has one step before it is blocked.
  const s = position({ h1: "wK", a2: "wP", f2: "bK", g3: "bP", a4: "bP" });
  assert.deepEqual(game.legalMoves(s).map((m) => m.map((id) => name(s.board, id)).join("-")), ["a2-a3"]);
  play(s, "a2-a3");
  assert.equal(s.turn, BLACK);
  assert.equal(s.half, 0);
  assert.equal(game.outcome(s), null);
});

test("checkmate: in check with no first move", () => {
  const s = position({ a1: "wK", b3: "bK", h2: "bR" }, { turn: BLACK });
  play(s, "h2-h1");   // check ends the turn, and it is mate
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "checkmate");
});

test("en passant only against a double step that ended the turn, with the first move", () => {
  // The double step as Black's second move: White may take it.
  let s = position({ e1: "wK", e5: "wP", e8: "bK", d7: "bP", a7: "bP" }, { turn: BLACK });
  play(s, "a7-a6", "d7-d5");
  assert.deepEqual(movesFrom(s, "e5"), ["d6", "e6"]);
  play(s, "e5-d6");
  assert.equal(pieceAt(s, "d5"), null);
  // Not with the second move.
  s = position({ e1: "wK", e5: "wP", e8: "bK", d7: "bP", a7: "bP" }, { turn: BLACK });
  play(s, "a7-a6", "d7-d5", "e1-e2");
  assert.deepEqual(movesFrom(s, "e5"), ["e6"]);
  // The double step as the first move: no en passant, for White or Black.
  s = position({ e1: "wK", e5: "wP", e8: "bK", d7: "bP", a7: "bP" }, { turn: BLACK });
  play(s, "d7-d5");
  assert.equal(s.ep, -1);
  play(s, "a7-a6");
  assert.deepEqual(movesFrom(s, "e5"), ["e6"]);
});

test("castling counts as one move", () => {
  const s = position({ e1: "wK", h1: "wR", e8: "bK", a7: "bP" });
  s.castling = 1 | 2;   // both of White's (only h1 has a Rook)
  game.refresh(s);
  play(s, "e1-g1");
  assert.equal(pieceAt(s, "f1"), "wR");
  assert.equal(s.turn, WHITE);
  assert.equal(s.half, 1);
});

test("50 turns each without a capture or Pawn move draws", () => {
  const s = position({ a1: "wK", h1: "wR", a8: "bK", h8: "bR" });
  const shuffle = { [WHITE]: ["h1-h2", "h2-h1"], [BLACK]: ["h8-h7", "h7-h8"] };
  for (let t = 0; t < internals.FIFTY && game.outcome(s) === null; t++) play(s, ...shuffle[s.turn]);
  assert.deepEqual(game.outcome(s), { winner: 0 });
});
