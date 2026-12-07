import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/street-soccer/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { BLUE, VERMILION, TEAM, REGULATION, EXTRA, turnMoves, endTurn } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const names = (s, move) => move.map((id) => s.board.cells[id].tags.name).join(" ");

// A position in play: Blue's pieces (goalie first) and Vermilion's by square
// name, the ball, and `turn` to move with `die`. Unlisted pieces go on the
// far corners of the outer ring, out of the way.
function position({ blue, vermilion, ball, turn = BLUE, die = 1 }) {
  const s = newGame(game, {});
  const spare = ["a1", "h1", "a12", "h12", "a2", "h2", "a11", "h11"];
  const all = [...blue, ...vermilion];
  const free = spare.filter((n) => !all.includes(n));
  const place = (list) => [...list, ...Array(TEAM - list.length).fill(null)].map((n) => (n ? sq(s, n) : sq(s, free.shift())));
  s.occ.fill(0);
  [...place(blue), ...place(vermilion)].forEach((cell, i) => { s.pos[i] = cell; s.occ[cell] = i + 1; });
  s.ball = sq(s, ball);
  s.phase = "move";
  s.placed = 2 * TEAM;
  s.turn = turn;
  s.die = die;
  s.turns = 2;
  s.moves = turnMoves(s);
  return s;
}

const movesOf = (s) => s.moves.filter(Array.isArray).map((m) => names(s, m));
const ballDests = (s, from) => movesOf(s).filter((m) => m.startsWith(from + " ") && m.split(" ").length === 3).map((m) => m.split(" ")[2]);

test("setup: Blue places five, goalie first, then Vermilion", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), BLUE);
  assert.deepEqual(movesOf(s).sort(), ["d2", "e2"]);
  for (const n of ["d2", "d6", "c4"]) game.applyMove(s, [sq(s, n)]);
  // Still needed: one in Vermilion's half; the goal mouths and Vermilion's half of
  // the circle stay closed.
  const third = movesOf(s);
  assert.ok(third.includes("c9") && third.includes("c5"));
  assert.ok(!third.includes("d7") && !third.includes("e2") && !third.includes("d11"));
  game.applyMove(s, [sq(s, "c5")]);
  const last = movesOf(s);
  assert.ok(last.every((n) => Number(n.slice(1)) >= 7), "the last must go in Vermilion's half");
  game.applyMove(s, [sq(s, "c9")]);
  assert.equal(game.toMove(s), VERMILION);
  assert.deepEqual(movesOf(s).sort(), ["d11", "e11"]);
});

test("setup: an outfielder is needed on your own half of the circle", () => {
  const s = newGame(game, {});
  for (const n of ["e2", "b4", "c10", "g9"]) game.applyMove(s, [sq(s, n)]);
  assert.deepEqual(movesOf(s).sort(), ["d6", "e6"]);
});

test("setup: at most one outfielder in your own penalty area", () => {
  const s = newGame(game, {});
  for (const n of ["d2", "d3"]) game.applyMove(s, [sq(s, n)]);
  assert.ok(!movesOf(s).includes("e3"));
});

test("kick-off: the higher roll kicks the difference from the circle, then the other team rolls", () => {
  const s = newGame(game, {});
  for (const n of ["d2", "d6", "c4", "b5", "c8"]) game.applyMove(s, [sq(s, n)]);
  for (const n of ["e11", "e7", "f9", "g8", "f4"]) game.applyMove(s, [sq(s, n)]);
  assert.equal(game.toMove(s), CHANCE);
  game.applyMove(s, "roll:3");
  game.applyMove(s, "roll:3");
  assert.equal(game.toMove(s), CHANCE, "a tie rolls again");
  game.applyMove(s, "roll:2");
  game.applyMove(s, "roll:5");
  assert.equal(game.toMove(s), VERMILION);
  const kicks = movesOf(s);
  assert.ok(kicks.length && kicks.every((m) => m.startsWith("e7 ")));
  assert.ok(kicks.includes("e7 e4"), "three squares straight down");
  game.applyMove(s, [sq(s, "e7"), sq(s, "e4")]);
  assert.equal(s.ball, sq(s, "e4"));
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), BLUE);
});

test("a move uses the whole roll and never crosses a square twice", () => {
  const s = position({ blue: ["d2", "c5"], vermilion: ["d11"], ball: "g10", die: 2 });
  const ends = movesOf(s).filter((m) => m.startsWith("c5 ")).map((m) => m.split(" ")[1]).sort();
  assert.deepEqual(ends, ["a5", "b4", "b6", "c3", "c7", "d4", "d6", "e5"]);
});

test("a kick goes the unused steps plus one, and may bend once", () => {
  // c5 reaches the ball on c6 in one step of a 3: the ball goes 3.
  const s = position({ blue: ["d2", "c5"], vermilion: ["d11"], ball: "c6", die: 3 });
  const dests = ballDests(s, "c5");
  assert.ok(dests.includes("c9"), "straight up 3");
  assert.ok(dests.includes("f9"), "diagonal 3");
  assert.ok(dests.includes("d9"), "one bend");
  assert.ok(!dests.includes("c8") && !dests.includes("c10"), "exactly 3");
  assert.ok(!dests.includes("e8"), "two bends");
});

test("a pass to a teammate adds a square; an opponent blocks the ball", () => {
  const s = position({ blue: ["d2", "c5", "c7"], vermilion: ["d11", "e6"], ball: "c6", die: 1 });
  // A 1: the ball goes 1; via c7 it goes on 1 more (c6 is now the kicker's).
  const dests = ballDests(s, "c5");
  assert.ok(dests.includes("b6") && dests.includes("c8") && dests.includes("b8"));
  assert.ok(!dests.includes("e6"), "Vermilion's square");
  const t = position({ blue: ["d2", "c5"], vermilion: ["d11", "c8"], ball: "c6", die: 3 });
  assert.ok(!ballDests(t, "c5").includes("c9"), "cannot cross c8");
});

test("a goal only from the two squares in front of it", () => {
  const s = position({ blue: ["d2", "d9"], vermilion: ["a11"], ball: "d10", die: 2 });
  assert.ok(ballDests(s, "d9").includes("d12"), "d10 to d11 to the goal");
  // From c11 the ball may not enter d12 diagonally.
  const t = position({ blue: ["d2", "c10"], vermilion: ["a11"], ball: "c11", die: 1 });
  const dests = ballDests(t, "c10");
  assert.ok(dests.includes("b12") && !dests.includes("d12"));
  // Score: the goal ends the turn and Vermilion restarts from its goalie.
  const m = s.moves.find((x) => x.length === 3 && names(s, x) === "d9 d10 d12");
  const before = game.clone(s);
  const info = game.applyMove(s, m);
  assert.equal(describeMove(game, before, m, info), "d9–d10, goal 1–0");
  assert.deepEqual(s.goals.slice(1), [1, 0]);
  assert.equal(game.toMove(s), VERMILION);
  assert.deepEqual(movesOf(s).sort(), ["d11", "e11"]);
  game.applyMove(s, [sq(s, "e11")]);
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(game.chances(s).map((c) => c.move), ["roll:2", "roll:3", "roll:4", "roll:5", "roll:6"]);
  game.applyMove(s, "roll:2");
  assert.ok(movesOf(s).every((x) => x.startsWith("e11 ")));
});

test("only the goalie may stop in front of its goal; a kicker there shifts", () => {
  const t = position({ blue: ["e2", "d4"], vermilion: ["d11"], ball: "h8", die: 2 });
  assert.ok(!movesOf(t).includes("d4 d2"), "d2 is Blue's goalie's");
  // Vermilion's forward kicks from d2 and shifts to d3.
  const u = position({ blue: ["e2", "a3"], vermilion: ["d11", "d4"], ball: "d2", turn: VERMILION, die: 4 });
  const m = u.moves.find((x) => x.length === 3 && names(u, x) === "d4 d2 g5");
  assert.ok(m);
  const info = game.applyMove(u, m);
  assert.equal(u.board.cells[info.shift].tags.name, "d3");
  assert.equal(u.occ[sq(u, "d2")], 0);
});

test("you may not wall the ball in against fewer than three edges", () => {
  // The ball in the corner a1 with Blue on b1: moving to a2 shuts it in.
  const s = position({ blue: ["d2", "b1", "a4"], vermilion: ["d11"], ball: "a1", die: 2 });
  assert.ok(!movesOf(s).includes("a4 a2"));
  assert.ok(movesOf(s).includes("a4 b3"));
});

test("25 minutes, then up to 10 of sudden death; the last scorer wins a tie", () => {
  const s = position({ blue: ["d2"], vermilion: ["d11"], ball: "d6" });
  s.turns = REGULATION - 1;
  s.goals = [0, 1, 1];
  s.turn = VERMILION;
  endTurn(s, false);
  assert.ok(!s.over, "a tie goes to extra time");
  s.lastScorer = VERMILION;
  s.turns = REGULATION + EXTRA - 1;
  endTurn(s, false);
  assert.ok(s.over);
  assert.equal(s.winner, VERMILION);
  const t = position({ blue: ["d2"], vermilion: ["d11"], ball: "d6" });
  t.turns = REGULATION + 3;
  t.turn = BLUE;
  endTurn(t, true);
  assert.ok(t.over);
  assert.equal(t.winner, BLUE, "a golden goal");
});

test("a player boxed in has no move", () => {
  const s = position({ blue: ["d2"], vermilion: ["d11", "c2", "e2", "d3"], ball: "a6", die: 1 });
  assert.ok(!s.moves.some((m) => m[0] === sq(s, "d2")));
});
