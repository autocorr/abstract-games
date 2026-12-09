import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/aperture/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const play = (s, ...ms) => {
  for (const m of ms) {
    const move = m.split("-").map((n) => sq(s.board, n));
    assert.ok(game.legalMoves(s).some((x) => x[0] === move[0] && x[1] === move[1]), `${m} should be legal`);
    game.applyMove(s, move);
  }
};
const targets = (s, at) => game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at)).map((m) => name(s.board, m[1])).sort();

// A custom position: { e1: "wK", e8: "bR", ... }, portals { 1: "e2", 2: "c7" }.
function position(pieces, { turn = WHITE, portals = {}, castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.portals = [-1, portals[1] ? sq(s.board, portals[1]) : -1, portals[2] ? sq(s.board, portals[2]) : -1];
  s.turn = turn;
  s.castling = castling;
  return game.refresh(s);
}

test("each move puts the mover's portal on the square it left", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.equal(name(s.board, s.portals[WHITE]), "e2");
  assert.equal(s.portals[BLACK], -1);
  play(s, "c7-c5", "g1-f3");
  assert.equal(name(s.board, s.portals[WHITE]), "g1");
  assert.equal(name(s.board, s.portals[BLACK]), "c7");
});

test("a lone portal can't be entered", () => {
  const s = position({ e1: "wK", e8: "bK", d5: "bR" }, { turn: BLACK, portals: { 1: "d3" } });
  assert.deepEqual(targets(s, "d5").filter((t) => t[0] === "d"), ["d4", "d6", "d7", "d8"]);
});

test("a King steps through a portal to the square past the other", () => {
  const s = position({ e1: "wK", h8: "bK" }, { portals: { 1: "a3", 2: "e2" } });
  // North onto e2, out of a3, on to a4.
  assert.deepEqual(targets(s, "e1"), ["a4", "d1", "d2", "f1", "f2"]);
});

test("a Rook keeps sliding out of the far portal, and a Knight leaps again", () => {
  const s = position({ a1: "wR", b1: "wN", h1: "wK", h8: "bK" }, { portals: { 1: "a4", 2: "f5" } });
  // Up the a-file: a2, a3, then a4 leads out of f5 to f6, f7, f8.
  assert.deepEqual(targets(s, "a1").filter((t) => t !== "b1" && t[1] !== "1"), ["a2", "a3", "f6", "f7", "f8"]);
  const k = position({ b1: "wN", h1: "wK", h8: "bK" }, { portals: { 1: "c3", 2: "e4" } });
  // b1-c3 lands on a portal: out of e4 by the same leap, to f6.
  assert.deepEqual(targets(k, "b1"), ["a3", "d2", "f6"]);
});

test("a step can't be taken when the way on from the far portal is off the board", () => {
  const s = position({ e1: "wK", h8: "bK" }, { portals: { 1: "a8", 2: "e2" } });
  assert.ok(!targets(s, "e1").includes("a9"));
  assert.deepEqual(targets(s, "e1"), ["d1", "d2", "f1", "f2"]);
});

test("a line that comes round to its own square ends there", () => {
  const s = position({ e3: "wR", a1: "wK", h8: "bK" }, { portals: { 1: "e2", 2: "e5" } });
  // North: e4, then e5 leads out of e2 to e3, the Rook itself. South: e2
  // leads out of e5 to e4, then e3 again.
  assert.deepEqual(targets(s, "e3").filter((t) => t[0] === "e"), ["e4"]);
});

test("check works through the portals", () => {
  // The Queen on d1 sees e8 through e2 and d7.
  const s = position({ e1: "wK", d1: "wQ", e8: "bK" }, { turn: BLACK, portals: { 1: "e2", 2: "d7" } });
  assert.match(game.turnHint(s, null), /Check!/);
});

test("a move may not leave your King attacked once your portal moves", () => {
  // After 1.e4, Black's d-pawn may not move: its portal on d7 would let the
  // Queen through e2 and d7 to e8.
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.deepEqual(targets(s, "d7"), []);
});

test("from the opening: 1.e4 c5 lets the Queen mate on d8 through the portals", () => {
  const s = newGame(game, {});
  play(s, "e2-e4", "c7-c5");
  assert.deepEqual(targets(s, "d1"), ["d8"]);
  const move = [sq(s.board, "d1"), sq(s.board, "d8")];
  // Kxd8 would put the vermilion portal on e8, and the King on e1 sees d8
  // through d1 and e8.
  assert.equal(game.moveText(s, move), "Qxd8#");
});

test("en passant through a portal takes the pawn that double-stepped", () => {
  // Black's pawn on c7 double-steps: c6, then c5. White's b5 pawn takes on c6.
  const s = position({ b5: "wP", e1: "wK", c7: "bP", h8: "bK" }, { turn: BLACK, portals: { 1: "a1" } });
  play(s, "c7-c5");
  assert.equal(name(s.board, s.ep), "c6");
  const move = [sq(s.board, "b5"), sq(s.board, "c6")];
  assert.equal(game.moveText(s, move), "bxc6");
  game.applyMove(s, move);
  assert.equal(s.cells[sq(s.board, "c5")], 0);
});

test("no castling with a portal between the King and Rook", () => {
  const open = position({ e1: "wK", h1: "wR", e8: "bK" }, { castling: 1, portals: { 2: "a5" } });
  assert.ok(targets(open, "e1").includes("h1"));
  const shut = position({ e1: "wK", h1: "wR", e8: "bK" }, { castling: 1, portals: { 1: "a5", 2: "f1" } });
  assert.ok(!targets(shut, "e1").includes("h1"));
});

test("castling is the King's move onto its Rook, so a King's move to c8 through a portal is a plain move", () => {
  // Black's King on e8 steps onto the vermilion portal on f8, comes out of
  // b8 and takes the Rook on c8: an ordinary capture, though Black may
  // still castle queenside.
  const s = position({ a1: "wK", c8: "wR", a8: "bR", d8: "bQ", e8: "bK" },
    { turn: BLACK, castling: 8, portals: { 1: "b8", 2: "f8" } });
  const before = s.cells.slice();
  assert.ok(targets(s, "e8").includes("c8"));
  assert.deepEqual(s.cells, before, "listing the moves leaves the pieces alone");
  play(s, "e8-c8");
  const at = (x, n) => x.board.chess.types[x.cells[sq(x.board, n)] >> 1]?.key;
  assert.equal(at(s, "c8"), "K");
  assert.equal(at(s, "d8"), "Q");
  assert.equal(at(s, "a8"), "R");
  // Castling itself: the King onto the a8 Rook.
  const c = position({ a1: "wK", a8: "bR", e8: "bK" }, { turn: BLACK, castling: 8, portals: { 1: "h4", 2: "h5" } });
  assert.equal(game.moveText(c, [sq(c.board, "e8"), sq(c.board, "a8")]), "O-O-O");
  play(c, "e8-a8");
  assert.equal(name(c.board, c.royal[BLACK]), "c8");
  assert.equal(at(c, "d8"), "R");
  assert.equal(at(c, "a8"), undefined);
});

test("the swap is off by default", () => {
  const s = newGame(game, {});
  play(s, "e2-e4");
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("swapping makes White's opening Black's, and White moves next", () => {
  const s = newGame(game, { swap: "on" });
  play(s, "e2-e4");
  assert.ok(game.legalMoves(s).includes("swap"));
  game.applyMove(s, "swap");
  assert.equal(s.turn, WHITE);
  const at = (n) => s.cells[sq(s.board, n)];
  assert.equal(at("e5"), pieceCode(s.board.chess.byKey.P, BLACK));
  assert.equal(at("e7"), 0);
  assert.equal(at("e4"), 0);
  assert.equal(at("e2"), pieceCode(s.board.chess.byKey.P, WHITE));
  assert.equal(name(s.board, s.portals[BLACK]), "e7");
  assert.equal(s.portals[WHITE], -1);
  assert.equal(name(s.board, s.royal[WHITE]), "e1");
  assert.equal(s.castling, 15);
  // As after 1...e5 with Black moving first: White's d-pawn is pinned
  // (d2 would let the Queen through e7 and d2 to e1).
  assert.deepEqual(targets(s, "d2"), []);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("stalemate loses", () => {
  const s = position({ g1: "wK", f2: "wP", g2: "wP", h4: "wP", c5: "wQ", h5: "bP", a8: "bK" }, { portals: { 1: "e2", 2: "h7" } });
  play(s, "c5-b6");
  assert.equal(game.legalMoves(s).length, 0);
  assert.equal(s.winner, WHITE);
  assert.equal(s.reason, "stalemate");
});
