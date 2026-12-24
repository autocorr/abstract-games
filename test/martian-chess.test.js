import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/martian-chess/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { seededRng } from "../common/rng.js";

const { RED, BLUE } = internals;
const TYPES = { P: 1, D: 2, Q: 3 };

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const at = (s, n) => s.cells[sq(s, n)];
const targets = (s, from) => game.legalMoves(s).filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();

// A position from pieces such as "Qa1".
function position(pieces, { turn = RED, red = 0, blue = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const p of pieces.split(" ")) s.cells[sq(s, p.slice(1))] = TYPES[p[0]];
  s.turn = turn;
  s.scores = [0, red, blue];
  s.seen = [];
  return s;
}

// Play a move that must be legal; returns its log text.
function play(s, from, to) {
  assert.ok(targets(s, from).includes(to), `${from}-${to} is legal`);
  const move = [sq(s, from), sq(s, to)];
  const log = describeMove(game, s, move, null);
  game.applyMove(s, move);
  return log;
}

test("setup: nine pieces each in opposite corners", () => {
  const s = newGame(game, {});
  const row = (r) => [...s.cells.slice((r - 1) * 4, r * 4)].map((v) => ".PDQ"[v]).join("");
  assert.deepEqual([8, 7, 6, 5, 4, 3, 2, 1].map(row),
    ["QQD.", "QDP.", "DPP.", "....", "....", ".PPD", ".PDQ", ".DQQ"]);
  assert.equal(game.toMove(s), RED);
});

test("Pawns step diagonally, Drones go one or two orthogonally, Queens any distance", () => {
  assert.deepEqual(targets(position("Pb2 Pa8"), "b2"), ["a1", "a3", "c1", "c3"]);
  assert.deepEqual(targets(position("Db3 Pa8"), "b3"), ["a3", "b1", "b2", "b4", "b5", "c3", "d3"]);
  assert.deepEqual(targets(position("Qa1 Pd8"), "a1"),
    ["a2", "a3", "a4", "a5", "a6", "a7", "a8", "b1", "b2", "c1", "c3", "d1", "d4"]);
});

test("no jumping, over either side's pieces; own pieces block", () => {
  assert.deepEqual(targets(position("Db4 Qb3 Pb5 Pa4 Qc4"), "b4"), ["b5"]);
  const s = position("Qa1 Pa3 Pb2 Pb1 Qd8");
  assert.deepEqual(targets(s, "a1"), ["a2"]);
});

test("you move only the pieces in your half, and a piece that crosses changes hands", () => {
  const s = position("Qa4 Pd1 Pd8");
  assert.ok(game.legalMoves(s).every((m) => m[0] < 16));
  play(s, "a4", "a6");
  assert.ok(targets(s, "a6").includes("a7"));
  assert.ok(game.legalMoves(s).every((m) => m[0] >= 16));
});

test("captures score the piece's points for the mover", () => {
  const s = position("Pb4 Pa1 Qc5 Dd8 Pa8");
  assert.equal(play(s, "b4", "c5"), "b4×c5 (Queen)");
  assert.deepEqual(s.scores, [0, 3, 0]);
  assert.equal(at(s, "c5"), TYPES.P);
  const t = position("Qa4 Pa1 Da6 Pd8");
  play(t, "a4", "a6");
  assert.deepEqual(t.scores, [0, 2, 0]);
});

test("a Drone and a Pawn merge into a Queen, either way, only with no Queen", () => {
  for (const [from, to, pieces] of [["b2", "b3", "Db2 Pb3 Pd8"], ["b2", "c3", "Pb2 Dc3 Pd8"]]) {
    const s = position(pieces);
    assert.equal(play(s, from, to), `${from}+${to} (Queen)`);
    assert.equal(at(s, to), TYPES.Q);
    assert.equal(at(s, from), 0);
    assert.deepEqual(s.scores, [0, 0, 0]);
  }
  assert.ok(!targets(position("Db2 Pb3 Qa1 Pd8"), "b2").includes("b3"));
  assert.ok(targets(position("Db2 Pb3 Qd8"), "b2").includes("b3"), "the opponent's Queen does not matter");
});

test("two Pawns merge into a Drone only with no Drone; larger merges are illegal", () => {
  const s = position("Pb2 Pc3 Qa1 Pd8");
  assert.equal(play(s, "b2", "c3"), "b2+c3 (Drone)");
  assert.equal(at(s, "c3"), TYPES.D);
  assert.ok(!targets(position("Pb2 Pc3 Dd1 Pd8"), "b2").includes("c3"));
  assert.ok(!targets(position("Db2 Db3 Pd8"), "b2").includes("b3"));
});

test("a piece may not go straight back over the canal, but may a turn later", () => {
  const s = position("Qa4 Pd1 Qd8");
  play(s, "a4", "a5");
  assert.ok(!targets(s, "a5").includes("a4"));
  assert.ok(targets(s, "a5").includes("a3"), "only the square it came from is barred");
  play(s, "d8", "d7");
  play(s, "d1", "c2");
  assert.ok(targets(s, "a5").includes("a4"));
});

test("moving your last piece over the canal ends the game; the higher score wins", () => {
  const s = position("Pb4 Pd8", { red: 1, blue: 5 });
  play(s, "b4", "a5");
  assert.deepEqual(game.outcome(s), { winner: BLUE });
  assert.deepEqual(game.legalMoves(s), []);
  assert.equal(s.reason, "empty");
  const t = position("Pb4 Qc5", { red: 1, blue: 3 });   // the last capture counts
  play(t, "b4", "c5");
  assert.deepEqual(game.outcome(t), { winner: RED });
});

test("on a tie the player who made the last move wins", () => {
  const s = position("Pa1 Pb5", { turn: BLUE, red: 4, blue: 4 });
  play(s, "b5", "a4");
  assert.deepEqual(game.outcome(s), { winner: BLUE });
});

test("a third repetition ends the game on points, or in a draw", () => {
  for (const [red, winner] of [[2, RED], [0, 0]]) {
    const s = position("Qa1 Qd8", { red });
    const cycle = [["a1", "b1"], ["d8", "c8"], ["b1", "a1"], ["c8", "d8"]];
    for (let i = 0; i < 9; i++) {
      assert.equal(game.outcome(s), null);
      play(s, ...cycle[i % 4]);
    }
    assert.equal(s.reason, "repeated");
    assert.deepEqual(game.outcome(s), { winner });
  }
});

test("the player to move always has a move, and points and pieces add up", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 200; g++) {
    const s = newGame(game, {});
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      assert.ok(moves.length);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
      // Merging keeps the points, so they only pass from the board to scores.
      assert.equal(s.cells.reduce((a, v) => a + v, 0) + s.scores[RED] + s.scores[BLUE], 36);
    }
  }
});

test("the AI ends a game it leads, and not one it trails", () => {
  const s = position("Pb4 Qd8 Qa8", { red: 5, blue: 2 });
  game.applyMove(s, alphaBeta(game, s, { maxDepth: 2, rng: seededRng(1) }));
  assert.deepEqual(game.outcome(s), { winner: RED });
  const t = position("Pb4 Qd8 Qa8", { red: 2, blue: 5 });
  game.applyMove(t, alphaBeta(game, t, { maxDepth: 2, rng: seededRng(1) }));
  assert.equal(game.outcome(t), null);
});
