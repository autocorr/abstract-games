import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ridge/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, findChain, neededStones, randomMove } = internals;

const id = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const names = (s, ids) => ids.map((i) => s.board.cells[i].tags.name);
const moves = (s) => game.legalMoves(s).map((m) => (m === "pass" ? m : names(s, m).join("-"))).sort();

// A 40-cell position with stones on the named cells.
function position({ black = [], white = [], turn = BLACK, own = "stuck" }) {
  const s = newGame(game, { size: 4, own });
  s.cells.fill(0);
  for (const n of black) s.cells[id(s, n)] = BLACK;
  for (const n of white) s.cells[id(s, n)] = WHITE;
  s.turn = turn;
  s.chain = findChain(s.board, s.cells, -1);
  return s;
}

// A bare top-to-bottom path: black on odd ranks, white on even ones.
const BLACKS = ["b9", "b7", "b5", "b3", "b1"], WHITES = ["a8", "a6", "a4", "a2"];

test("the board starts full, with equal colors and only enemies adjacent", () => {
  for (const size of [4, 5, 6]) {
    const s = newGame(game, { size });
    const count = (p) => s.cells.filter((v) => v === p).length;
    assert.equal(count(BLACK), size * (size + 1));
    assert.equal(count(WHITE), size * (size + 1));
    s.board.neighbours.forEach((ns, i) => ns.forEach((n) => assert.notEqual(s.cells[i], s.cells[n])));
  }
});

test("a move takes an enemy stone and vacates its cell", () => {
  const s = newGame(game, { size: 4 });
  game.applyMove(s, [id(s, "b1"), id(s, "a2")]);
  assert.equal(s.cells[id(s, "b1")], 0);
  assert.equal(s.cells[id(s, "a2")], BLACK);
  assert.equal(game.toMove(s), WHITE);
});

test("stones needed by every chain cannot leave; others can", () => {
  const s = position({ black: [...BLACKS, "d5"], white: [...WHITES, "c4"] });
  assert.equal(neededStones(s).length, 8);   // a4 and c4 are alternatives
  assert.deepEqual(moves(s), ["d5-c4"]);
  s.turn = WHITE;
  s.moves = null;
  assert.deepEqual(moves(s), ["a4-b3", "a4-b5", "c4-b3", "c4-b5", "c4-d5"]);
});

test("moving onto your own stone: only without a capture, or any time by option", () => {
  const stones = { black: [...BLACKS, "d7", "e8"], white: [...WHITES, "c8"] };
  assert.deepEqual(moves(position(stones)), ["d7-c8"]);
  assert.deepEqual(moves(position({ ...stones, own: "free" })), ["d7-c8", "d7-e8", "e8-d7"]);
  const stuck = position({ black: [...BLACKS, "c4", "d5"], white: WHITES.filter((n) => n !== "a4") });
  assert.deepEqual(moves(stuck), ["d5-c4"]);
});

test("a player with nothing to move passes", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c8", "d9"] });
  s.cells[id(s, "a8")] = 0;   // c8 now carries the chain, with d9 to spare
  s.chain = findChain(s.board, s.cells, -1);
  assert.equal(game.outcome(s), null);
  assert.deepEqual(moves(s), ["b9-c8"]);   // d9 stands in for b9
  s.cells[id(s, "b9")] = 0;
  s.cells[id(s, "e8")] = WHITE;
  s.chain = findChain(s.board, s.cells, -1);
  s.moves = null;
  assert.deepEqual(moves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.deepEqual(moves(s), ["e8-d9"]);
});

test("the game ends at a bare chain, and most stones in it win", () => {
  const s = position({ black: [...BLACKS, "h1"], white: [...WHITES, "c8"], turn: WHITE });
  game.applyMove(s, [id(s, "c8"), id(s, "b7")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });   // 5 of 9
  assert.equal(s.chain.length, 9);
  assert.deepEqual(game.legalMoves(s), []);
});

test("random games always end at an odd ridge, with no moves left for its stones", () => {
  const rng = seededRng(7);
  for (const size of [4, 5, 6]) for (const own of ["stuck", "free"]) {
    for (let g = 0; g < 40; g++) {
      const s = newGame(game, { size, own });
      let passes = 0;
      while (!game.outcome(s)) {
        const legal = game.legalMoves(s), move = randomMove(s, rng);
        assert.ok(legal.some((m) => String(m) === String(move)));
        passes = move === "pass" ? passes + 1 : 0;
        assert.ok(passes < 2, "someone can always move");
        game.applyMove(s, move);
      }
      assert.equal(s.chain.length % 2, 1);
      assert.equal(neededStones(s).length, s.chain.length);
      const black = s.chain.filter((i) => s.cells[i] === BLACK).length;
      assert.equal(s.winner, black * 2 > s.chain.length ? BLACK : WHITE);
    }
  }
});
