import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ordo-classic/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, legal, connected, positionKey } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, ...names) => names.map((n) => sq(s, n));
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
// The squares the single piece on `from` can move to.
const targets = (s, from) => s.moves.filter((m) => m.length === 2 && m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const text = (s, m) => describeMove(game, s, m, game.applyMove(game.clone(s), m));

// A position with the named pieces, otherwise empty.
function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game);
  s.cells.fill(0);
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  s.turn = turn;
  s.moves = legal(s.cells, turn);
  s.seen = [positionKey(s)];
  return s;
}

test("10x8 board, 20 pieces a side; White moves first", () => {
  const s = newGame(game);
  assert.equal(s.board.cells.length, 80);
  const white = ["c1", "d1", "g1", "h1", ..."abcdefghij".split("").map((f) => f + 2), "a3", "b3", "e3", "f3", "i3", "j3"];
  for (const n of white) assert.equal(s.cells[sq(s, n)], WHITE, n);
  for (const n of white) assert.equal(s.cells[sq(s, n[0] + (9 - +n.slice(1)))], BLACK, n);
  assert.equal(s.cells.filter((v) => v).length, 40);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(connected(s.cells, WHITE) && connected(s.cells, BLACK));
  // c2 forward and diagonally forward, as far as the group allows.
  assert.deepEqual(targets(s, "c2"), ["c3", "c4", "d3", "e4"]);
});

test("a single piece slides forward, diagonally forward or sideways, and captures at the end", () => {
  const s = position({ white: ["e4", "e3"], black: ["e7", "h7"] });
  assert.deepEqual(targets(s, "e4"), ["d4", "f4"], "only beside e3");
  const t = position({ white: ["e4"], black: ["e7", "h7"] });
  assert.deepEqual(targets(t, "e4"),
    ["a4", "b4", "c4", "d4", "f4", "g4", "h4", "i4", "j4", "e5", "e6", "e7", "d5", "c6", "b7", "a8", "f5", "g6", "h7"].sort());
  assert.equal(text(t, move(t, "e4", "e7")), "e4×e7");
  assert.equal(text(t, move(t, "e4", "e6")), "e4–e6");
});

test("a horizontal ordo moves forward, a vertical one sideways, never capturing", () => {
  const s = position({ white: ["c2", "d2", "e3", "e4"], black: ["c5", "h8"] });
  // c2:d2 forward: c3 and d3 free, then c4/d4, but c5 is taken.
  assert.ok(has(s, move(s, "c2", "d2", "c3")));
  assert.ok(has(s, move(s, "d2", "c2", "d3")), "either end first");
  assert.ok(has(s, move(s, "c2", "d2", "c4")));
  assert.ok(!has(s, move(s, "c2", "d2", "c5")), "no ordo capture");
  // e3:e4 moves sideways, together, but not away from c2:d2.
  assert.ok(has(s, move(s, "e3", "e4", "d3")));
  assert.ok(!has(s, move(s, "e3", "e4", "f3")), "that splits the group");
  assert.ok(!has(s, move(s, "e3", "e4", "e5")), "not along itself");
  const m = move(s, "e4", "e3", "d4"), before = game.clone(s);
  game.applyMove(s, m);
  for (const n of ["c2", "d2", "d3", "d4"]) assert.equal(s.cells[sq(s, n)], WHITE, n);
  for (const n of ["e3", "e4"]) assert.equal(s.cells[sq(s, n)], 0, n);
  assert.equal(text(before, m), "e3:e4–d3");
  assert.equal(text(before, move(before, "d2", "c2", "d4")), "c2:d2–c4");
});

test("no move may split your own group", () => {
  const s = position({ white: ["c2", "d3", "e4"], black: ["h8"] });
  assert.deepEqual(targets(s, "d3"), [], "d3 holds the group together");
  assert.deepEqual(targets(s, "e4"), ["c4", "d4"]);
  assert.deepEqual(targets(s, "c2"), ["c3", "c4", "d2", "e2"]);
});

test("a split group must reconnect, and may then move backward", () => {
  // Black e5 takes d4, splitting White into c3 and e3; e5 is the only way back.
  const s = position({ white: ["c3", "d4", "e3"], black: ["e5", "f6"], turn: BLACK });
  game.applyMove(s, move(s, "e5", "d4"));
  assert.equal(game.outcome(s), null);
  assert.ok(!connected(s.cells, WHITE));
  assert.ok(s.moves.length > 0);
  for (const m of s.moves) {
    const c = s.cells.slice();
    c[m[0]] = 0;
    c[m[1]] = WHITE;
    assert.ok(connected(c, WHITE), text(s, m));
  }
  assert.ok(has(s, move(s, "c3", "d2")), "back diagonally to reconnect");
  assert.ok(has(s, move(s, "e3", "d4")), "or capture back");
  game.applyMove(s, move(s, "c3", "d2"));
  assert.ok(connected(s.cells, WHITE));
});

test("you lose if you cannot reconnect", () => {
  // Black c8 takes c3 out of White's diagonal a1-e5: either recapture
  // leaves an end piece behind, and nothing else joins the halves.
  const s = position({ white: ["a1", "b2", "c3", "d4", "e5"], black: ["c8"], turn: BLACK });
  game.applyMove(s, move(s, "c8", "c3"));
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "split");
});

test("reaching the far row wins at once; so does taking the last piece", () => {
  const s = position({ white: ["a5"], black: ["j8", "j7"] });
  game.applyMove(s, move(s, "a5", "a8"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "goal");
  const t = position({ white: ["a5"], black: ["a7"] });
  game.applyMove(t, move(t, "a5", "a7"));
  assert.deepEqual(game.outcome(t), { winner: WHITE });
  assert.equal(t.reason, "captured");
});

test("threefold repetition since the last capture is a draw", () => {
  const s = position({ white: ["a1"], black: ["j8"] });
  for (let i = 0; i < 2; i++) {
    game.applyMove(s, move(s, "a1", "b1"));
    game.applyMove(s, move(s, "j8", "i8"));
    game.applyMove(s, move(s, "b1", "a1"));
    game.applyMove(s, move(s, "i8", "j8"));
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("the AI takes a win on the far row", () => {
  const s = position({ white: ["c2", "d3", "d4", "d5", "d6", "d7", "e6"], black: ["h8", "h7", "h6", "h5"] });
  const m = mcts(game, s, { timeMs: 300, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("the rule sheet's figure 6: the marked piece has three moves", () => {
  const s = position({ white: ["c3", "d3", "c2"], black: ["f6", "g6"] });
  assert.deepEqual(targets(s, "c3"), ["b3", "c4", "d4"]);
});

test("the rule sheet's figure 11: Black must reconnect, recapturing on e6 or moving f6 back", () => {
  // The sheet names f6×e6 and f6–e7; backward moves slide like any other,
  // so f6–d8 reconnects too. d7×e6 would leave c7 behind.
  const s = position({ white: ["e6"], black: ["c7", "d7", "f6"], turn: BLACK });
  const texts = s.moves.map((m) => text(s, m)).sort();
  assert.deepEqual(texts, ["f6×e6", "f6–d8", "f6–e7"]);
});
