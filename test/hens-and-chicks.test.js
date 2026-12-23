import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/hens-and-chicks/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { seededRng } from "../common/rng.js";

const { WHITE, BLACK, HEN, canMove, generateMoves } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const path = (s, text) => text.split("-").map((n) => sq(s, n));
const movesFrom = (s, from) => game.legalMoves(s).map((m) => m.map((id) => name(s, id)).join("-"))
  .filter((m) => m.startsWith(from)).sort();
const at = (s, n) => s.cells[sq(s, n)];

// A position with pieces on the named squares; upper-case names are hens.
function position({ white = [], black = [], turn = WHITE }) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [list, p] of [[white, WHITE], [black, BLACK]]) {
    for (const n of list) s.cells[sq(s, n.toLowerCase())] = n === n.toLowerCase() ? p : p | HEN;
  }
  s.turn = turn;
  return s;
}

// Play a move that must be legal; returns its log text.
function play(s, text) {
  const move = path(s, text);
  assert.ok(movesFrom(s, text).includes(text), `${text} is legal`);
  const log = describeMove(game, s, move, null);
  game.applyMove(s, move);
  return log;
}

test("setup: hens on b-g of the first ranks, chicks in the corners and on the second ranks", () => {
  const s = newGame(game, {});
  const row = (r) => [...s.cells.slice(r * 8, r * 8 + 8)];
  const w = WHITE, b = BLACK, W = WHITE | HEN, B = BLACK | HEN;
  assert.deepEqual(row(0), [w, W, W, W, W, W, W, w]);
  assert.deepEqual(row(1), Array(8).fill(w));
  assert.deepEqual(row(6), Array(8).fill(b));
  assert.deepEqual(row(7), [b, B, B, B, B, B, B, b]);
  assert.equal(game.toMove(s), WHITE);
});

test("a hen moves one or two squares straight or diagonally forward, over empty squares", () => {
  const s = position({ white: ["D3"], black: ["H8"] });
  assert.deepEqual(movesFrom(s, "d3"), ["d3-b5", "d3-c4", "d3-d4", "d3-d5", "d3-e4", "d3-f5"]);
  const t = position({ white: ["A1"], black: ["D6", "a3"], turn: BLACK });
  assert.deepEqual(movesFrom(t, "d6"), ["d6-b4", "d6-c5", "d6-d4", "d6-d5", "d6-e5", "d6-f4"]);
  const u = position({ white: ["D3", "d5"], black: ["H8"] });   // d5 blocks the second step
  assert.deepEqual(movesFrom(u, "d3"), ["d3-b5", "d3-c4", "d3-d4", "d3-e4", "d3-f5"]);
});

test("a hen jumps either side's pieces, up to twice, turning; only enemies are captured", () => {
  const s = position({ white: ["B1", "b2"], black: ["c4", "H8"] });
  assert.deepEqual(movesFrom(s, "b1").filter((m) => m.startsWith("b1-b3")), ["b1-b3", "b1-b3-d5"]);
  assert.equal(play(s, "b1-b3-d5"), "b1–b3–d5 ×c4");
  assert.equal(at(s, "b2"), WHITE);
  assert.equal(at(s, "c4"), 0);
  assert.equal(at(s, "d5"), WHITE | HEN);
});

test("a hen takes hens without help, and never jumps a third time or after a move", () => {
  const s = position({ white: ["A1"], black: ["A2", "A4", "a6", "H8"] });
  assert.deepEqual(movesFrom(s, "a1"), ["a1-a3", "a1-a3-a5", "a1-b2", "a1-c3"]);
  assert.equal(play(s, "a1-a3-a5"), "a1–a3–a5 ×a2 ×a4");
});

test("a hen cannot jump two pieces in a row or off the board", () => {
  const s = position({ white: ["A5"], black: ["a6", "a7", "b6", "c7", "H8"] });
  assert.deepEqual(movesFrom(s, "a5"), []);
});

test("a chick moves any distance diagonally forward and cannot jump", () => {
  const s = position({ white: ["d2", "A1"], black: ["g5", "H8"] });
  assert.deepEqual(movesFrom(s, "d2"), ["d2-a5", "d2-b4", "d2-c3", "d2-e3", "d2-f4"]);
});

test("a chick pins an enemy chick beside it, but only where it stops", () => {
  const s = position({ white: ["b2", "A1"], black: ["b3", "H8"] });
  assert.equal(play(s, "b2-c3"), "b2–c3 ×b3");
  assert.equal(at(s, "b3"), 0);
  const t = position({ white: ["b2", "A1"], black: ["b3", "H8"] });
  play(t, "b2-d4");
  assert.equal(at(t, "b3"), BLACK);
});

test("a chick needs an ally already touching a hen to pin it; the attacker's old square is no help", () => {
  // From the rules sheet: the attacker leaves the square below the hen.
  const alone = position({ white: ["b2", "A1"], black: ["B3", "H8"] });
  play(alone, "b2-c3");
  assert.equal(at(alone, "b3"), BLACK | HEN);
  for (const ally of ["b4", "a3", "A3"]) {
    const s = position({ white: ["b2", "A1", ally], black: ["B3", "H8"] });
    play(s, "b2-c3");
    assert.equal(at(s, "b3"), 0, ally);
  }
  const below = position({ white: ["d2", "A1", "b2"], black: ["B3", "H8"] });
  play(below, "d2-c3");
  assert.equal(at(below, "b3"), 0);
  const diagonal = position({ white: ["b2", "A1", "a4"], black: ["B3", "H8"] });
  play(diagonal, "b2-c3");
  assert.equal(at(diagonal, "b3"), BLACK | HEN);
});

test("a chick between two enemy pieces captures neither", () => {
  const s = position({ white: ["b2", "A1", "b4"], black: ["b3", "D3", "H8"] });
  play(s, "b2-c3");
  assert.equal(at(s, "b3"), BLACK);
  assert.equal(at(s, "d3"), BLACK | HEN);
  const t = position({ white: ["b2", "A1", "d3"], black: ["b3", "H8"] });   // an ally does not divide it
  play(t, "b2-c3");
  assert.equal(at(t, "b3"), 0);
});

test("pinning does not wrap round the edge of the board", () => {
  const s = position({ white: ["g3", "A1"], black: ["a5", "H8"] });
  play(s, "g3-h4");
  assert.equal(at(s, "a5"), BLACK);
});

test("reaching the far row wins, with a hen or a chick", () => {
  for (const [white, move] of [["d7", "d7-e8"], ["D6", "d6-d8"]]) {
    const s = position({ white: [white, "A1"], black: ["H8"] });
    play(s, move);
    assert.deepEqual(game.outcome(s), { winner: WHITE });
    assert.equal(s.reason, "goal");
    assert.deepEqual(game.legalMoves(s), []);
  }
});

test("capturing the last hen wins; capturing the last chick does not", () => {
  const s = position({ white: ["D3"], black: ["D4", "h7"] });
  play(s, "d3-d5");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "hens");
  const t = position({ white: ["D3"], black: ["d4", "H8"] });
  play(t, "d3-d5");
  assert.equal(game.outcome(t), null);
});

test("a player who cannot move loses", () => {
  // Black's hen on h5 is blocked on every side by pieces it cannot jump.
  const s = position({ white: ["h4", "h3", "g4", "f3", "A1"], black: ["H5"] });
  play(s, "a1-a2");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "stuck");
});

test("canMove agrees with the move generator over random games", () => {
  const rng = seededRng(7);
  for (let g = 0; g < 200; g++) {
    const s = newGame(game, {});
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
      for (const p of [WHITE, BLACK]) assert.equal(canMove(s.cells, p), generateMoves(s.cells, p).length > 0);
    }
  }
});

test("the AI takes a win and stops one", () => {
  const win = position({ white: ["d5", "A1"], black: ["H8", "h7"] });
  const move = alphaBeta(game, win, { maxDepth: 2, rng: seededRng(1) });
  assert.equal(move[0], sq(win, "d5"));
  assert.ok(move[1] >= 56);
  // White's chick on d6 threatens to slide to the far row.
  const s = position({ white: ["d6", "A1"], black: ["D8", "D7", "H8", "a7"], turn: BLACK });
  const reply = alphaBeta(game, s, { maxDepth: 3, rng: seededRng(1) });
  game.applyMove(s, reply);
  assert.ok(game.legalMoves(s).every((m) => m[m.length - 1] < 56), "White cannot reach the far row at once");
});
