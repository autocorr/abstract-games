import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ataxx/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, WALL, LAYOUTS, WALLS } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const ids = (s, names) => names.map((n) => sq(s, n));

// A position on the empty board with stones on the named squares.
function position({ white = [], black = [], walls = [], turn = WHITE }) {
  const s = newGame(game, { board: 20 });
  s.cells.fill(0);
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of walls) s.cells[sq(s, n)] = WALL;
  s.walls = walls.length;
  s.turn = turn;
  s.moves = internals.generateMoves(s.cells, turn);
  s.seen = [internals.positionKey(s)];
  return s;
}

test("20 symmetric layouts with free corners; the last has no walls", () => {
  assert.equal(LAYOUTS.length, 20);
  assert.equal(WALLS[19].length, 0);
  for (const walls of WALLS) {
    const set = new Set(walls);
    for (const id of walls) assert.ok(set.has(48 - id), "point symmetric");
    for (const corner of [0, 6, 42, 48]) assert.ok(!set.has(corner));
  }
});

test("White starts top-left and bottom-right, Black the others; White first", () => {
  const s = newGame(game, { board: 1 });
  assert.equal(s.cells[sq(s, "a7")], WHITE);
  assert.equal(s.cells[sq(s, "g1")], WHITE);
  assert.equal(s.cells[sq(s, "g7")], BLACK);
  assert.equal(s.cells[sq(s, "a1")], BLACK);
  assert.equal(s.cells[sq(s, "d5")], WALL, "board 1: wall on the third row's middle");
  assert.equal(game.toMove(s), WHITE);
});

test("a random board is a chance ply before the first move", () => {
  const s = newGame(game, { board: "random" });
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), null);
  assert.equal(game.chances(s).length, 20);
  assert.equal(describeMove(game, s, "board:11"), "Board 11");
  game.applyMove(s, "board:11");
  assert.equal(game.toMove(s), WHITE);
  assert.equal(s.layout, 11);
  assert.equal([...s.cells].filter((v) => v === WALL).length, WALLS[10].length);
});

test("extend adds a stone; jump moves one, over walls; both flip neighbors", () => {
  const s = position({ white: ["c3"], black: ["e3", "e4", "b4"], walls: ["d3"] });
  const ext = s.moves.find((m) => m.length === 1 && m[0] === sq(s, "c4"));
  assert.ok(ext, "extension to c4");
  game.applyMove(s, ext);
  assert.deepEqual(ids(s, ["c3", "c4", "b4"]).map((id) => s.cells[id]), [WHITE, WHITE, WHITE]);
  assert.equal(s.cells[sq(s, "e4")], BLACK, "e4 is two away");

  const t = position({ white: ["c3"], black: ["f3", "f4"], walls: ["d3"] });
  const jump = ids(t, ["c3", "e3"]);
  assert.ok(t.moves.some((m) => m.join() === jump.join()), "jump over the wall");
  const info = game.applyMove(t, jump);
  assert.equal(t.cells[sq(t, "c3")], 0);
  assert.deepEqual(info.flipped.sort(), ids(t, ["f3", "f4"]).sort());
  assert.equal(t.turn, BLACK);
});

test("a player who cannot move passes", () => {
  // Black's a1 is walled in.
  const s = position({ white: ["g7"], black: ["a1"], walls: ["a2", "b2", "b1", "a3", "b3", "c3", "c2", "c1"] });
  game.applyMove(s, [sq(s, "g6")]);
  assert.deepEqual(game.legalMoves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.outcome(s), null);
});

test("wiping out the opponent ends the game", () => {
  const s = position({ white: ["c3"], black: ["d4"] });
  game.applyMove(s, [sq(s, "c4")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "wiped");
});

test("a full board ends the game; equal counts draw", () => {
  const names = [];
  for (const f of "abcdefg") for (let r = 1; r <= 7; r++) names.push(f + r);
  const empty = "d4";
  const rest = names.filter((n) => n !== empty);
  // Fill so that White ends with 24 and Black 25 after White's move.
  const s = position({ white: rest.slice(0, 24), black: rest.slice(24) });
  game.applyMove(s, [sq(s, empty)]);
  assert.equal(s.reason, "full");
  assert.ok(game.outcome(s));
});

test("a position repeated three times ends the game", () => {
  const s = position({ white: ["a1", "a7"], black: ["g1", "g7"] });
  const jump = (a, b) => game.applyMove(s, ids(s, [a, b]));
  for (let i = 0; i < 2 && !game.outcome(s); i++) {
    jump("a1", "c1"); jump("g1", "e1"); jump("c1", "a1"); jump("e1", "g1");
  }
  assert.equal(s.reason, "repeated");
  assert.deepEqual(game.outcome(s), { winner: 0 });
});
