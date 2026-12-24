import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/brax/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE, RED, EDGES, TWO, idOf, positionKey } = internals;
const at = (name) => (Number(name[1]) - 1) * 9 + name.charCodeAt(0) - 97;
const mv = (a, b) => [at(a), at(b)];

function position(white, red, turn = WHITE) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const n of white) s.cells[at(n)] = WHITE;
  for (const n of red) s.cells[at(n)] = RED;
  s.turn = turn;
  s.moves = null;
  s.seen = [positionKey(s)];
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).sort();
const from = (s, a) => game.legalMoves(s).filter((m) => m[0] === at(a)).map((m) => s.board.cells[m[1]].tags.name).sort();
const has = (s, a, b) => keys(s).includes(moveKey(mv(a, b)));

test("Brax: half the lines are white, and half a turn exchanges the colors", () => {
  assert.equal(EDGES.length, 144);
  assert.equal(EDGES.filter((e) => e[2] === WHITE).length, 72);
  const color = new Map(EDGES.map(([a, b, c]) => [`${Math.min(a, b)}-${Math.max(a, b)}`, c]));
  for (const [a, b, c] of EDGES) assert.equal(color.get(`${Math.min(80 - a, 80 - b)}-${Math.max(80 - a, 80 - b)}`), 3 - c);
});

test("Brax: every square has three sides of one color (as in the patent)", () => {
  const color = new Map(EDGES.map(([a, b, c]) => [`${Math.min(a, b)}-${Math.max(a, b)}`, c]));
  const get = (a, b) => color.get(`${Math.min(a, b)}-${Math.max(a, b)}`);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const q = [idOf(c, r), idOf(c + 1, r), idOf(c + 1, r + 1), idOf(c, r + 1)];
    const white = q.filter((id, i) => get(id, q[(i + 1) % 4]) === WHITE).length;
    assert.ok(white === 1 || white === 3, `square ${c},${r} has ${white} white sides`);
  }
});

test("Brax: a two-point move has only one route", () => {
  for (const p of [WHITE, RED]) for (const list of TWO[p]) assert.equal(new Set(list.map((t) => t[1])).size, list.length);
});

test("Brax: seven pieces a side on the middle of the home rows, White first", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), WHITE);
  for (let c = 0; c < 9; c++) {
    assert.equal(s.cells[c], c > 0 && c < 8 ? WHITE : 0);
    assert.equal(s.cells[72 + c], c > 0 && c < 8 ? RED : 0);
  }
  // Moves seen in the book's photograph.
  assert.ok(has(s, "g1", "g3"));
  game.applyMove(s, mv("g1", "g3"));
  assert.ok(has(s, "c9", "c7") && has(s, "g9", "g8") && has(s, "h9", "h8"));
  assert.ok(!has(s, "h9", "h7"));   // white, then red
});

test("Brax: one point on any line, two on your own, straight or bent", () => {
  assert.deepEqual(from(position(["e5"], ["a9"]), "e5"), ["d4", "d5", "e3", "e4", "e6", "f4", "f5", "g5"]);
  assert.deepEqual(from(position(["a9"], ["e5"], RED), "e5"), ["c5", "d5", "d6", "e4", "e6", "e7", "f5", "f6"]);
});

test("Brax: friendly pieces block, enemy ones on the way are captured", () => {
  let s = position(["e5", "f5"], ["a9"]);
  assert.ok(!has(s, "e5", "f5") && !has(s, "e5", "g5"));
  s = position(["e5"], ["f5", "g5", "a9"]);
  assert.equal(game.moveText(s, mv("e5", "g5")), "e5×g5 (two pieces)");
  assert.equal(game.applyMove(s, mv("e5", "g5")).captured.length, 2);
  assert.equal(s.cells.filter((c) => c === RED).length, 1);
  s = position(["e5"], ["f5", "a9"]);
  assert.equal(game.moveText(s, mv("e5", "g5")), "e5–g5 (×f5)");
});

test("Brax: capturing every enemy piece wins", () => {
  const s = position(["e5"], ["f5"]);
  game.applyMove(s, mv("e5", "f5"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("Brax: a call must be answered by safety or a capture", () => {
  // White threatens f5 only after moving to e5.
  const s = position(["e4", "a1", "b1"], ["f5", "a9", "b9"]);
  game.applyMove(s, mv("e4", "e5"));
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(game.legalMoves(s), ["brax", "quiet"]);
  const quiet = game.clone(s);
  game.applyMove(quiet, "quiet");
  assert.ok(quiet.called === false && from(quiet, "a9").length > 0);
  game.applyMove(s, "brax");
  assert.equal(game.toMove(s), RED);
  assert.ok(has(s, "f5", "e5"), "the threatening piece may be captured");
  assert.equal(from(s, "a9").length + from(s, "b9").length, 0);
  for (const m of game.legalMoves(s)) {
    if (m[1] === at("e5")) continue;
    const after = game.clone(s);
    game.applyMove(after, m);
    if (after.calling) game.applyMove(after, "quiet");
    assert.ok(!game.legalMoves(after).some((w) => w[1] === m[1]), "moved to a threatened point");
  }
});

test("Brax: no call with one piece, or with two against one", () => {
  const calls = (white, red) => {
    const s = position(white, red);
    game.applyMove(s, mv("e4", "e5"));
    return s.calling;
  };
  assert.equal(calls(["e4"], ["f5", "a9", "b9"]), false);
  assert.equal(calls(["e4", "a1"], ["f5"]), false);
  assert.equal(calls(["e4", "a1"], ["f5", "a9"]), true);
  assert.equal(calls(["e4", "a1", "b1"], ["f5"]), true);
});

test("Brax: one piece each is a draw after five moves by each side", () => {
  const s = position(["a1", "b1"], ["a2", "i9"]);
  game.applyMove(s, mv("a1", "a2"));
  if (s.calling) game.applyMove(s, "quiet");
  game.applyMove(s, mv("i9", "i8"));
  assert.equal(s.lone, -1);
  const t = position(["a1"], ["a2", "i9"]);
  game.applyMove(t, mv("a1", "a2"));
  const walk = { [WHITE]: ["a2", "a3", "b3", "b2", "c2", "c3"], [RED]: ["i9", "i8", "h8", "h7", "i7", "i6"] };
  for (let i = 0; i < 5; i++) for (const p of [RED, WHITE]) {
    assert.equal(game.outcome(t), null);
    game.applyMove(t, mv(walk[p][i], walk[p][i + 1]));
  }
  assert.deepEqual(game.outcome(t), { winner: 0 });
  assert.equal(t.reason, "lone");
});

test("Brax: a position that comes up a third time is a draw", () => {
  const s = newGame(game, {});
  const cycle = [mv("b1", "a1"), mv("b9", "a9"), mv("a1", "b1"), mv("a9", "b9")];
  for (let i = 0; i < 8; i++) {
    assert.equal(game.outcome(s), null);
    game.applyMove(s, cycle[i % 4]);
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("Brax: the AI takes a double capture", () => {
  const search = (s) => mcts(game, s, { timeMs: 1e6, iterations: 20, rng: seededRng(1) });
  assert.deepEqual(search(position(["e5", "a1", "c1"], ["f5", "g5", "a9", "c9"])), mv("e5", "g5"));
});
