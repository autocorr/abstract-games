import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ridge/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, findChain, neededStones, randomMove, bestRoute, canCapture } = internals;

const id = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const names = (s, ids) => ids.map((i) => s.board.cells[i].tags.name);
const moves = (s) => game.legalMoves(s).map((m) => (m === "pass" ? m : names(s, m).join("-"))).sort();

// A 40-cell position with stones on the named cells.
function position({ black = [], white = [], turn = BLACK, score = "bare", own = "stuck", reach = "adjacent", cutoff = "stay" }) {
  const s = newGame(game, { size: 4, score, own, reach, cutoff });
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
  for (const size of [4, 5, 6]) for (const own of ["stuck", "free"]) for (const reach of ["slide", "adjacent"]) {
    for (let g = 0; g < 40; g++) {
      const s = newGame(game, { size, score: "bare", own, reach });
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

test("shortest path: captures only, and the game ends when neither side can capture", () => {
  // White carries the chain through c8 and d9; e8 is spare, but white among white.
  const spare = { black: BLACKS.filter((n) => n !== "b9"), white: [...WHITES, "c8", "d9", "e8", "h3"], score: "shortest" };
  const s = position({ ...spare, black: [...spare.black, "i4"], turn: WHITE });
  s.cells[id(s, "a8")] = 0;
  s.chain = findChain(s.board, s.cells, -1);
  assert.deepEqual(moves(s), ["h3-i4"]);
  s.turn = BLACK;
  s.moves = null;
  assert.deepEqual(moves(s), ["i4-h3"]);
  game.applyMove(s, [id(s, "i4"), id(s, "h3")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });   // d9 c8 a6 a4 a2 against b7 b5 b3 b1
  assert.equal(s.chain.length, 9);
  assert.ok(!s.chain.includes(id(s, "e8")));
});

test("shortest paths that disagree go to the player who captured last", () => {
  // A black column and a white one, apart, and a last capture between i4 and h3.
  const at = { black: ["b9", "a8", "b7", "a6", "b5", "a4", "b3", "a2", "b1", "h3"], white: ["f9", "e8", "f7", "e6", "f5", "e4", "f3", "e2", "f1", "i4"] };
  for (const turn of [BLACK, WHITE]) {
    const s = position({ ...at, score: "shortest", turn });
    game.applyMove(s, turn === BLACK ? [id(s, "h3"), id(s, "i4")] : [id(s, "i4"), id(s, "h3")]);
    assert.deepEqual(game.outcome(s), { winner: turn });
    assert.equal(game.outcomeLines(s).length, 2);
    assert.ok(s.chain.every((i) => s.cells[i] === turn));
  }
});

test("random shortest-path games end with no captures left and an odd shortest ridge", () => {
  const rng = seededRng(11);
  for (const size of [4, 5, 6]) for (const reach of ["slide", "adjacent"]) for (let g = 0; g < 40; g++) {
    const s = newGame(game, { size, score: "shortest", reach });
    let passes = 0;
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s), move = randomMove(s, rng);
      assert.ok(legal.some((m) => String(m) === String(move)));
      if (move !== "pass") assert.notEqual(s.cells[move[1]], s.turn);
      passes = move === "pass" ? passes + 1 : 0;
      assert.ok(passes < 2);
      game.applyMove(s, move);
    }
    assert.ok(!canCapture(s, BLACK) && !canCapture(s, WHITE));
    assert.equal(s.chain.length % 2, 1);
    for (const p of [BLACK, WHITE]) assert.equal(bestRoute(s, p).length, s.chain.length);
    s.chain.slice(1).forEach((i, k) => assert.ok(s.board.neighbours[i].includes(s.chain[k])));
    assert.ok(s.chain.filter((i) => s.cells[i] === s.winner).length * 2 > s.chain.length);
  }
});

test("a stone slides over vacant cells to the first stone in line, enemies only", () => {
  // From i8, down-left: h7, g6 vacant, then f5; up-left: h9.
  const at = { black: [...BLACKS, "i8"], white: [...WHITES, "f5", "e4"], score: "shortest" };
  assert.deepEqual(moves(position({ ...at, reach: "slide" })), ["i8-f5"]);
  assert.deepEqual(moves(position({ ...at, reach: "adjacent" })), ["pass"]);
  assert.deepEqual(moves(position({ ...at, black: [...at.black, "g6"], reach: "slide" })), ["g6-f5"]);   // g6 blocks i8
  const s = position({ ...at, reach: "slide" });
  game.applyMove(s, [id(s, "i8"), id(s, "f5")]);
  assert.equal(s.cells[id(s, "i8")], 0);
  assert.equal(s.cells[id(s, "f5")], BLACK);
});

test("bare chain with slides: a stone elsewhere may still take a ridge stone", () => {
  const slide = position({ black: BLACKS, white: [...WHITES, "e8"], reach: "slide", turn: WHITE });
  assert.deepEqual(moves(slide), ["e8-b5"]);
  game.applyMove(slide, [id(slide, "e8"), id(slide, "b5")]);
  assert.deepEqual(game.outcome(slide), { winner: WHITE });
});

test("cut-off stones of both colors come off, and stones attached to a chain stay", () => {
  // d5 captures away from c4: f5, e4 and g4, joined only through d5, are cut off.
  const at = { black: [...BLACKS, "d5", "f5"], white: [...WHITES, "c4", "e4", "g4"], score: "shortest" };
  for (const cutoff of ["stay", "remove"]) {
    const s = position({ ...at, cutoff });
    const move = [id(s, "d5"), id(s, "c4")];
    const before = game.clone(s), info = game.applyMove(s, move);
    const left = ["e4", "f5", "g4"].map((n) => s.cells[id(s, n)]);
    assert.deepEqual(left, cutoff === "stay" ? [WHITE, BLACK, WHITE] : [0, 0, 0]);
    assert.equal(s.cells[id(s, "c4")], BLACK);
    assert.equal(game.moveText(before, move, info), cutoff === "stay" ? null : "d5–c4 (−3)");
  }
});

test("removing cut-off stones: every stone is always joined to a chain, and games end", () => {
  const rng = seededRng(5);
  for (const size of [4, 5, 6]) for (const score of ["shortest", "bare"]) for (let g = 0; g < 30; g++) {
    const s = newGame(game, { size, reach: "adjacent", cutoff: "remove", score });
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s), move = randomMove(s, rng);
      assert.ok(legal.some((m) => String(m) === String(move)));
      game.applyMove(s, move);
      const seen = new Set();
      for (let i = 0; i < s.cells.length; i++) {
        if (!s.cells[i] || seen.has(i)) continue;
        const group = [i], edges = new Set();
        seen.add(i);
        for (const j of group) {
          s.board.cells[j].tags.edges.forEach((e) => edges.add(e));
          for (const n of s.board.neighbours[j]) if (s.cells[n] && !seen.has(n)) { seen.add(n); group.push(n); }
        }
        assert.ok((edges.has("N") && edges.has("S")) || (edges.has("W") && edges.has("E")));
      }
    }
    assert.equal(s.chain.length % 2, 1);
    if (score === "bare") assert.equal(s.cells.filter((v) => v).length, s.chain.length);
  }
});

test("the cut-off option means nothing with slides", () => {
  assert.equal(newGame(game, { size: 4, reach: "slide", cutoff: "remove" }).clear, false);
});
