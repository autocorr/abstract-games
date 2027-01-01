import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/akron/game.js";
import { supported } from "../common/board/ball-stack.js";
import { geometry, connected, dropsFrom, eachMove, lift, unlift } from "../games/akron/rules.js";
import { searchBoard } from "../games/akron/ai.js";
import { boardSearch } from "../common/ai/board-search.js";
import { newGame, replay, moveKey } from "../common/engine.js";
import { seededRng, randInt } from "../common/rng.js";

const BLACK = 1, WHITE = 2;

// A position from its levels, lowest first, each drawn from the top row down
// with B, W and "." (a level's rows may stop short; the rest is empty).
function position(size, levels, turn, pile = [0, 5, 5]) {
  const s = newGame(game, { size }), g = s.board.geometry;
  levels.forEach((rows, L) => rows.forEach((row, i) => [...row].forEach((ch, c) => {
    if (ch !== ".") s.balls[g.at(L, c, size - L - 1 - i)] = ch === "B" ? BLACK : WHITE;
  })));
  for (let p = g.holes; p < g.size; p++) if (s.balls[p]) assert.ok(supported(g, s.balls, p), "a ball hangs in the air");
  s.turn = turn;
  s.pile = pile.slice();
  s.swapClosed = true;
  return s;
}
// The point at a level's column and row, counted from the top left.
const point = (s, L, c, row) => s.board.geometry.at(L, c, s.board.n - L - 1 - row);
function targets(s, from) {
  const g = s.board.geometry, out = [];
  eachMove(g, s.balls, s.turn, (p, q) => { if (p === from) out.push(q); });
  return out.sort((a, b) => a - b);
}
const play = (s, from, to) => game.applyMove(s, [s.board.geometry.column[from], s.board.geometry.column[to]]);

test("akron: an added ball goes only in an empty hole, from a pile of half the holes", () => {
  const s = newGame(game);
  assert.deepEqual(s.pile, [0, 32, 32]);
  assert.equal(game.legalMoves(s).length, 64);
  game.applyMove(s, [0]);
  assert.deepEqual(s.pile, [0, 31, 32]);
  assert.ok(!game.legalMoves(s).some((m) => m.length === 1 && (m[0] === 0 || m[0] >= 64)));
});

test("akron: figure 2, all the moves of ball a", () => {
  const s = position(10, [[
    "..........",
    "..BWWB..W.",
    "..WBWBWW..",
    "..W.WWBB..",
  ], [
    ".........",
    ".........",
    ".....W...",
  ]], WHITE);
  const a = point(s, 0, 4, 3);
  const want = [[0, 3, 0], [0, 4, 0], [0, 6, 1], [0, 7, 1], [0, 8, 2], [0, 5, 4], [1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 6, 2]];
  assert.deepEqual(targets(s, a), want.map(([L, c, r]) => point(s, L, c, r)).sort((x, y) => x - y));
});

test("akron: figure 3, the ball over the one that moves drops into its place", () => {
  const s = position(6, [["WB....", "WB...."], ["W....."]], BLACK);
  const a = point(s, 0, 1, 0), b = point(s, 1, 0, 0), to = point(s, 0, 2, 1);
  const info = play(s, a, to);
  assert.deepEqual(info.drops, [b]);
  assert.equal(s.balls[a], WHITE);
  assert.equal(s.balls[b], 0);
  assert.equal(s.balls[to], BLACK);
});

test("akron: a ball that holds up two cannot move", () => {
  const s = position(6, [["WBW...", "WBW..."], ["WW..."]], BLACK);
  assert.equal(dropsFrom(s.board.geometry, s.balls, point(s, 0, 1, 0)), null);
  assert.deepEqual(targets(s, point(s, 0, 1, 0)), []);
});

test("akron: figure 4, a ball over the middle joins two groups and keeps the others apart", () => {
  const s = position(6, [["......", "..WWBB", "BBBBWW", "......"]], WHITE);
  const a = point(s, 1, 3, 1);
  const near = () => targets(s, point(s, 0, 2, 1));
  assert.ok(!near().includes(point(s, 0, 4, 3)), "not connected yet");
  s.balls[a] = WHITE;
  assert.ok(near().includes(point(s, 0, 4, 3)), "connected by the ball on top");
});

test("akron: figures 5 and 6, an upper crossing cuts a lower one", () => {
  // White runs down the third column but for its top hole, Black across.
  const s = position(6, [
    ["......", "..WB..", ".WWB..", "BBWBBB", "..W...", "..W..."],
    [".....", ".....", "..B..", "....."],
  ], BLACK);
  const g = s.board.geometry, top = point(s, 0, 2, 0);
  const whiteJoined = () => { s.balls[top] = WHITE; const yes = connected(g, s.balls, WHITE); s.balls[top] = 0; return yes; };
  assert.ok(whiteJoined(), "one ball over the chain does not cut it");
  assert.ok(!connected(g, s.balls, BLACK));
  play(s, point(s, 0, 3, 1), point(s, 1, 1, 2));
  assert.ok(!whiteJoined(), "two side by side do");
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("akron: a ball two levels up cuts off the one under it", () => {
  const s = position(6, [
    ["......", "..W...", "..WB..", ".BWB..", "..W..."],
  ], WHITE);
  const g = s.board.geometry, mid = point(s, 0, 2, 2);
  for (const c of [1, 2]) for (const r of [1, 2]) s.balls[point(s, 1, c, r)] = BLACK;
  for (const [c, r] of [[1, 1], [1, 2], [1, 3], [3, 1]]) if (!s.balls[point(s, 0, c, r)]) s.balls[point(s, 0, c, r)] = BLACK;
  s.balls[point(s, 2, 1, 1)] = BLACK;
  assert.equal(g.over[mid], point(s, 2, 1, 1));
  assert.deepEqual(targets(s, mid), []);
});

test("akron: figure 7, a cascade of two drops keeps the group together", () => {
  const s = position(6, [
    ["BWW...", "WBBB..", "BBB..."],
    ["BW...", "WW..."],
    ["B..."],
  ], BLACK);
  const a = point(s, 0, 2, 2), to = point(s, 0, 3, 2);
  assert.ok(targets(s, a).includes(to));
  const info = play(s, a, to);
  assert.deepEqual(info.drops, [point(s, 1, 1, 1), point(s, 2, 0, 0)]);
  assert.equal(s.balls[a], WHITE);
  assert.equal(s.balls[point(s, 1, 1, 1)], BLACK);
  assert.equal(s.balls[point(s, 2, 0, 0)], 0);
});

test("akron: figure 8, a cascade of three, and no move to the top it leaves", () => {
  const s = position(6, [
    [".WWBW.", ".WWWW.", ".BWBW.", ".WWWW."],
    [".WWB.", ".WWB.", ".BBB."],
    [".WW.", ".WW."],
    [".W."],
  ], WHITE);
  const a = point(s, 0, 4, 3), top = point(s, 3, 1, 0), to = point(s, 0, 0, 3);
  const moves = targets(s, a);
  assert.ok(!moves.includes(top));
  assert.deepEqual(dropsFrom(s.board.geometry, s.balls, a), [point(s, 1, 3, 2), point(s, 2, 2, 1), top]);
  assert.ok(moves.includes(to));
  play(s, a, to);
  assert.equal(s.balls[a], BLACK);
  assert.equal(s.balls[point(s, 1, 3, 2)], WHITE);
  assert.equal(s.balls[point(s, 2, 2, 1)], WHITE);
  assert.equal(s.balls[top], 0);
});

test("akron: figure 9, a cut ball has one destination, where it was connected before", () => {
  const s = position(6, [["......", ".WB...", ".BB...", ".WW..."], [".....", ".W...", ".W..."]], BLACK);
  assert.deepEqual(targets(s, point(s, 0, 2, 1)), [point(s, 0, 3, 2)]);
});

test("akron: uncovering the enemy's chain loses at once, and the ball is not put down", () => {
  const s = position(6, [
    ["..W...", "..WB..", ".BWB..", "BBWBB.", "..W...", "..W..."],
    [".....", ".....", ".BB..", "....."],
  ], BLACK);
  const g = s.board.geometry, from = point(s, 1, 1, 2), to = point(s, 0, 4, 2);
  assert.ok(!connected(g, s.balls, WHITE));
  assert.ok(targets(s, from).includes(to));
  play(s, from, to);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.balls[to], 0);
  assert.match(game.outcomeLines(s)[0], /Black lifted/);
});

test("akron: a player with no ball to add or move loses", () => {
  const s = position(6, [["W.....", "......", "..B...", "..B..."]], BLACK, [0, 0, 0]);
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("akron: the third time a position comes up is a draw", () => {
  const s = position(6, [["WW....", "......", "......", "BB...."]], BLACK);
  const at = (c, r) => point(s, 0, c, r);
  const there = () => { play(s, at(1, 3), at(0, 4)); play(s, at(1, 0), at(0, 1)); };
  const back = () => { play(s, at(0, 4), at(1, 3)); play(s, at(0, 1), at(1, 0)); };
  there(); back(); there(); back();
  assert.equal(game.outcome(s), null);
  play(s, at(1, 3), at(0, 4));
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("akron: a swap mirrors the ball across the diagonal and hands over the piles", () => {
  const { state: s } = replay(game, {}, [[3], "swap"]);   // d1
  assert.equal(s.balls[3 * 8], WHITE);   // a4
  assert.equal(s.balls[3], 0);
  assert.deepEqual(s.pile, [0, 32, 31]);
  assert.equal(game.toMove(s), BLACK);
});

test("akron: a click picks the ball seen there, or a gap that a chosen ball can go to", () => {
  const s = position(6, [["......", "......", "......", "......", "WB....", "BW...."], [".....", ".....", ".....", ".....", "....."]], WHITE);
  // The middle of four holes: nothing is there but the corners of balls.
  assert.ok(game.clickCell(s, 0.45, -0.45, []) < 36);
  assert.equal(game.clickCell(s, 0.45, -0.45, [1]), 36);
  assert.equal(game.clickCell(s, 3.4, -3.4, []), 3 * 6 + 3, "the nearest hole");
  s.balls[s.board.geometry.at(1, 0, 0)] = WHITE;
  assert.equal(game.clickCell(s, 0.2, -0.2, []), 36, "the ball on top");
});

test("akron: the search's board plays and takes back the same moves as the game", () => {
  const rng = seededRng(5);
  for (let round = 0; round < 12; round++) {
    const s = newGame(game, { size: 6 }), b = searchBoard(s), g = s.board.geometry, path = [];
    const keys = [[b.key1(), b.key2()]];
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s).filter(Array.isArray), m = moves[randInt(rng, moves.length)];
      game.applyMove(s, m);
      const code = m[0] | m[m.length - 1] << 8;
      b.play(code);
      path.push(code);
      keys.push([b.key1(), b.key2()]);
      if (s.reason === "uncovered") break;   // the game leaves that ball out
      assert.deepEqual(b.balls, s.balls);
      const fresh = searchBoard(s);
      assert.deepEqual([fresh.key1(), fresh.key2()], [b.key1(), b.key2()]);
      for (let p = 0; p < g.holes; p++) assert.ok(s.balls[p] <= 2);
    }
    assert.ok(s.reason === "stuck" || s.reason === "repetition" || b.verdict(0) !== null);
    while (path.length) {
      keys.pop();
      b.unplay(path.pop());
      assert.deepEqual([b.key1(), b.key2()], keys[keys.length - 1]);
    }
    assert.ok(b.balls.every((v) => v === 0));
  }
});

test("akron: lifting a ball and putting it back changes nothing", () => {
  const s = position(6, [["BWW...", "WBBB..", "BBB..."], ["BW...", "WW..."], ["B..."]], BLACK);
  const g = s.board.geometry, a = point(s, 0, 2, 2), before = s.balls.slice(), drops = dropsFrom(g, s.balls, a);
  lift(s.balls, a, drops);
  assert.notDeepEqual(s.balls, before);
  unlift(s.balls, a, drops, BLACK);
  assert.deepEqual(s.balls, before);
});

test("akron: the AI wins at once, over the top if it must, and blocks", () => {
  // Black needs one more ball in the fourth row.
  const s = position(6, [["......", "......", "BBB.BB", "WW.WW."]], BLACK);
  const best = (t) => { const [a, b] = boardSearch(searchBoard(t), { timeMs: 200, maxDepth: 3, rng: seededRng(1) }); return a === b ? [a] : [a, b]; };
  const gap = point(s, 0, 3, 2);
  assert.deepEqual(best(s), [gap]);
  s.turn = WHITE;
  const reply = best(s);
  game.applyMove(s, reply);
  assert.ok(!game.legalMoves(s).some((m) => { const t = game.clone(s); game.applyMove(t, m); return game.outcome(t)?.winner === BLACK; }), `${moveKey(reply)} blocks`);
  // A deadlock only a ball on top resolves (figure 4).
  const up = position(6, [["......", "..B...", "BBBWW.", "WWWBBB"]], BLACK, [0, 5, 5]);
  const m = best(up);
  game.applyMove(up, m);
  assert.deepEqual(game.outcome(up), { winner: BLACK });
  assert.equal(up.balls[point(up, 1, 2, 2)], BLACK);
});

test("akron: the AI opens on Black's own edge, and its White may swap", () => {
  for (const size of [6, 8, 10]) {
    const s = newGame(game, { size }), move = game.aiMove(s, { timeMs: 10, rng: seededRng(size) });
    assert.ok([0, size - 1].includes(move[0] % size));
    game.applyMove(s, move);
    const reply = game.aiMove(s, { timeMs: 20, rng: seededRng(1) });
    assert.ok(game.legalMoves(s).some((m) => moveKey(m) === moveKey(reply)));
  }
});
