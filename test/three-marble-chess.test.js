import { test } from "node:test";
import assert from "node:assert/strict";
import game, { captureChance, colourOf } from "../games/three-marble-chess/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, typeOf, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const mv = (s, m) => m.split("-").map((n) => sq(s, n));
const targets = (s, from) => game.legalMoves(s).filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();

// A custom position with `turn` to draw; `left` marbles are in the bag.
function position(pieces, { turn = WHITE, left = "RYB" } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.royal = [-1, -1, -1];
  s.castling = 0;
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

test("the first turn opens with a draw of one of three marbles", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(game.chances(s).map((o) => [o.move, o.p]), [["draw:R", 1 / 3], ["draw:Y", 1 / 3], ["draw:B", 1 / 3]]);
  const count = (draw) => {
    const t = newGame(game, {});
    game.applyMove(t, draw);
    return game.legalMoves(t).length;
  };
  assert.equal(count("draw:R"), 16);        // Pawns only
  assert.equal(count("draw:B"), 16);
  assert.equal(count("draw:Y"), 16 + 12);   // and the back rank's Knight jumps
});

test("the marble sets how Hybrids move; Pawns and Kings are unaffected", () => {
  const at = { a1: "wK", h8: "bK", d4: "wH", g2: "wP" };
  const after = (draw) => {
    const s = position(at);
    game.applyMove(s, draw);
    assert.deepEqual(targets(s, "a1"), ["a2", "b1", "b2"]);
    assert.deepEqual(targets(s, "g2"), ["g3", "g4"]);
    return targets(s, "d4");
  };
  assert.equal(after("draw:R").length, 14);
  assert.deepEqual(after("draw:Y"), ["b3", "b5", "c2", "c6", "e2", "e6", "f3", "f5"]);
  const bishop = after("draw:B");
  assert.ok(bishop.includes("h8") && bishop.includes("g1") && bishop.includes("b2"));
  assert.equal(bishop.length, 12);
  assert.deepEqual([colourOf(0, 3), colourOf(-1, 2), colourOf(2, -2)], ["R", "Y", "B"]);
});

test("the bag is shared, and refilled only once it is empty", () => {
  const s = newGame(game, {});
  const turn = (draw, move) => {
    assert.ok(game.legalMoves(s).includes(draw));
    game.applyMove(s, draw);
    game.applyMove(s, mv(s, move));
  };
  turn("draw:R", "e2-e4");
  assert.deepEqual(game.legalMoves(s), ["draw:Y", "draw:B"]);
  turn("draw:B", "e7-e5");
  assert.deepEqual(game.chances(s), [{ move: "draw:Y", p: 1 }]);
  turn("draw:Y", "g1-f3");
  assert.equal(game.legalMoves(s).length, 3);
  assert.deepEqual(s.bag.drawn, ["R", "B", "Y"]);   // in view until the next draw
  turn("draw:Y", "b8-c6");
  assert.deepEqual(s.bag, { counts: { R: 1, Y: 0, B: 1 }, drawn: ["Y"] });
});

test("the King may be left attacked, and capturing it wins", () => {
  const s = position({ e1: "wK", a2: "wP", e8: "bK", e5: "bH" }, { left: "YB" });
  game.applyMove(s, "draw:Y");
  game.applyMove(s, mv(s, "e1-d1"));   // off the file, onto no bishop line
  assert.equal(s.winner, null);
  const t = position({ e1: "wK", a2: "wP", e8: "bK", e5: "bH" }, { left: "Y" });
  game.applyMove(t, "draw:Y");
  assert.equal(captureChance(t, t.royal[WHITE], BLACK), 1 / 3);
  assert.ok(game.markers(t).some((m) => m.kind === "check"));
  assert.match(game.turnHint(t), /captured on 33% of draws/);
  game.applyMove(t, mv(t, "a2-a3"));
  game.applyMove(t, "draw:R");
  game.applyMove(t, mv(t, "e5-e1"));
  assert.deepEqual(game.outcome(t), { winner: BLACK });
  assert.equal(t.reason, "royal");
  assert.deepEqual(game.outcomeLines(t), ["White's King was captured."]);
});

test("the danger to a King counts only the marbles left, and is certain from a Pawn", () => {
  const s = position({ e1: "wK", e8: "bK", e5: "bH" }, { left: "YB" });
  game.applyMove(s, "draw:Y");
  assert.equal(captureChance(s, s.royal[WHITE], BLACK), 0);   // only blue is left
  const t = position({ e1: "wK", e8: "bK", d2: "bP" });
  game.applyMove(t, "draw:R");
  assert.equal(captureChance(t, t.royal[WHITE], BLACK), 1);
});

test("castling is open on every draw, even through attack", () => {
  for (const draw of ["draw:R", "draw:Y", "draw:B"]) {
    const s = position({ e1: "wK", h1: "wH", a1: "wH", e8: "bK", f8: "bH" });
    s.castling = 3;
    game.applyMove(s, draw);
    assert.ok(targets(s, "e1").includes("g1") && targets(s, "e1").includes("c1"));
    game.applyMove(s, mv(s, "e1-g1"));
    assert.ok(s.cells[sq(s, "f1")] && !s.cells[sq(s, "h1")]);
  }
});

test("a Pawn promotes to a Hybrid as part of its move", () => {
  const s = position({ e1: "wK", h8: "bK", b7: "wP" });
  game.applyMove(s, "draw:R");
  const move = mv(s, "b7-b8");
  assert.equal(game.moveText(s, move), "b8=H");
  game.applyMove(s, move);
  assert.equal(typeOf(s.cells[sq(s, "b8")]), s.board.chess.byKey.H);
  assert.equal(game.currentPlayer(s), BLACK);
});

test("no legal move after the draw is a draw", () => {
  const s = position({ a8: "wK", a7: "wP", b7: "wP", b8: "wP", h1: "bK" });
  game.applyMove(s, "draw:R");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.deepEqual(game.outcomeLines(s), ["No legal move."]);
});

test("winChance is a probability, 1 when the King is there to take, and the AI takes it", () => {
  const pieces = { e1: "wK", e8: "bK", e4: "wH", a7: "bH", b7: "bH" };
  const s = position(pieces, { left: "R" });
  assert.equal(game.winChance(s), 1);
  game.applyMove(s, "draw:R");
  assert.deepEqual(mcts(game, s, { iterations: 400, timeMs: Infinity, rng: seededRng(1) }), mv(s, "e4-e8"));
  const t = position(pieces, { turn: BLACK, left: "R" });
  const p = game.winChance(t);
  assert.ok(p > 0 && p < 1);
});
