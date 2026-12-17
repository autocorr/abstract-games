import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/magnetic-chess/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, ownerOf, typeOf, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => (m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m);
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };
const movesFrom = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at))
  .map((m) => name(s.board, m[1])).sort();
const pulled = (s) => s.pulled.map(([a, b]) => `${name(s.board, a)}>${name(s.board, b)}`).sort();

// The board as { a5: "bQ", ... }.
function pieces(s) {
  const out = {};
  s.cells.forEach((x, id) => {
    if (x) out[name(s.board, id)] = (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key;
  });
  return out;
}

// A custom position: { e1: "wK", d4: "bP", ... }, `turn` to move.
function position(layout, { turn = WHITE, castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(layout)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = castling;
  return game.refresh(s);
}

// Play moves given in the move log's notation (check marks and
// disambiguation ignored), choosing promotions given as "=Q".
function playSan(s, line) {
  const plain = (t) => t.replace(/[+#]/g, "").replace(/^([NBRQK])[a-h]?[1-8]?(?=x?[a-h][1-8])/, "$1");
  for (const san of line.split(/\s+/)) {
    const [main, promo] = san.split("=");
    const moves = game.legalMoves(s).filter((m) => Array.isArray(m));
    let found = moves.filter((m) => game.moveText(s, m).replace(/[+#]/g, "") === main);
    if (!found.length) found = moves.filter((m) => plain(game.moveText(s, m)) === plain(main));
    assert.equal(found.length, 1, `no single move ${san}`);
    game.applyMove(s, found[0]);
    if (promo) game.applyMove(s, "promote:" + promo.replace(/[+#]/g, ""));
  }
}

test("the inventors' example: Qd5 attracts and repels along its rank and file", () => {
  const s = position({ d8: "bB", d6: "wK", a5: "bQ", c5: "wR", f5: "bR", g5: "wP", d4: "wQ", d2: "bB", h8: "bK" });
  play(s, "d4-d5");
  // The Rook slides away to b5, the black Rook and Bishop close up, and the
  // King shields the Bishop on d8.
  assert.deepEqual(pieces(s), { d8: "bB", d6: "wK", a5: "bQ", b5: "wR", d5: "wQ", e5: "bR", g5: "wP", d4: "bB", h8: "bK" });
  assert.deepEqual(pulled(s), ["c5>b5", "d2>d4", "f5>e5"]);
});

test("a repelled piece slides until a piece or the edge stops it, and never captures", () => {
  const s = position({ e1: "wK", e8: "bK", b4: "wR", f4: "bP", c3: "wN", b6: "wB" });
  play(s, "c3-a4");
  // The Rook stops beside the Pawn and moves nothing itself.
  assert.deepEqual(pieces(s), { e1: "wK", e8: "bK", e4: "wR", f4: "bP", a4: "wN", b6: "wB" });
  play(s, "e8-d8", "b6-b2");
  // Nothing else on rank 2 or the b-file: the field reaches nothing.
  assert.deepEqual(s.pulled, []);
});

test("a King's move moves nothing, and a King is never moved", () => {
  const s = position({ e1: "wK", e8: "bK", e3: "bR", a2: "wR" });
  play(s, "e1-e2");
  assert.deepEqual(pieces(s), { e2: "wK", e8: "bK", e3: "bR", a2: "wR" });
  play(s, "e3-d3");   // the King on e2 is next to d3 diagonally only
  assert.deepEqual(s.pulled, []);
  play(s, "a2-a3");   // attracts the Rook on d3 to b3
  assert.deepEqual(pieces(s), { e2: "wK", e8: "bK", b3: "bR", a3: "wR" });
  // A King in the way shields what lies behind it.
  const k = position({ e1: "wK", e5: "bK", e7: "bR", a4: "wQ" });
  play(k, "a4-e4");
  assert.deepEqual(k.pulled, []);
});

test("there is no check: a King may move into attack, and capturing it wins", () => {
  const s = position({ e1: "wK", e8: "bK", d8: "bR" });
  assert.ok(movesFrom(s, "e1").includes("d1"));
  play(s, "e1-d2");
  assert.ok(movesFrom(s, "d8").includes("d2"));
  play(s, "d8-d2");
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "royal");
  assert.deepEqual(game.legalMoves(s), []);
});

test("an attacked King glows on its owner's turn", () => {
  const s = position({ e1: "wK", e8: "bK", h2: "bR" }, { turn: BLACK });
  play(s, "h2-h1");
  assert.ok(game.markers(s).some((m) => m.kind === "check" && m.id === sq(s.board, "e1")));
  play(s, "e1-e2");
  assert.ok(!game.markers(s).some((m) => m.kind === "check"));
});

test("a Pawn on its first rank may double-step too", () => {
  const s = position({ e1: "wK", e8: "bK", c1: "wP", a2: "wP", f8: "bP" });
  assert.deepEqual(movesFrom(s, "c1"), ["c2", "c3"]);
  assert.deepEqual(movesFrom(s, "a2"), ["a3", "a4"]);
  play(s, "c1-c3");
  assert.deepEqual(movesFrom(s, "f8"), ["f6", "f7"]);
});

test("no en passant", () => {
  const s = position({ e1: "wK", h8: "bK", e5: "wP", d7: "bP" }, { turn: BLACK });
  play(s, "d7-d5");
  assert.deepEqual(movesFrom(s, "e5"), ["e6"]);
});

test("castling magnetizes from the Rook's square", () => {
  const s = position({ e1: "wK", h1: "wR", f5: "bN", a1: "wR", e8: "bK" }, { castling: 0b11 });
  play(s, "e1-g1");
  assert.deepEqual(pieces(s), { g1: "wK", f1: "wR", f2: "bN", a1: "wR", e8: "bK" });
});

test("a Rook displaced from its square loses its castling right", () => {
  const s = position({ e1: "wK", h1: "wR", a1: "wR", e8: "bK", d7: "bQ" }, { turn: BLACK, castling: 0b11 });
  play(s, "d7-h3");   // attracts the Rook on h1 to h2
  assert.deepEqual(pulled(s), ["h1>h2"]);
  play(s, "h2-h1", "e8-d8");
  assert.deepEqual(movesFrom(s, "e1"), ["c1", "d1", "d2", "e2", "f1", "f2"]);   // O-O-O, but no O-O
});

test("a Pawn repelled to its last rank promotes, the mover choosing", () => {
  const s = position({ e1: "wK", h8: "bK", c5: "wP", b1: "wN" });
  play(s, "b1-c3");
  assert.deepEqual(pulled(s), ["c5>c8"]);
  assert.equal(s.phase, "promote");
  assert.equal(game.toMove(s), WHITE);
  const before = game.clone(s);
  play(s, "promote:N");
  assert.equal(pieces(s).c8, "wN");
  assert.equal(game.moveText(before, "promote:N"), "=N");
});

test("the inventors' sample game 1 reaches its published final position", () => {
  const s = newGame(game, {});
  playSan(s, "d4 Nf6 Bg5 Ne4 g4 Bxg4 Qxg4 f5 Qf3 Nxh1 Qxh1 Nc6 Nf3 Qa5 Nbd2 Nxd4 Rb1 Nxf3 Qh3 Qxa2 Rc1 Qxb2 " +
    "cxd8=Q Kxd8 Rd1 Qxe5 Rd3 Rg8=Q Bg6 Rxg6");
  assert.deepEqual(pieces(s), {
    a8: "bR", c8: "bP", d8: "bK", e8: "bP", f8: "bB",
    a7: "bP", b7: "bP", d7: "wP", h7: "bP",
    g6: "bR", h6: "wP",
    e5: "bQ",
    e4: "wN", h4: "bP",
    a3: "wP", d3: "wR", e3: "bN", h3: "wQ",
    e1: "wK", g1: "bQ",
  });
});

test("the inventors' sample game 2 reaches its published final position", () => {
  const s = newGame(game, {});
  // As published, but for "exd=Q", written out as exd1=Q.
  playSan(s, "Nf3 Nf6 Nc3 e5 Bxc4 Ng4 Qxg4 h5 exf5 gxh4 Qg6 Ke7 Qf7 Kd6 Nb5 Kc6 Qd5 Kd7 Qe6 Kc6 Bd5 Kxb5 " +
    "a4 Ka6 g2 Qe7 Bc4 Ka7 Qxe7 Bxe7 Rg1=Q exd1=Q Kxd1 Rxg8 Bxg8 Bh4 Rg4 Bg3 Rg7 Kb8 c3 Bxf5=Q");
  assert.deepEqual(pieces(s), {
    a8: "bR", b8: "bK", f8: "bN", g8: "wB",
    g7: "wR",
    b6: "bP", d6: "bP",
    a5: "bP", f5: "bB",
    a4: "wP", b4: "bP", c4: "bB",
    c3: "wP", h3: "wP",
    d2: "wP",
    a1: "wR", b1: "wP", c1: "wB", d1: "wK", f1: "bQ",
  });
});
