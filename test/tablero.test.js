import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/tablero/game.js";
import { newGame, moveKey, CHANCE } from "../common/engine.js";
import { playAndDescribe } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE: W, BLACK: B, pathsFrom, scoreOf } = internals;

const ID = Object.fromEntries(newGame(game).board.cells.slice(0, 18).map((c) => [c.tags.name, c.id]));
const ids = (text) => text.split(" ").map((n) => ID[n]);
const roll = (s, a, b) => { game.applyMove(s, `roll:${a}`); game.applyMove(s, `roll:${b}`); return s; };

// A position from stacks by space, bottom to top ("WB": black on white).
function position(stacks, { turn = W, reserve = [12, 12], bumped = 0 } = {}) {
  const s = newGame(game);
  for (const [n, st] of Object.entries(stacks)) s.stacks[ID[n]] = [...st].map((c) => (c === "W" ? W : B)).join("");
  return Object.assign(s, { turn, bumped, reserve: [0, ...reserve] });
}
const at = (s, n) => [...s.stacks[ID[n]]].map((c) => (c === "1" ? "W" : "B")).join("");
const legal = (s) => game.legalMoves(s).map(moveKey).sort();
const keys = (...moves) => moves.map((m) => (ID[m.split(" ")[0]] === undefined ? m : moveKey(ids(m)))).sort();
const play = (s, m) => {
  const key = ID[m.split(" ")[0]] === undefined ? m : moveKey(ids(m));
  const move = game.legalMoves(s).find((x) => moveKey(x) === key);
  assert.ok(move, `${m} is legal`);
  return game.applyMove(s, move);
};

test("an empty board, 12 tokens each, and two dice to roll", () => {
  const s = newGame(game);
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(s.reserve.slice(1), [12, 12]);
  game.applyMove(s, "roll:3");
  assert.equal(game.toMove(s), CHANCE);
  game.applyMove(s, "roll:5");
  assert.equal(game.toMove(s), W);
  assert.deepEqual(legal(s), keys("w3", "w5"));
});

test("each die is used once, in either order, on your own home row", () => {
  const s = roll(newGame(game), 3, 5);
  play(s, "w5");
  assert.deepEqual(legal(s), keys("w3"));
  play(s, "w3");
  assert.equal(game.currentPlayer(s), B);
  assert.deepEqual(s.reserve.slice(1), [10, 12]);
  roll(s, 1, 1);
  assert.deepEqual(legal(s), keys("b1"), "nothing of Black's to take back yet");
});

test("a stack drops its bottom token first, onto whatever is there", () => {
  const s = roll(position({ w2: "BWW", c2: "B", c3: "W" }), 2, 6);
  play(s, "w2 c2 c3 b3");
  assert.deepEqual(["w2", "c2", "c3", "b3"].map((n) => at(s, n)), ["", "BB", "WW", "W"]);
});

test("only a stack you top moves, but you may place on an enemy stack", () => {
  const s = roll(position({ w2: "WB" }), 2, 6);
  assert.deepEqual(legal(s), keys("w2", "w6"));
});

test("paths take one orthogonal step at a time and never revisit a space", () => {
  assert.deepEqual(pathsFrom(ID.w1, 1).map(moveKey).sort(), keys("w1 w2", "w1 c1"));
  assert.deepEqual(pathsFrom(ID.w1, 2).map(moveKey).sort(), keys("w1 w2 w3", "w1 w2 c2", "w1 c1 c2", "w1 c1 b1"));
  for (const path of pathsFrom(ID.w3, 7)) assert.equal(new Set(path).size, 8);
  assert.ok(pathsFrom(ID.w1, 17).length > 0, "a stack of 17 can fill the board from a corner");
  assert.equal(pathsFrom(ID.w1, 18).length, 0, "no room for 18");
});

test("the board may end as it began: 3 to 4 and back", () => {
  const s = roll(position({ w3: "W" }, { reserve: [0, 5] }), 3, 4);
  play(s, "w3 w4");
  play(s, "w4 w3");
  assert.equal(at(s, "w3"), "W");
  assert.equal(s.bumped, 0);
});

test("on a double you may take a token off any stack you top, and roll again", () => {
  const s = roll(position({ c5: "BW", b2: "W", c6: "WB" }, { reserve: [4, 4] }), 2, 2);
  assert.ok(game.legalMoves(s).includes("take"));
  play(s, "take");
  assert.deepEqual(legal(s), keys("c5", "b2"));
  play(s, "c5");
  assert.equal(at(s, "c5"), "B");
  assert.equal(s.reserve[W], 5);
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), W);
});

test("no taking without a double, or once a die has been used", () => {
  const s = position({ c5: "W" });
  assert.ok(!game.legalMoves(roll(game.clone(s), 2, 3)).includes("take"));
  const t = roll(game.clone(s), 2, 2);
  play(t, "w2");
  assert.ok(!game.legalMoves(t).includes("take"));
});

test("a die that cannot be used is a bump; the opponent has one more turn", () => {
  const s = roll(position({ w2: "W", c6: "W" }, { reserve: [0, 5] }), 2, 5);
  play(s, "w2 c2");
  assert.deepEqual(game.legalMoves(s), ["bump"]);
  play(s, "bump");
  assert.equal(game.outcome(s), null);
  assert.equal(game.currentPlayer(s), B);
  roll(s, 1, 3);
  play(s, "b1");
  play(s, "b3");
  assert.deepEqual(game.outcome(s), { winner: W });
  assert.deepEqual(game.legalMoves(s), []);
});

test("with neither die usable the whole turn is one bump", () => {
  const s = roll(position({}, { reserve: [0, 5] }), 2, 5);
  assert.deepEqual(game.legalMoves(s), ["bump"]);
  play(s, "bump");
  assert.equal(game.currentPlayer(s), B);
});

test("you may choose the order that bumps, but not on a double while you could take", () => {
  // One token left. 3 then 4: placing on 3 leaves nothing for the 4.
  const s = roll(position({ w3: "W" }, { reserve: [1, 5] }), 3, 4);
  play(s, "w3");
  assert.deepEqual(game.legalMoves(s), ["bump"]);
  // No reserve: moving w3 away on a double would bump, so only taking is left.
  assert.deepEqual(game.legalMoves(roll(position({ w3: "W" }, { reserve: [0, 5] }), 3, 3)), ["take"]);
  // With one in reserve, move and then place, or place and then move.
  const t = roll(position({ w3: "W" }, { reserve: [1, 5] }), 3, 3);
  assert.deepEqual(legal(t), keys("w3", "w3 w2", "w3 w4", "w3 c3", "take"));
  play(t, "w3");
  assert.ok(game.legalMoves(t).every((m) => m.length === 3));
  // Nothing to take: a double bumps like any roll.
  assert.deepEqual(game.legalMoves(roll(position({ c3: "B" }, { reserve: [0, 5] }), 3, 3)), ["bump"]);
});

test("a double on the last turn still allows another turn", () => {
  const s = roll(position({ c4: "W" }, { reserve: [3, 0], bumped: B }), 2, 2);
  play(s, "take");
  play(s, "c4");
  assert.equal(game.outcome(s), null);
  roll(s, 1, 6);
  play(s, "w1");
  play(s, "w6");
  assert.deepEqual(game.outcome(s), { winner: 0 }, "the center row is empty");
});

test("the center row scores by column; a tie goes to the highest space", () => {
  const s = position({ c6: "BW", c5: "B", c1: "B", w6: "B", b6: "W" }, { bumped: B, reserve: [0, 0] });
  assert.equal(scoreOf(s, W), 6);
  assert.equal(scoreOf(s, B), 6);
  roll(s, 1, 2);
  play(s, "bump");
  assert.deepEqual(game.outcome(s), { winner: W });
  assert.match(game.outcomeLines(s)[0], /tied/);
});

test("log text", () => {
  const text = (s, m) => playAndDescribe(game, s, m).entry?.text;
  const s = roll(position({ w3: "WW" }), 3, 4);
  assert.equal(text(s, ids("w3 c3 c4")), "w3–c3–c4");
  assert.equal(text(s, ids("w4")), "w4");
  const t = roll(position({ c5: "W" }), 3, 3);
  game.applyMove(t, "take");
  assert.equal(text(t, ids("c5")), "took c5");
});

test("the AI takes the top space on the last turn", () => {
  const s = roll(position({ w6: "W", c6: "B" }, { bumped: B, reserve: [0, 0] }), 6, 6);
  // Reserve empty on a double: only taking is allowed; so test a plain roll.
  assert.deepEqual(game.legalMoves(s), ["take"]);
  const t = roll(position({ w6: "W", c6: "B" }, { bumped: B, reserve: [1, 0] }), 6, 1);
  assert.equal(moveKey(mcts(game, t, { iterations: 800, rng: seededRng(1) })), moveKey(ids("w6 c6")));
});
