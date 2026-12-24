import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/blue-and-gray/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { BLUE, GRAY, CAPTAIN, CENTER, PATHS, GRID, STEPS, JUMPS, QUIET_LIMIT, positionKey } = internals;
const at = (name) => (Number(name[1]) - 1) * 9 + name.charCodeAt(0) - 97;
const mv = (...names) => names.map(at);

// Guards by name, and how many steps each captain has taken.
function position(blue, gray, { turn = BLUE, steps = [0, 0] } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const n of blue) s.cells[at(n)] = BLUE;
  for (const n of gray) s.cells[at(n)] = GRAY;
  s.steps = { [BLUE]: steps[0], [GRAY]: steps[1] };
  for (const p of [BLUE, GRAY]) s.cells[PATHS[p][s.steps[p]]] = p | CAPTAIN;
  s.turn = turn;
  s.moves = null;
  s.seen = [positionKey(s)];
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).sort();
const from = (s, a) => game.legalMoves(s).filter((m) => m[0] === at(a)).map((m) => s.board.cells[m[1]].tags.name).sort();
const has = (s, ...names) => keys(s).includes(moveKey(mv(...names)));

test("Blue and Gray: 17 guards and a captain a side, Blue first", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), BLUE);
  for (const p of [BLUE, GRAY]) assert.equal(s.cells.filter((v) => v === p).length, 17);
  assert.equal(s.cells[at("e1")], BLUE | CAPTAIN);
  assert.equal(s.cells[at("e9")], GRAY | CAPTAIN);
});

test("Blue and Gray: two paths of 17 steps, apart until the center", () => {
  for (const p of [BLUE, GRAY]) {
    assert.equal(PATHS[p].length, 18);
    assert.equal(PATHS[p][17], CENTER);
    for (let i = 0; i < 17; i++) {
      const [a, b] = [PATHS[p][i], PATHS[p][i + 1]];
      assert.ok(Math.abs((a % 9) - (b % 9)) <= 1 && Math.abs(Math.floor(a / 9) - Math.floor(b / 9)) <= 1);
    }
  }
  assert.equal(new Set([...PATHS[BLUE], ...PATHS[GRAY]]).size, 35);
  // Gray's path as printed in the Klutz book.
  assert.deepEqual(PATHS[GRAY], mv("e9", "f8", "f7", "f6", "g5", "h6", "h5", "i5", "h4", "i3", "h3", "h2", "g3", "f2", "f3", "e3", "f4", "e5"));
});

test("Blue and Gray: guards move along the lines, and never into the center", () => {
  assert.equal(GRID.length, 140);
  assert.equal(STEPS[CENTER].length, 0);
  assert.ok(STEPS.every((list) => !list.includes(CENTER)));
  assert.deepEqual(from(position(["g7"], []), "g7"), ["f7", "g6", "g8", "h7"]);
  // Diagonals only along the paths, of either color.
  assert.deepEqual(from(position(["c5"], []), "c5"), ["b4", "b5", "c4", "c6", "d4", "d5"]);
  assert.deepEqual(from(position(["g5"], []), "g5"), ["f5", "f6", "g4", "g6", "h5", "h6"]);
  assert.deepEqual(from(position(["d5"], []), "d5"), ["c5", "d4", "d6"]);
});

test("Blue and Gray: every jump is along a row or column, none over the center", () => {
  JUMPS.forEach((list, id) => {
    for (const [mid, to] of list) {
      assert.ok(Math.abs(to - id) === 2 || Math.abs(to - id) === 18);
      assert.notEqual(mid, CENTER);
      assert.equal(mid - id, to - mid);
    }
  });
});

test("Blue and Gray: the captain goes forward along its path when the next point is empty", () => {
  const s = position(["a1"], ["i9"], { steps: [4, 0] });
  assert.deepEqual(from(s, "c5"), ["b4"]);
  s.cells[at("b4")] = BLUE;
  s.moves = null;
  assert.deepEqual(from(s, "c5"), []);
  assert.equal(from(newGame(game, {}), "e1").length, 0);
});

test("Blue and Gray: capturing is compulsory, for the captain too", () => {
  const s = position(["g5", "a1"], ["g6"]);
  assert.deepEqual(keys(s), [moveKey(mv("g5", "g7"))]);
  assert.equal(game.moveText(s, mv("g5", "g7")), "g5×g7");
  game.applyMove(s, mv("g5", "g7"));
  assert.equal(s.cells[at("g6")], 0);
  assert.equal(s.cells[at("g7")], BLUE);
});

test("Blue and Gray: jumps go on while they can, by any route", () => {
  const s = position(["a1"], ["a2", "b3", "b1", "i5"]);
  // a1xa3xc3 takes two, a1xc1 one: either will do, but not a1xa3 alone.
  assert.deepEqual(keys(s), [moveKey(mv("a1", "a3", "c3")), moveKey(mv("a1", "c1"))].sort());
  assert.equal(game.applyMove(s, mv("a1", "a3", "c3")).captured.length, 2);
});

test("Blue and Gray: a guard may jump round to where it started", () => {
  const s = position(["a1"], ["a2", "b3", "c2", "b1"]);
  const loop = mv("a1", "a3", "c3", "c1", "a1");
  assert.ok(keys(s).includes(moveKey(loop)));
  game.applyMove(s, loop);
  assert.equal(s.cells[at("a1")], BLUE);
  assert.equal(s.cells.filter((v) => v === GRAY).length, 0);
});

test("Blue and Gray: captains can't be jumped, nor guards along lines that aren't there", () => {
  assert.ok(!has(position(["e2"], [], { turn: GRAY }), "e9", "e7"));
  const s = position(["e8"], []);   // below the gray captain, on e9
  assert.ok(game.legalMoves(s).every((m) => m.length === 2 && STEPS[m[0]].includes(m[1])));
  assert.ok(!has(position(["d5"], ["c6"]), "d5", "b7"));
});

test("Blue and Gray: reaching the center wins", () => {
  const s = position(["a1"], ["i9"], { steps: [16, 3] });
  assert.ok(has(s, "d6", "e5"));
  assert.equal(game.moveText(s, mv("d6", "e5")), "captain d6–e5");
  game.applyMove(s, mv("d6", "e5"));
  assert.deepEqual(game.outcome(s), { winner: BLUE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("Blue and Gray: at an impasse the captain farther along wins", () => {
  const shuffle = [mv("a1", "a2"), mv("i9", "i8"), mv("a2", "a1"), mv("i8", "i9")];
  for (const [steps, winner] of [[[2, 1], BLUE], [[1, 2], GRAY], [[2, 2], 0]]) {
    const s = position(["a1"], ["i9"], { steps });
    for (let i = 0; i < 8; i++) {
      assert.equal(game.outcome(s), null);
      game.applyMove(s, shuffle[i % 4]);
    }
    assert.deepEqual(game.outcome(s), { winner });
    assert.equal(s.reason, "repeated");
  }
  const s = position(["a1"], ["i9"], { steps: [2, 1] });
  s.quiet = QUIET_LIMIT - 1;
  game.applyMove(s, shuffle[0]);
  assert.equal(s.reason, "quiet");
  assert.deepEqual(game.outcome(s), { winner: BLUE });
});

test("Blue and Gray: a player with no move passes", () => {
  // Gray's captain on f8 is blocked at f7, and Gray has no guards.
  const s = position(["f7", "a1"], [], { steps: [0, 1] });
  game.applyMove(s, mv("a1", "a2"));
  assert.equal(game.outcome(s), null);
  assert.deepEqual(game.legalMoves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.toMove(s), BLUE);
  assert.ok(has(s, "a2", "a3"));
});

test("Blue and Gray: the AI takes the longer capture and wins the race", () => {
  const search = (s) => mcts(game, s, { timeMs: 1e6, iterations: 200, rng: seededRng(1) });
  assert.deepEqual(search(position(["a1"], ["a2", "b3", "b1", "i5"])), mv("a1", "a3", "c3"));
  assert.deepEqual(search(position(["a1", "b1"], ["i9"], { steps: [16, 16] })), mv("d6", "e5"));
});
