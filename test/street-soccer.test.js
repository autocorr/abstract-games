import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/street-soccer/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { YELLOW, RED, TEAM, REGULATION, EXTRA, turnMoves, endTurn } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const names = (s, move) => move.map((id) => s.board.cells[id].tags.name).join(" ");

// A position in play: Yellow's pieces (goalie first) and Red's by square
// name, the ball, and `turn` to move with `die`. Unlisted pieces go on the
// far corners of the outer ring, out of the way.
function position({ yellow, red, ball, turn = YELLOW, die = 1 }) {
  const s = newGame(game, {});
  const spare = ["a1", "h1", "a12", "h12", "a2", "h2", "a11", "h11"];
  const all = [...yellow, ...red];
  const free = spare.filter((n) => !all.includes(n));
  const place = (list) => [...list, ...Array(TEAM - list.length).fill(null)].map((n) => (n ? sq(s, n) : sq(s, free.shift())));
  s.occ.fill(0);
  [...place(yellow), ...place(red)].forEach((cell, i) => { s.pos[i] = cell; s.occ[cell] = i + 1; });
  s.ball = sq(s, ball);
  s.phase = "move";
  s.placed = 6;
  s.turn = turn;
  s.die = die;
  s.turns = 2;
  s.moves = turnMoves(s);
  return s;
}

const movesOf = (s) => s.moves.filter(Array.isArray).map((m) => names(s, m));
const ballDests = (s, from) => movesOf(s).filter((m) => m.startsWith(from + " ") && m.split(" ").length === 3).map((m) => m.split(" ")[2]);

test("setup: goalies and kick-off outfielders start in place; Yellow places three, then Red", () => {
  const s = newGame(game, {});
  const at = (n) => s.occ[sq(s, n)];
  assert.deepEqual(["d2", "d6", "e11", "e7"].map((n) => at(n)), [1, 2, TEAM + 1, TEAM + 2]);
  assert.equal(s.ball, sq(s, "d6"));
  assert.equal(game.toMove(s), YELLOW);
  // Not in the circle, in front of either goal, or in a goal.
  const first = movesOf(s);
  for (const n of ["d6", "e6", "d7", "e7", "d2", "e2", "d11", "e11", "d1", "e12"]) assert.ok(!first.includes(n), n);
  assert.ok(first.includes("c5") && first.includes("c9"));
  for (const n of ["c4", "c5"]) game.applyMove(s, [sq(s, n)]);
  // The last must go in Red's half.
  assert.ok(movesOf(s).every((n) => Number(n.slice(1)) >= 7));
  game.applyMove(s, [sq(s, "c9")]);
  assert.equal(game.toMove(s), RED);
  assert.ok(movesOf(s).includes("f9"));
});

test("setup: a player already in the opponent's half frees the others", () => {
  const s = newGame(game, {});
  for (const n of ["c9", "c4"]) game.applyMove(s, [sq(s, n)]);
  assert.ok(movesOf(s).includes("c5"));
});

test("setup: at most one outfielder in your own penalty area", () => {
  const s = newGame(game, {});
  game.applyMove(s, [sq(s, "d3")]);
  assert.ok(!movesOf(s).includes("e3"));
});

test("kick-off: Yellow kicks the difference of two dice from the circle, then Red rolls", () => {
  const s = newGame(game, {});
  for (const n of ["c4", "b5", "c8", "f9", "g8", "f4"]) game.applyMove(s, [sq(s, n)]);
  assert.equal(game.toMove(s), CHANCE);
  game.applyMove(s, "roll:3");
  game.applyMove(s, "roll:3");
  assert.equal(game.toMove(s), CHANCE, "doubles roll again");
  game.applyMove(s, "roll:5");
  game.applyMove(s, "roll:2");
  assert.equal(game.toMove(s), YELLOW, "Yellow kicks off whichever die is higher");
  assert.equal(s.face, 3, "the ball shows the difference");
  assert.equal(s.turns, 0, "the setup and the kick-off dice take no time");
  const kicks = movesOf(s);
  assert.ok(kicks.length && kicks.every((m) => m.startsWith("d6 ")));
  assert.ok(kicks.includes("d6 d9"), "three squares straight up");
  assert.ok(!kicks.some((m) => m.endsWith(" d12") || m.endsWith(" e12")), "no goal");
  game.applyMove(s, [sq(s, "d6"), sq(s, "d9")]);
  assert.equal(s.ball, sq(s, "d9"));
  assert.equal(s.turns, 1, "the kick-off is Yellow's first turn");
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), RED);
});

test("a move uses the whole roll and never crosses a square twice", () => {
  const s = position({ yellow: ["d2", "c5"], red: ["d11"], ball: "g10", die: 2 });
  const ends = movesOf(s).filter((m) => m.startsWith("c5 ")).map((m) => m.split(" ")[1]).sort();
  assert.deepEqual(ends, ["a5", "b4", "b6", "c3", "c7", "d4", "d6", "e5"]);
});

test("a kick goes the unused steps plus one, and may bend once", () => {
  // c5 reaches the ball on c6 in one step of a 3: the ball goes 3.
  const s = position({ yellow: ["d2", "c5"], red: ["d11"], ball: "c6", die: 3 });
  const dests = ballDests(s, "c5");
  assert.ok(dests.includes("c9"), "straight up 3");
  assert.ok(dests.includes("f9"), "diagonal 3");
  assert.ok(dests.includes("d9"), "one bend");
  assert.ok(!dests.includes("c8") && !dests.includes("c10"), "exactly 3");
  assert.ok(!dests.includes("e8"), "two bends");
});

test("a pass to a teammate adds a square; an opponent blocks the ball", () => {
  const s = position({ yellow: ["d2", "c5", "c7"], red: ["d11", "e6"], ball: "c6", die: 1 });
  // A 1: the ball goes 1; via c7 it goes on 1 more (c6 is now the kicker's).
  const dests = ballDests(s, "c5");
  assert.ok(dests.includes("b6") && dests.includes("c8") && dests.includes("b8"));
  assert.ok(!dests.includes("e6"), "Red's square");
  const t = position({ yellow: ["d2", "c5"], red: ["d11", "c8"], ball: "c6", die: 3 });
  assert.ok(!ballDests(t, "c5").includes("c9"), "cannot cross c8");
});

test("a goal only from the two squares in front of it", () => {
  const s = position({ yellow: ["d2", "d9"], red: ["a11"], ball: "d10", die: 2 });
  assert.ok(ballDests(s, "d9").includes("d12"), "d10 to d11 to the goal");
  // From c11 the ball may not enter d12 diagonally.
  const t = position({ yellow: ["d2", "c10"], red: ["a11"], ball: "c11", die: 1 });
  const dests = ballDests(t, "c10");
  assert.ok(dests.includes("b12") && !dests.includes("d12"));
  // Score: the goal ends the turn and Red restarts from its goalie.
  const m = s.moves.find((x) => x.length === 3 && names(s, x) === "d9 d10 d12");
  const before = game.clone(s);
  const info = game.applyMove(s, m);
  assert.equal(describeMove(game, before, m, info), "d9–d10, goal 1–0");
  assert.deepEqual(s.goals.slice(1), [1, 0]);
  assert.equal(game.toMove(s), RED);
  assert.deepEqual(movesOf(s).sort(), ["d11", "e11"]);
  game.applyMove(s, [sq(s, "e11")]);
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(game.chances(s).map((c) => c.move), ["roll:2", "roll:3", "roll:4", "roll:5", "roll:6"]);
  game.applyMove(s, "roll:2");
  assert.ok(movesOf(s).every((x) => x.startsWith("e11 ")));
});

test("only the goalie may stop in front of its goal; a kicker there shifts", () => {
  const t = position({ yellow: ["e2", "d4"], red: ["d11"], ball: "h8", die: 2 });
  assert.ok(!movesOf(t).includes("d4 d2"), "d2 is Yellow's goalie's");
  // Red's forward kicks from d2 and shifts to d3.
  const u = position({ yellow: ["e2", "a3"], red: ["d11", "d4"], ball: "d2", turn: RED, die: 4 });
  const m = u.moves.find((x) => x.length === 3 && names(u, x) === "d4 d2 g5");
  assert.ok(m);
  const info = game.applyMove(u, m);
  assert.equal(u.board.cells[info.shift].tags.name, "d3");
  assert.equal(u.occ[sq(u, "d2")], 0);
});

test("you may not wall the ball in against fewer than three edges", () => {
  // The ball in the corner a1 with Yellow on b1: moving to a2 shuts it in.
  const s = position({ yellow: ["d2", "b1", "a4"], red: ["d11"], ball: "a1", die: 2 });
  assert.ok(!movesOf(s).includes("a4 a2"));
  assert.ok(movesOf(s).includes("a4 b3"));
});

test("25 minutes, then up to 10 of sudden death; the last scorer wins a tie", () => {
  const s = position({ yellow: ["d2"], red: ["d11"], ball: "d6" });
  s.turns = REGULATION - 1;
  s.goals = [0, 1, 1];
  s.turn = RED;
  endTurn(s, false);
  assert.ok(!s.over, "a tie goes to extra time");
  s.lastScorer = RED;
  s.turns = REGULATION + EXTRA - 1;
  endTurn(s, false);
  assert.ok(s.over);
  assert.equal(s.winner, RED);
  const t = position({ yellow: ["d2"], red: ["d11"], ball: "d6" });
  t.turns = REGULATION + 3;
  t.turn = YELLOW;
  endTurn(t, true);
  assert.ok(t.over);
  assert.equal(t.winner, YELLOW, "a golden goal");
});

test("a player boxed in has no move", () => {
  const s = position({ yellow: ["d2"], red: ["d11", "c2", "e2", "d3"], ball: "a6", die: 1 });
  assert.ok(!s.moves.some((m) => m[0] === sq(s, "d2")));
});
