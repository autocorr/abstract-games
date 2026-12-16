import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/lines-of-action/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, PASS, movesOf, positionKey } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const move = (s, a, b) => [sq(s, a), sq(s, b)];
const has = (s, m) => s.moves.some((x) => moveKey(x) === moveKey(m));
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const pieces = (s, p) => s.board.cells.filter((c) => s.cells[c.id] === p).map((c) => c.tags.name).sort();

function position({ black = [], white = [], turn = BLACK, opts = {} }) {
  const s = newGame(game, opts);
  s.cells.fill(0);
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  s.turn = turn;
  s.moves = movesOf(s.cells, turn);
  if (!s.moves.length) s.moves = [PASS];
  s.seen = [positionKey(s)];
  return s;
}

// Play moves given as "b1-b3" from `s`, checking each is legal.
function playAll(s, ...moves) {
  for (const text of moves) {
    const [a, b] = text.split(/[-x]/);
    const m = move(s, a, b);
    assert.ok(has(s, m), `${text} is legal`);
    game.applyMove(s, m);
  }
}

test("12 pieces a side, Black on rows 1 and 8, White on files a and h; Black moves first", () => {
  const s = newGame(game);
  assert.deepEqual(pieces(s, BLACK), ["b1", "b8", "c1", "c8", "d1", "d8", "e1", "e8", "f1", "f8", "g1", "g8"]);
  assert.deepEqual(pieces(s, WHITE), ["a2", "a3", "a4", "a5", "a6", "a7", "h2", "h3", "h4", "h5", "h6", "h7"]);
  assert.equal(game.toMove(s), BLACK);
  // Two pieces on file c: c8 moves two. Row 8 holds six, too many to move along.
  assert.deepEqual(targets(s, "c8"), ["a6", "c6", "e6"]);
  assert.equal(s.moves.length, 36);
});

test("Scrambled Eggs alternates the colors along each edge", () => {
  const s = newGame(game, { setup: "scrambled" });
  assert.deepEqual(pieces(s, BLACK), ["a2", "a4", "a6", "b8", "c1", "d8", "e1", "f8", "g1", "h3", "h5", "h7"]);
  assert.equal(pieces(s, WHITE).length, 12);
});

test("Wikipedia's examples: blocked by an enemy piece, jumping a friendly one, capturing", () => {
  const s = newGame(game);
  playAll(s, "c8-c6");
  // Three pieces on row 6, but c6 blocks a6-d6; two on the diagonal a6-f1.
  assert.ok(!has(s, move(s, "a6", "d6")));
  assert.ok(has(s, move(s, "a6", "c4")));
  playAll(s, "a6-c4");
  // Three on the diagonal a4-e8: e8 jumps its own c6 to b5.
  playAll(s, "e8-b5");
  // h3-f1 captures.
  const m = move(s, "h3", "f1"), before = game.clone(s);
  const info = game.applyMove(s, m);
  assert.equal(describeMove(game, before, m, info), "h3×f1");
  assert.equal(s.cells[sq(s, "f1")], WHITE);
  assert.equal(pieces(s, BLACK).length, 11);
});

test("Wikipedia's example game", () => {
  const s = newGame(game);
  playAll(s, "b1-b3", "h4-f2", "d1-a4", "h2-e2");
  assert.equal(pieces(s, WHITE).length, 11, "d1 captured on a4");
  assert.ok(has(s, move(s, "e1", "c3")));
});

test("a piece may not land on its own piece", () => {
  const s = position({ black: ["a1", "c1"], white: ["h8"] });
  assert.ok(!has(s, move(s, "a1", "c1")));
});

test("you win by connecting all your pieces", () => {
  // Row 4 holds two pieces: g4 moves two, to e4, beside d4.
  const s = position({ black: ["c3", "d4", "g4"], white: ["a8", "h8"] });
  game.applyMove(s, move(s, "g4", "e4"));
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("capturing down to one piece unites the side captured", () => {
  // White takes b2, leaving Black a single piece, a group: Black wins.
  const s = position({ black: ["b2", "g7"], white: ["c2", "e5"], turn: WHITE });
  game.applyMove(s, move(s, "c2", "b2"));
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("a move uniting both sides is a draw, or the mover's win by option", () => {
  // c4 takes c6 (two pieces on file c), joining b5; Black's g7 and h7 are left together.
  for (const both of ["draw", "mover"]) {
    const s = position({ black: ["c6", "g7", "h7"], white: ["c4", "b5"], turn: WHITE, opts: { both } });
    game.applyMove(s, move(s, "c4", "c6"));
    assert.deepEqual(game.outcome(s), { winner: both === "draw" ? 0 : WHITE });
  }
});

test("with no move you must pass", () => {
  // Black's corner pieces are hemmed in by White's.
  const s = position({ black: ["a1", "h8"], white: ["a2", "b1", "b2", "g8", "g7", "h7"] });
  assert.deepEqual(s.moves, [PASS]);
  assert.equal(game.turnHint(s), "Black cannot move and must pass.");
  game.applyMove(s, PASS);
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), WHITE);
});

test("threefold repetition since the last capture is a draw", () => {
  const s = position({ black: ["a1", "d5"], white: ["h8", "e2"] });
  for (let i = 0; i < 2; i++) {
    assert.equal(game.outcome(s), null);
    playAll(s, "a1-a2", "h8-h7", "a2-a1", "h7-h8");
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("the AI takes a winning move", () => {
  const s = position({ black: ["c3", "d4", "g4"], white: ["a8", "h8", "a6"] });
  const m = mcts(game, s, { timeMs: 300, rng: seededRng(1) });
  assert.equal(moveKey(m), moveKey(move(s, "g4", "e4")));
});

test("log text", () => {
  const s = newGame(game);
  const m = move(s, "b1", "b3"), before = game.clone(s);
  assert.equal(describeMove(game, before, m, game.applyMove(s, m)), "b1–b3");
  assert.equal(game.moveText(s, PASS, {}), null);
});
