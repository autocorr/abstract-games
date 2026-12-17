import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ayu/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, movesOf, hashOf, settle } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const has = (s, a, b) => s.moves.some((m) => moveKey(m) === moveKey([sq(s, a), sq(s, b)]));
const targets = (s, from) => s.moves.filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const stones = (s, p) => s.board.cells.filter((c) => s.cells[c.id] === p).map((c) => c.tags.name).sort();

function position({ black = [], white = [], turn = BLACK, size = 9 }) {
  const s = newGame(game, { size });
  s.cells.fill(0);
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  s.turn = turn;
  [s.ha, s.hb] = hashOf(s.cells, turn);
  s.seen = [];
  s.swapClosed = true;
  settle(s);
  return s;
}

test("Black starts on even columns of odd rows, White on odd columns of even rows; Black moves first", () => {
  const s = newGame(game, { size: 9 });
  const black = stones(s, BLACK), white = stones(s, WHITE);
  assert.equal(black.length, 20);
  assert.equal(white.length, 20);
  assert.ok(black.includes("b1") && black.includes("h9") && !black.includes("a1"));
  assert.ok(white.includes("a2") && white.includes("i8") && !white.includes("b2"));
  assert.equal(game.toMove(s), BLACK);
  // Each stone steps toward a neighbor two points away along a line.
  assert.deepEqual(targets(s, "b1"), ["b2", "c1"]);
  assert.deepEqual(targets(s, "d3"), ["c3", "d2", "d4", "e3"]);
  assert.equal(s.moves.length, 62);
});

test("a move must shorten the distance to the closest friendly group", () => {
  // b2 is two empty points from e2 (c2, d2) and four from b7.
  const s = position({ black: ["b2", "e2", "b7"], white: ["a5"] });
  assert.deepEqual(targets(s, "b2"), ["c2"]);
  // b7 is four from b2 (b3 to b6), its closest.
  assert.deepEqual(targets(s, "b7"), ["b6"]);
  assert.ok(!has(s, "b2", "b3"));
  assert.ok(!has(s, "b2", "b1"));
});

test("the path may bend round enemy stones", () => {
  // d4 is walled off from d6 by White's d5; the shortest paths go round it.
  const s = position({ black: ["d4", "d6"], white: ["d5"] });
  assert.deepEqual(targets(s, "d4"), ["c4", "e4"]);
  assert.deepEqual(targets(s, "d6"), ["c6", "e6"]);
});

test("the group must stay whole; any stone that keeps it so may move", () => {
  // c3-d3-e3 heads for g3 through f3. Only c3 can go there: without e3
  // or d3, the stones left would not form one group.
  const s = position({ black: ["c3", "d3", "e3", "g3"], white: ["a9"] });
  assert.deepEqual(targets(s, "c3"), ["f3"]);
  assert.deepEqual(targets(s, "d3"), []);
  assert.deepEqual(targets(s, "e3"), []);
});

test("you win if you cannot move: one group, or no free path between your groups", () => {
  const one = position({ black: ["a1", "b1"], white: ["e5", "g5"], turn: BLACK });
  assert.deepEqual(game.outcome(one), { winner: BLACK });
  assert.equal(one.reason, "united");

  // White's b1 and a2 shut Black's a1 in.
  const walled = position({ black: ["a1", "c1"], white: ["b1", "a2", "e5"], turn: BLACK });
  assert.deepEqual(game.outcome(walled), { winner: BLACK });
  assert.equal(walled.reason, "blocked");

  // Merging your last two groups wins on your next turn, when you cannot move.
  const s = position({ black: ["a1", "c1"], white: ["e5", "g5", "e9"], turn: BLACK });
  game.applyMove(s, [sq(s, "a1"), sq(s, "b1")]);
  assert.equal(game.outcome(s), null);
  game.applyMove(s, s.moves[0]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("a repeated position with the same player to move is a draw", () => {
  const s = position({ black: ["a1", "d1"], white: ["a5", "d5"], turn: BLACK });
  const after = position({ black: ["b1", "d1"], white: ["a5", "d5"], turn: WHITE });
  s.seen = [...s.seen, internals.keyOf(after.ha, after.hb)];
  game.applyMove(s, [sq(s, "a1"), sq(s, "b1")]);
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");
});

test("swap: colors exchanged, board reflected across the a1 diagonal, Black to move", () => {
  const s = newGame(game, { size: 9 });
  game.applyMove(s, [sq(s, "b1"), sq(s, "c1")]);
  assert.ok(game.legalMoves(s).includes("swap"));
  game.applyMove(s, "swap");
  assert.equal(game.toMove(s), BLACK);
  // Black's c1 is now White's a3; the rest is the starting layout.
  assert.equal(s.cells[sq(s, "a3")], WHITE);
  assert.equal(s.cells[sq(s, "a2")], 0);
  assert.equal(stones(s, BLACK).length, 20);
  assert.ok(stones(s, BLACK).includes("b1"));
  assert.ok(!game.legalMoves(s).includes("swap"));
});

// The rule as written: the distance from a group to its closest friendly
// group (0 once merged), before and after each candidate move.
function bruteMoves(board, cells, p) {
  const nb = (c) => board.neighbours[c];
  const groupOf = (cs, c) => {
    const g = new Set([c]), todo = [c];
    while (todo.length) for (const n of nb(todo.pop())) if (cs[n] === p && !g.has(n)) { g.add(n); todo.push(n); }
    return g;
  };
  const distance = (cs, g) => {
    let frontier = [], seen = new Set(g);
    for (const c of g) for (const n of nb(c)) {
      if (cs[n] === p && !g.has(n)) return 0;
      if (!cs[n] && !seen.has(n)) { seen.add(n); frontier.push(n); }
    }
    for (let d = 1; frontier.length; d++) {
      const next = [];
      for (const c of frontier) for (const n of nb(c)) {
        if (cs[n] === p && !g.has(n)) return d;
        if (!cs[n] && !seen.has(n)) { seen.add(n); next.push(n); }
      }
      frontier = next;
    }
    return Infinity;
  };
  const out = [];
  for (let s0 = 0; s0 < cells.length; s0++) {
    if (cells[s0] !== p) continue;
    const g = groupOf(cells, s0), before = distance(cells, g);
    const adj = new Set();
    for (const c of g) for (const n of nb(c)) if (!cells[n]) adj.add(n);
    for (const t of adj) {
      const cs = cells.slice();
      cs[s0] = 0; cs[t] = p;
      const moved = new Set(g); moved.delete(s0); moved.add(t);
      const whole = groupOf(cs, t);
      if (![...moved].every((c) => whole.has(c))) continue;
      if (distance(cs, moved) < before) out.push(`${s0}-${t}`);
    }
  }
  return out.sort();
}

test("moves match the rule as written over random games", () => {
  let positions = 0;
  for (const size of [9, 11]) for (let seed = 1; seed <= 6; seed++) {
    const rng = seededRng(seed), s = newGame(game, { size });
    s.swapClosed = true;
    while (!game.outcome(s)) {
      assert.deepEqual(s.moves.map(moveKey).sort(), bruteMoves(s.board, s.cells, s.turn));
      positions++;
      game.applyMove(s, s.moves[Math.floor(rng() * s.moves.length)]);
    }
    assert.notEqual(game.outcome(s).winner, 0);
  }
  assert.ok(positions > 300);
});

test("playouts end in a win and leave the state consistent", () => {
  for (let seed = 0; seed < 20; seed++) {
    const s = newGame(game, { size: 11 });
    const w = game.playout(s, seededRng(seed));
    assert.ok(w === BLACK || w === WHITE);
    assert.deepEqual(movesOf(s.board, s.cells, w), []);
  }
});
