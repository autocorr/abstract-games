import { test } from "node:test";
import assert from "node:assert/strict";
import game, { colourOf } from "../games/three-marble-chess/game.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, typeOf, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const mv = (s, m) => m.split("-").map((n) => sq(s, n));
const targets = (s, from) => game.legalMoves(s).filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const checked = (s) => game.markers(s).some((m) => m.kind === "check");

// A custom position with `turn` to take one of the marbles `left`.
function position(pieces, { turn = WHITE, left = "RYB", castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.royal = [-1, -1, -1];
  s.castling = castling;
  for (const [at, code] of Object.entries(pieces)) {
    const player = code[0] === "w" ? WHITE : BLACK, key = code[1];
    s.cells[sq(s, at)] = pieceCode(s.board.chess.byKey[key], player);
    if (key === "K") s.royal[player] = sq(s, at);
  }
  s.bag = {
    counts: Object.fromEntries([..."RYB"].map((c) => [c, left.includes(c) ? 1 : 0])),
    drawn: [..."RYB"].filter((c) => !left.includes(c)),
  };
  s.turn = turn;
  return game.refresh(s);
}

test("a turn is the mover's choice of marble, then a move", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), WHITE);   // not chance
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:Y", "take:B"]);
  assert.equal(game.moveLabel(s, "take:Y"), "Yellow: Knights");
  const count = (take) => {
    const t = newGame(game, {});
    game.applyMove(t, take);
    assert.equal(game.toMove(t), WHITE);
    return game.legalMoves(t).length;
  };
  assert.equal(count("take:R"), 16);        // Pawns only
  assert.equal(count("take:B"), 16);
  assert.equal(count("take:Y"), 16 + 12);   // and the back rank's Knight jumps
});

test("the marble sets how Hybrids move; Pawns and Kings are unaffected", () => {
  const at = { a1: "wK", h7: "bK", d4: "wH", g2: "wP" };
  const after = (take) => {
    const s = position(at);
    game.applyMove(s, take);
    assert.deepEqual(targets(s, "a1"), ["a2", "b1", "b2"]);
    assert.deepEqual(targets(s, "g2"), ["g3", "g4"]);
    return targets(s, "d4");
  };
  assert.equal(after("take:R").length, 14);
  assert.deepEqual(after("take:Y"), ["b3", "b5", "c2", "c6", "e2", "e6", "f3", "f5"]);
  assert.equal(after("take:B").length, 12);   // not a1, the King's square
  assert.deepEqual([colourOf(0, 3), colourOf(-1, 2), colourOf(2, -2)], ["R", "Y", "B"]);
});

test("taken marbles stay out; the last is taken without a choice, then the bag refills", () => {
  const s = newGame(game, {});
  game.applyMove(s, "take:R");
  game.applyMove(s, mv(s, "e2-e4"));
  assert.deepEqual(game.legalMoves(s), ["take:Y", "take:B"]);
  game.applyMove(s, "take:B");
  game.applyMove(s, mv(s, "e7-e6"));
  assert.equal(s.phase, "move");   // White has yellow already
  assert.equal(s.colour, "Y");
  assert.equal(game.moveText(s, mv(s, "g1-f3")), "took yellow · Hf3");
  game.applyMove(s, mv(s, "g1-f3"));
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:Y", "take:B"]);
  game.applyMove(s, "take:Y");
  game.applyMove(s, mv(s, "b8-c6"));
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:B"]);
});

test("a check may be answered by taking the marble it needs", () => {
  // Black's Hybrid attacks e1 along the file: only red captures.
  const s = position({ e1: "wK", a2: "wP", h8: "bK", e5: "bH" }, { left: "RY" });
  assert.ok(checked(s));
  const red = game.clone(s);
  game.applyMove(red, "take:R");
  assert.ok(!checked(red));
  assert.deepEqual(targets(red, "a2"), ["a3", "a4"]);   // red is gone, so any safe move
  const yellow = game.clone(s);
  game.applyMove(yellow, "take:Y");
  assert.ok(checked(yellow));
  assert.deepEqual(targets(yellow, "a2"), []);
  assert.deepEqual(targets(yellow, "e1"), ["d1", "d2", "f1", "f2"]);
});

test("taking the last marble leaves the opponent all three", () => {
  const s = position({ e1: "wK", a2: "wP", h8: "bK", e5: "bH" }, { left: "R" });
  assert.ok(checked(s));
  assert.deepEqual(targets(s, "a2"), []);
  // The squares off all the Hybrid's Rook, Knight and Bishop lines.
  assert.deepEqual(targets(s, "e1"), ["d1", "d2", "f1", "f2"]);
});

test("checkmate needs every marble to fail, and ends the game at once", () => {
  // Boxed in on h1 by its own Pawns, with the back rank open.
  const pieces = { h1: "wK", g2: "wP", h2: "wP", g8: "bK", a5: "bH", b8: "bH" };
  const s = position(pieces, { turn: BLACK, left: "RY" });
  game.applyMove(s, "take:R");
  const quiet = game.clone(s);
  game.applyMove(quiet, mv(quiet, "a5-a1"));   // yellow is forced on White, then all return
  assert.equal(quiet.reason, "checkmate");
  assert.deepEqual(game.outcome(quiet), { winner: BLACK });
  assert.equal(game.moveText(s, mv(s, "a5-a1")), "Ha1#");
  // With all three in the bag, White takes red and is safe.
  const t = position({ ...pieces, a5: "bK", g8: "bP", a1: "bH" });
  assert.ok(checked(t));
  assert.equal(t.winner, null);
  assert.deepEqual(game.legalMoves(t), ["take:R"]);
});

test("castling is open on every marble, but not out of or through attack", () => {
  const kings = { e1: "wK", h1: "wH", a1: "wH", a8: "bK" };
  for (const take of ["take:Y", "take:B"]) {
    const s = position(kings, { castling: 3 });
    game.applyMove(s, take);
    assert.ok(targets(s, "e1").includes("g1") && targets(s, "e1").includes("c1"));
    game.applyMove(s, mv(s, "e1-g1"));
    assert.ok(s.cells[sq(s, "f1")] && !s.cells[sq(s, "h1")]);
  }
  const s = position({ ...kings, f8: "bH" }, { castling: 3 });
  const red = game.clone(s);
  game.applyMove(red, "take:R");   // f1 is attacked only by red
  assert.ok(targets(red, "e1").includes("g1"));
  game.applyMove(s, "take:Y");
  assert.ok(!targets(s, "e1").includes("g1") && targets(s, "e1").includes("c1"));
});

test("en passant is tested for the King's safety with the captured Pawn gone", () => {
  const s = position({ a5: "wK", e5: "wP", h5: "bH", h8: "bK", d7: "bP" }, { turn: BLACK });
  game.applyMove(s, "take:B");
  game.applyMove(s, mv(s, "d7-d5"));
  const yellow = game.clone(s);
  game.applyMove(yellow, "take:Y");   // red left: the rank would open
  assert.ok(!targets(yellow, "e5").includes("d6"));
  game.applyMove(s, "take:R");
  assert.ok(targets(s, "e5").includes("d6"));
  game.applyMove(s, mv(s, "e5-d6"));
  assert.equal(s.cells[sq(s, "d5")], 0);
});

test("a Pawn promotes to a Hybrid as part of its move", () => {
  const s = position({ e1: "wK", h7: "bK", b7: "wP" });
  game.applyMove(s, "take:R");
  const move = mv(s, "b7-b8");
  assert.match(game.moveText(s, move), /^b8=H/);
  game.applyMove(s, move);
  assert.equal(typeOf(s.cells[sq(s, "b8")]), s.board.chess.byKey.H);
  assert.equal(game.currentPlayer(s), BLACK);
});

test("stalemate draws, and so does a third repetition with the same bag", () => {
  const stale = position({ a8: "wK", a7: "wP", b7: "wP", b8: "wP", h1: "bK" });
  assert.deepEqual(game.outcome(stale), { winner: 0 });
  assert.equal(stale.reason, "stalemate");
  const s = position({ a1: "wK", h8: "bK", a2: "wP", h7: "bP" });
  let turns = 0;
  while (s.winner === null) {
    if (s.phase === "draw") game.applyMove(s, game.legalMoves(s)[0]);
    const k = s.royal[s.turn];
    game.applyMove(s, s.turn === WHITE ? mv(s, name(s, k) === "a1" ? "a1-b1" : "b1-a1") : mv(s, name(s, k) === "h8" ? "h8-g8" : "g8-h8"));
    turns++;
  }
  assert.equal(s.reason, "repetition");
  assert.equal(turns, 24);   // the Kings repeat every 4 turns, the bag every 3
});

test("the AI finds a mate through the choice of marble", () => {
  const s = position({ h1: "wK", g2: "wP", h2: "wP", g8: "bK", a5: "bH", b7: "bP" }, { turn: BLACK, left: "RY" });
  const search = () => mcts(game, s, { iterations: 300, timeMs: Infinity, rng: seededRng(1) });
  assert.equal(search(), "take:R");
  game.applyMove(s, "take:R");
  game.applyMove(s, search());
  assert.equal(s.reason, "checkmate");
});
