import { test } from "node:test";
import assert from "node:assert/strict";
import game, { evaluate } from "../games/chennis/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, typeOf, ownerOf, findRoyals, handCount, dropSlot, WHITE, BLACK } from "../common/chess/rules.js";
import { PROMOTE } from "../common/chess/game.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const keys = (s, moves) => moves.map((m) => (Array.isArray(m) ? m.map((id) => (id < s.board.size ? name(s.board, id) : "@")).join("-") : m)).sort();
const keyAt = (s, at) => s.board.chess.types[typeOf(s.cells[sq(s.board, at)])].key;
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, m.includes("-") ? m.split("-").map((n) => sq(s.board, n)) : m); };
const movesFrom = (s, at) => keys(s, game.legalMoves(s).filter((m) => Array.isArray(m) && m[0] === sq(s.board, at)));
const held = (s, player, key) => handCount(s, player, s.board.chess.byKey[key]);
const slot = (s, player, key) => dropSlot(s, player, s.board.chess.byKey[key]);

// A custom position: { e1: "wK", d7: "bR", ... }, `turn` to move, and
// hands { w: { P: 1 }, b: { ... } }.
function position(pieces, { turn = WHITE, hand = {} } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.hand.fill(0);
  for (const [side, counts] of Object.entries(hand)) {
    for (const [key, n] of Object.entries(counts)) {
      s.hand[slot(s, side === "w" ? WHITE : BLACK, key) - s.board.size] = n;
    }
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  return game.refresh(s);
}

test("the starting position is pychess-variants' and Black's is White's turned half round", () => {
  const s = newGame(game, {});
  const at = (n) => {
    const x = s.cells[sq(s.board, n)];
    return x ? (ownerOf(x) === WHITE ? "w" : "b") + s.board.chess.types[typeOf(x)].key : "";
  };
  assert.deepEqual(["d1", "e1", "f1", "d2", "f2"].map(at), ["wM", "wK", "wF", "wS", "wP"]);
  assert.deepEqual(["d7", "c7", "b7", "d6", "b6"].map(at), ["bM", "bK", "bF", "bS", "bP"]);
  assert.equal(s.cells.filter((x) => x).length, 10);
});

test("every piece but the King turns over each time it moves", () => {
  const s = newGame(game, {});
  play(s, "f2-f3");
  assert.equal(keyAt(s, "f3"), "R");
  play(s, "d6-d5", "f3-f7");   // the Rook back to a Pawn
  assert.equal(keyAt(s, "f7"), "P");
  play(s, "c7-c6");
  assert.equal(keyAt(s, "c6"), "K");
  assert.deepEqual(movesFrom(s, "f7"), []);   // a Pawn on its last rank is stuck
});

test("the faces move as Fairy-Stockfish's pieces do", () => {
  // Soldier: forward and sideways; Ferz: diagonally; Mayor: as a King.
  const s = position({ d3: "wS", b2: "wF", f2: "wM", e1: "wK", c7: "bK" });
  assert.deepEqual(movesFrom(s, "d3"), ["d3-c3", "d3-d4", "d3-e3"]);
  assert.deepEqual(movesFrom(s, "b2"), ["b2-a1", "b2-a3", "b2-c1", "b2-c3"]);
  assert.equal(movesFrom(s, "f2").length, 7);   // e1 is the King's
  // Black's Soldier moves down the board, and Black's Pawn captures down.
  const b = position({ d5: "bS", b5: "bP", a4: "wF", c4: "wF", e1: "wK", c7: "bK" }, { turn: BLACK });
  assert.deepEqual(movesFrom(b, "d5"), ["d5-c5", "d5-d4", "d5-e5"]);
  assert.deepEqual(movesFrom(b, "b5"), ["b5-a4", "b5-b4", "b5-c4"]);
});

test("a Cannon moves as a Rook and captures by hopping one piece", () => {
  const s = position({ a1: "wC", a3: "wF", a5: "bF", a6: "bF", c2: "wK", c7: "bK" });
  const moves = movesFrom(s, "a1");
  assert.ok(moves.includes("a1-a2") && moves.includes("a1-g1"));
  assert.ok(moves.includes("a1-a5"), "hops a3 to take a5");
  assert.ok(!moves.includes("a1-a4") && !moves.includes("a1-a6"));
  play(s, "a1-a5");
  assert.equal(keyAt(s, "a5"), "F");
});

test("a capture goes to the capturer's hand as its pair, dropped with either face up", () => {
  const s = position({ c3: "wM", d4: "bR", e1: "wK", c7: "bK" });
  play(s, "c3-d4");
  assert.equal(held(s, WHITE, "P"), 1);
  play(s, "c7-d7");
  const drops = game.legalMoves(s).filter((m) => m[0] === slot(s, WHITE, "P"));
  assert.equal(drops.length, 49 - 3, "any empty square, the last rank too");
  const drop = [slot(s, WHITE, "P"), sq(s.board, "c7")];
  assert.equal(game.moveText(s, drop), "P/R@c7");
  game.applyMove(s, drop);
  assert.deepEqual(game.legalMoves(s), [PROMOTE + "P", PROMOTE + "R"]);
  assert.equal(game.moveLabel(s, PROMOTE + "R"), "Drop as Rook");
  assert.equal(game.moveText(s, PROMOTE + "R"), "=R+");
  game.applyMove(s, PROMOTE + "R");
  assert.equal(keyAt(s, "c7"), "R");
  assert.equal(held(s, WHITE, "P"), 0);
  assert.equal(s.turn, BLACK);
});

test("a piece reaching its last rank does not promote", () => {
  const s = position({ c6: "wS", e1: "wK", e5: "bK" });
  play(s, "c6-c7");
  assert.equal(keyAt(s, "c7"), "B");
  assert.equal(s.turn, BLACK);
});

test("a King stays in its own court: files b-f, ranks 1-4 or 4-7", () => {
  const s = position({ b1: "wK", f4: "bK" });
  assert.deepEqual(movesFrom(s, "b1"), ["b1-b2", "b1-c1", "b1-c2"]);
  const b = position({ b1: "wK", f4: "bK" }, { turn: BLACK });
  assert.deepEqual(movesFrom(b, "f4"), ["f4-e4", "f4-e5", "f4-f5"]);   // e3, f3: White's court; g: sideline
});

test("a King attacks only its own court, so it checks the other on the net from below", () => {
  // White's King on d3 attacks d4 (in White's court), so Black's King on
  // d4 is in check; Black's King does not attack d3 (not in Black's court).
  const s = position({ c2: "wK", d4: "bK" });
  assert.ok(movesFrom(s, "c2").includes("c2-d3"));
  play(s, "c2-d3");
  assert.match(game.turnHint(s), /Check!/);
  // Black may not step to c4 or e4 either (attacked from d3), only up.
  assert.deepEqual(movesFrom(s, "d4"), ["d4-c5", "d4-d5", "d4-e5"]);
  // A Rook on the sideline is safe from the King beside it.
  const r = position({ b2: "wK", a2: "bR", f7: "bK" });
  assert.ok(!movesFrom(r, "b2").includes("b2-a2"));
});

test("checkmate wins, and so does stalemate", () => {
  // Black's King on b7, boxed in by White's Rooks.
  const mate = position({ c1: "wK", a6: "wR", g7: "wR", b7: "bK" }, { turn: BLACK });
  assert.equal(game.outcome(mate).winner, WHITE);
  assert.equal(mate.reason, "checkmate");
  const stale = position({ c1: "wK", a6: "wR", g3: "wB", b7: "bK" }, { turn: BLACK });
  assert.equal(game.outcome(stale).winner, WHITE);
  assert.equal(stale.reason, "stalemate");
});

test("50 moves each without a capture or drop draw; a drop resets the count", () => {
  const s = position({ c2: "wK", e6: "bK", a1: "wR" }, { hand: { b: { F: 1 } } });
  s.clock = 98;
  play(s, "a1-a2");
  assert.equal(s.winner, null);
  game.applyMove(s, [slot(s, BLACK, "F"), sq(s.board, "g7")]);
  game.applyMove(s, PROMOTE + "F");
  assert.equal(s.clock, 0);
  s.clock = 99;
  play(s, "c2-c3");
  assert.equal(game.outcome(s).winner, 0);
  assert.equal(s.reason, "fifty");
});

test("the AI's evaluation: a King by the sideline or net is weaker, more so against a full hand", () => {
  const ev = (pieces, hand = {}) => evaluate(position(pieces, { hand }), WHITE);
  const safe = ev({ d2: "wK", d6: "bK" }), side = ev({ b2: "wK", d6: "bK" }), net = ev({ d4: "wK", d6: "bK" });
  assert.ok(safe > side && safe > net);
  const handB = { b: { M: 2 } };
  assert.ok(ev({ d2: "wK", d6: "bK" }, handB) - ev({ b2: "wK", d6: "bK" }, handB) > safe - side);
  // A piece in hand is worth more than the same piece on the board.
  assert.ok(ev({ d2: "wK", d6: "bK" }, { w: { P: 1 } }) > ev({ d2: "wK", d6: "bK", a1: "wP" }));
});
