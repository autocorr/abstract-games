import { test } from "node:test";
import assert from "node:assert/strict";
import game, { boardOf, A, B, COLOR_SCHEMES } from "../games/alice-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, WHITE, BLACK } from "../common/chess/rules.js";
import { describeMove } from "../common/log.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const cellMove = (s, m) => m.split("-").map((n) => sq(s.board, n));
const text = (s, move) => describeMove(game, game.clone(s), move, null);
const names = (s) => game.legalMoves(s).map((m) => text(s, m)).sort();
const play = (s, ...moves) => { for (const m of moves) game.applyMove(s, m.includes("-") ? cellMove(s, m) : m); };
const on = (s, name) => boardOf(s, s.cells[sq(s.board, name)]);

// A custom position: pieces as { e1: "wK" } on board A or { e4: "wPB" } on board B.
function position(pieces, { turn = WHITE } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.royal = [-1, -1, -1];
  s.castling = 0;
  for (const [at, code] of Object.entries(pieces)) {
    const player = code[0] === "w" ? WHITE : BLACK, letter = code[1], board = code[2] || "A";
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[board + letter], player);
    if (letter === "K") s.royal[player] = sq(s.board, at);
  }
  s.turn = turn;
  return game.refresh(s);
}

test("a moved piece transfers to the other board, and back", () => {
  const s = newGame(game, {});
  play(s, "g1-f3");
  assert.equal(on(s, "f3"), B);
  play(s, "e7-e6", "f3-g5");
  assert.equal(on(s, "g5"), A);
});

test("pieces on the other board neither block nor can be captured", () => {
  // White's Rook on A slides through the Black Pawn on B, which it cannot take.
  const s = position({ a1: "wR", h1: "wK", a4: "bPB", h8: "bK" });
  const moves = names(s);
  assert.ok(moves.includes("Ra8"));      // no check: the Rook lands on board B
  assert.ok(!moves.includes("Rxa4"));
  assert.ok(!moves.includes("Ra4"));     // a4 is taken on board B
});

test("the square transferred to must be empty", () => {
  const s = position({ e1: "wK", e2: "wPA", e3: "bNB", e8: "bK" });
  assert.ok(!names(s).some((m) => m.startsWith("e3")));
  assert.ok(names(s).includes("e4"));
});

test("a capture takes a piece on the mover's board, then transfers", () => {
  const s = position({ e1: "wK", d1: "wQ", d7: "bP", e8: "bK" });
  assert.ok(names(s).includes("Qxd7"));   // no check: the Queen lands on board B
  play(s, "d1-d7");
  assert.equal(on(s, "d7"), B);
  assert.equal(game.outcome(s), null);
});

test("Fool's mate: 1. e4 d5 2. Be2 dxe4 3. Bb5#", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "d7-d5", "f1-e2", "d5-e4");
  assert.ok(names(s).includes("Bb5#"));
  play(s, "e2-b5");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("a King may not step into check on its board and transfer away", () => {
  // e2 is attacked on A by the Rook; the King would land on B, but the move is illegal.
  const s = position({ e1: "wK", a2: "bR", h8: "bK" });
  assert.deepEqual(names(s).filter((m) => m.startsWith("K")).sort(), ["Kd1", "Kf1"]);
});

test("a pinned piece stays pinned on its board", () => {
  const s = position({ e1: "wK", e2: "wN", e8: "bR", h8: "bK" });
  assert.ok(!names(s).some((m) => m.startsWith("N")));
});

test("a King on board B is not checked from board A", () => {
  const s = position({ e4: "wKB", e8: "bR", h8: "bK" });
  assert.ok(!game.turnHint(s, null).includes("Check"));
  const t = position({ e4: "wKB", e8: "bRB", h8: "bK" });
  assert.ok(game.turnHint(t, null).includes("Check"));
});

test("a piece arriving on the King's board can block a check", () => {
  // Black's Rook on B checks the King on B; White's Bishop on A moves to e3 and transfers between them.
  const s = position({ e1: "wKB", c1: "wB", e8: "bRB", h8: "bK" });
  assert.ok(names(s).includes("Be3"));
});

test("castling: on board A, and both pieces transfer to board B", () => {
  const s = newGame(game, {});
  play(s, "g1-f3", "a7-a6", "e2-e3", "a6-a5", "f1-e2", "a5-a4");
  assert.ok(names(s).includes("O-O"));
  play(s, "e1-g1");
  assert.equal(on(s, "g1"), B);
  assert.equal(on(s, "f1"), B);
});

test("castling needs its squares empty on board B", () => {
  const s = position({ e1: "wK", h1: "wR", f1: "bNB", e8: "bK" });
  s.castling = 1;   // White O-O
  game.refresh(s);
  assert.ok(!names(s).includes("O-O"));
});

test("no en passant", () => {
  const s = position({ e1: "wK", e5: "wPB", d7: "bP", e8: "bK" }, { turn: BLACK });
  play(s, "d7-d5");
  assert.equal(on(s, "d5"), B);
  assert.ok(!names(s).some((m) => m.startsWith("exd6")));
});

test("a promoted piece transfers", () => {
  const s = position({ a1: "wK", b7: "wP", h8: "bK" });
  play(s, "b7-b8", "promote:BQ");
  assert.equal(on(s, "b8"), B);
  assert.equal(s.board.chess.types[s.cells[sq(s.board, "b8")] >> 1].name, "Queen");
});

test("board B pieces are drawn translucent", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  const pieces = game.piecesOf(s);
  assert.ok(pieces.find((p) => p.id === sq(s.board, "e4")).opacity < 1);
  assert.equal(pieces.find((p) => p.id === sq(s.board, "d2")).opacity, undefined);
});

test("the Colored scheme names the players and shades pieces by board", () => {
  const scheme = COLOR_SCHEMES.colored;
  const s = newGame(game, {});
  play(s, "e2-e4");
  const pieces = game.piecesOf(s, undefined, scheme);
  const img = (at) => pieces.find((p) => p.id === sq(s.board, at)).image;
  assert.ok(pieces.every((p) => p.image.startsWith("data:image/svg+xml") && p.opacity === undefined));
  assert.notEqual(img("e4"), img("d2"));   // a light Pawn on B, a dark one on A
  assert.match(game.turnHint(s, scheme), /^Blue to move/);
});
