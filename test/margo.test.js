import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/margo/game.js";
import { place, takeBack, hasFreedom } from "../games/margo/rules.js";
import { spaceOf, supported } from "../common/board/ball-stack.js";
import { newGame, replay } from "../common/engine.js";
import { seededRng, randInt } from "../common/rng.js";

const WHITE = 1, BLACK = 2;

// A start on a board of any size, also those too small to be offered.
const start = (size) => game.initialState(game.createBoard({ size }), { size });

// A position from its levels, lowest first, each drawn from the top row down
// with W, B and "." (rows and levels may stop short; the rest is empty).
function position(size, levels, turn) {
  const s = start(size), g = s.board.geometry;
  levels.forEach((rows, L) => rows.forEach((row, i) => [...row].forEach((ch, c) => {
    if (ch !== ".") s.balls[g.at(L, c, size - L - 1 - i)] = ch === "W" ? WHITE : BLACK;
  })));
  for (let p = g.holes; p < g.size; p++) if (s.balls[p]) assert.ok(supported(g, s.balls, p), "a ball hangs in the air");
  s.turn = turn;
  s.swapClosed = true;
  return s;
}
// The point at a level's column and row, counted from the top left, and moves.
const point = (s, L, c, row) => s.board.geometry.at(L, c, s.board.n - L - 1 - row);
const columnOf = (s, L, c, row) => s.board.geometry.column[point(s, L, c, row)];
const legal = (s, L, c, row) => game.legalMoves(s).some((m) => m[0] === columnOf(s, L, c, row));
function play(s, L, c, row) {
  assert.ok(legal(s, L, c, row), "the move is legal");
  return game.applyMove(s, [columnOf(s, L, c, row)]);
}
const sorted = (list) => [...list].sort((a, b) => a - b);

// The rules again, written out plainly, to check the fast ones against. Balls
// are kept in a Map by "level,x,y", in half cells, so that two levels up is the
// same x and y.
const at = (L, x, y) => `${L},${x},${y}`;
const plainKey = (g, p) => at(g.level[p], 2 * g.col[p] + g.level[p], 2 * g.row[p] + g.level[p]);
function plainBalls(g, balls) {
  const out = new Map();
  balls.forEach((v, p) => { if (v) out.set(plainKey(g, p), v); });
  return out;
}
function plainGroups(balls) {
  const linked = (a, b) => {
    const [L, x, y] = a.split(",").map(Number), [M, u, v] = b.split(",").map(Number);
    if (balls.get(a) !== balls.get(b)) return false;
    if (balls.has(at(L + 2, x, y)) || balls.has(at(M + 2, u, v))) return false;
    if (Math.abs(L - M) === 1) return Math.abs(x - u) === 1 && Math.abs(y - v) === 1;
    if (L !== M || Math.abs(x - u) + Math.abs(y - v) !== 2) return false;
    const mx = (x + u) / 2, my = (y + v) / 2, [dx, dy] = x === u ? [1, 0] : [0, 1];
    return !(balls.has(at(L + 1, mx + dx, my + dy)) && balls.has(at(L + 1, mx - dx, my - dy)));
  };
  const left = new Set(balls.keys()), groups = [];
  for (const start of balls.keys()) {
    if (!left.delete(start)) continue;
    const group = [start];
    for (const a of group) for (const b of left) if (linked(a, b)) { left.delete(b); group.push(b); }
    groups.push(group);
  }
  return groups;
}
function plainFree(balls, group, n) {
  return group.some((a) => {
    const [L, x, y] = a.split(",").map(Number);
    return L === 0 && [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => {
      const u = x + dx, v = y + dy;
      return u >= 0 && v >= 0 && u < 2 * n && v < 2 * n && !balls.has(at(0, u, v));
    });
  });
}
function plainPlace(balls, key, player, n) {
  balls.set(key, player);
  for (let who = 3 - player; ; who = 3 - who) {
    const dead = new Set(plainGroups(balls).filter((gr) => balls.get(gr[0]) === who && !plainFree(balls, gr, n)).flat());
    // What rests on a ball that stays, stays; what such a ball rests on too.
    const stays = [...balls.keys()].filter((k) => !dead.has(k));
    for (const k of stays) {
      const [L, x, y] = k.split(",").map(Number);
      for (const dx of [1, -1]) for (const dy of [1, -1]) if (dead.delete(at(L - 1, x + dx, y + dy))) stays.push(at(L - 1, x + dx, y + dy));
    }
    if (!dead.size) break;
    for (const k of dead) balls.delete(k);
  }
  return balls.has(key) && plainFree(balls, plainGroups(balls).find((gr) => gr.includes(key)), n);
}

test("margo: figure 2, a surrounded group is captured", () => {
  const s = position(6, [["......", "......", ".B....", "WWB...", "WWB...", "WWB..."]], BLACK);
  const info = play(s, 0, 0, 2);
  assert.equal(info.removed.length, 6);
  assert.equal(s.balls.filter((v) => v === WHITE).length, 0);
});

test("margo: figure 3, a ball on top keeps a group alive by a freedom elsewhere", () => {
  const s = position(6, [["......", "......", ".BW...", "WWB...", "WWB...", "WWB..."], [".....", ".....", ".W..."]], BLACK);
  assert.equal(play(s, 0, 0, 2).removed.length, 0);
});

test("margo: figure 4, pinned balls survive a capture", () => {
  const s = position(6, [["......", "......", ".B....", "WWB...", "WWB...", "WWB..."], [".....", ".....", ".....", ".B...", "WW..."]], BLACK);
  assert.equal(play(s, 0, 0, 2).removed.length, 6);
  const left = [];
  s.balls.forEach((v, p) => { if (v === WHITE) left.push(p); });
  assert.deepEqual(left, sorted([point(s, 0, 1, 3), point(s, 0, 1, 4)]));
});

test("margo: figure 5, an overpass cuts the balls under it", () => {
  // The lower black ball's one freedom goes with White's move.
  const s = position(6, [["......", "..B...", ".WBW..", ".WBW..", "......"], [".....", ".....", ".W..."]], WHITE);
  const g = s.board.geometry, low = point(s, 0, 2, 3);
  s.balls[point(s, 0, 2, 4)] = WHITE;
  assert.ok(hasFreedom(g, s.balls, low), "one ball over the join does not cut it");
  const info = play(s, 1, 2, 2);
  assert.ok(!hasFreedom(g, s.balls, low));
  assert.deepEqual(info.removed, [], "cut off, but pinned");
});

test("margo: figure 7, a ball under four is connected until another is put over it", () => {
  const s = position(5, [["WWB..", "BBB..", "BWW.."], ["WB..", "BW.."]], WHITE);
  const g = s.board.geometry, mid = point(s, 0, 1, 1);
  assert.ok(hasFreedom(g, s.balls, mid));
  s.balls[point(s, 2, 0, 0)] = WHITE;
  assert.ok(!hasFreedom(g, s.balls, mid));
});

test("margo: figure 10, a capture that leaves a zombie may still be suicide", () => {
  const rows = [["......", "WWB...", "WB.B..", "WWB..."]];
  const s = position(6, [...rows, [".....", "B....", "W...."]], WHITE);
  assert.ok(!legal(s, 0, 2, 2));
  // Without the white ball on top, the black group goes and leaves a freedom.
  const t = position(6, [...rows, [".....", "B...."]], WHITE);
  assert.equal(play(t, 0, 2, 2).removed.length, 2);
});

test("margo: a ball on top needs a freedom too", () => {
  const s = position(6, [[".B....", "BBB...", ".B...."]], WHITE);
  s.balls[point(s, 0, 0, 0)] = BLACK;
  assert.ok(!legal(s, 1, 0, 0), "White has no ball near");
  s.turn = BLACK;
  assert.ok(legal(s, 1, 0, 0));
});

test("margo: ko, and any earlier position with the same player to move", () => {
  const s = position(6, [["......", ".WB...", "WB.B..", ".WB..."]], WHITE);
  game.applyMove(s, [columnOf(s, 0, 5, 5)]);   // so that there is a history
  game.applyMove(s, [columnOf(s, 0, 5, 0)]);
  assert.equal(play(s, 0, 2, 2).removed.length, 1);
  assert.ok(!legal(s, 0, 1, 2), "Black cannot take back at once");
  play(s, 0, 4, 5);
  play(s, 0, 4, 0);
  assert.ok(legal(s, 0, 1, 2), "but may after other moves");
});

test("margo: revealed captures go on in turn", () => {
  const s = newGame(game, { size: 6 }), g = s.board.geometry;
  s.balls.set([..."21121102211122111121111121111111220102101012112122121100111000200021222002100000000100000000"].map(Number));
  const plain = plainBalls(g, s.balls);
  assert.ok(plainPlace(plain, plainKey(g, 6), WHITE, 6));
  const before = s.balls.slice(), waves = place(g, s.balls, 6, WHITE);
  assert.deepEqual(waves.map(sorted), [[0, 37, 62, 66, 68], [42], [7]]);
  assert.deepEqual(waves.map((w) => before[w[0]]), [BLACK, WHITE, BLACK]);
  assert.deepEqual([...plainBalls(g, s.balls)].sort(), [...plain].sort());
  takeBack(s.balls, 6, WHITE, waves);
  assert.deepEqual(s.balls, before);
});

test("margo: random games agree with the rules written out plainly", () => {
  const rng = seededRng(3), size = 4;
  for (let round = 0; round < 25; round++) {
    const s = start(size), g = s.board.geometry;
    const seen = new Set();
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s).filter(Array.isArray), ok = new Set(moves.map((m) => m[0]));
      const before = plainBalls(g, s.balls);
      for (let c = 0; c < g.columns; c++) {
        const p = spaceOf(g, s.balls, c);
        if (!supported(g, s.balls, p)) { assert.ok(!ok.has(c)); continue; }
        const after = new Map(before), free = plainPlace(after, plainKey(g, p), s.turn, size);
        const text = [...after].sort().join() + s.turn;
        assert.equal(ok.has(c), free && !seen.has(text));
      }
      const move = moves[randInt(rng, moves.length)], p = spaceOf(g, s.balls, move[0]), mine = s.turn;
      const want = new Map(before);
      plainPlace(want, plainKey(g, p), mine, size);
      game.applyMove(s, move);
      assert.deepEqual([...plainBalls(g, s.balls)].sort(), [...want].sort());
      seen.add([...want].sort().join() + mine);
    }
  }
});

test("margo: the player with more balls wins once the one to move has no move", () => {
  const rng = seededRng(2);
  for (let i = 0; i < 5; i++) {
    const s = newGame(game, { size: 6 });
    while (!game.outcome(s)) { const m = game.legalMoves(s).filter(Array.isArray); game.applyMove(s, m[randInt(rng, m.length)]); }
    const n = [0, 0, 0];
    s.balls.forEach((v) => n[v]++);
    assert.deepEqual(game.outcome(s), { winner: n[1] > n[2] ? 1 : n[2] > n[1] ? 2 : 0 });
    assert.match(game.outcomeLines(s)[0], /no legal move/);
  }
});

test("margo: a swap recolors White's ball where it lies", () => {
  const { state: s } = replay(game, {}, [[24], "swap"]);
  assert.equal(s.balls[24], BLACK);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("margo: the AI opens on the second line, and takes over an opening in the middle", () => {
  for (const size of [6, 7, 8, 9]) {
    const s = newGame(game, { size }), rng = seededRng(size), [c] = game.aiMove(s, { iterations: 5, rng });
    const line = (v) => Math.min(v, size - 1 - v);
    assert.equal(Math.min(line(c % size), line(Math.floor(c / size))), 1);
    game.applyMove(s, [c]);
    assert.ok(Array.isArray(game.aiMove(s, { iterations: 20, rng })));
  }
  const { state: s } = replay(game, {}, [[24]]);
  assert.equal(game.aiMove(s, { iterations: 5, rng: seededRng(1) }), "swap");
});

test("margo: the AI saves itself by a capture", () => {
  // White's seven balls have one freedom left, and Black's four next to them too.
  const s = position(6, [["WWWWB.", "BBB.B.", "WWWWB.", "BBBBB."]], WHITE);
  const move = game.aiMove(s, { iterations: 3000, rng: seededRng(4) });
  assert.deepEqual(move, [columnOf(s, 0, 3, 1)]);
});

test("margo: a click means the nearest place a ball can rest", () => {
  const s = position(6, [["......", "......", "......", "......", "WB....", "BW...."]], WHITE);
  assert.equal(game.clickCell(s, 0.3, -0.3), 36, "the gap, though balls cover it");
  assert.equal(game.clickCell(s, 0, 0), -1);
  assert.equal(game.clickCell(s, 3.4, -3.3), 3 * 6 + 3);
});
