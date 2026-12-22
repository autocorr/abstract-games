import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/broadcast/game.js";
import { newGame, resolveOptions, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { worthDoubling } from "../common/match-play.js";
import { rollout, shouldDouble, shouldTake } from "../games/broadcast/ai.js";
import { seededRng } from "../common/rng.js";

const { turnOptions, sowPaths, cornersOf, cornerMarks } = internals;

const tri = (size = 7, swap = "off", freeSows = 0) => newGame(game, { shape: "triangle", size, swap, freeSows });
const hex = (size = 4, swap = "off", freeSows = 0) => newGame(game, { shape: "hexagon", size, swap, freeSows });
const at = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;

// Roll the two dice of a turn.
function roll(s, a, b) {
  game.applyMove(s, `roll:${a}`);
  game.applyMove(s, `roll:${b}`);
}

// Put a stack (bottom to top) on a cell.
function stack(s, id, players) {
  s.stacks[id] = players.slice();
  s.tops[id] = players.length ? players[players.length - 1] : 0;
}

// Fill every cell with one checker, alternating owners.
function fill(s) {
  for (let id = 0; id < s.board.size; id++) stack(s, id, [1 + (id % 2)]);
}

test("board sizes depend on the shape", () => {
  assert.deepEqual(resolveOptions(game, {}), { shape: "triangle", size: 7, freeSows: 1, swap: "on", match: 1 });
  assert.equal(resolveOptions(game, { shape: "hexagon", size: 9 }).size, 6);
  assert.equal(resolveOptions(game, { shape: "hexagon", size: 3 }).size, 3);
});

test("three corners score, shaded darker: a triangle's all, a hexagon's every other", () => {
  for (const s of [tri(3), tri(7), tri(10), hex(3), hex(6)]) {
    const { board } = s;
    assert.equal(board.corners.length, 3);
    for (const scheme of Object.values(game.colorSchemes)) {
      const fills = board.cells.map((c) => scheme.cellFill(c));
      const corner = fills[board.corners[0]];
      assert.ok(board.corners.every((id) => fills[id] === corner));
      assert.equal(fills.filter((f) => f === corner).length, 3, "only the scoring corners");
    }
  }
  // Hexagon: NE, W and SE; no two of them adjacent corners.
  const { board } = hex(4);
  assert.deepEqual(board.corners.map((id) => board.cells[id].tags.name).sort(), ["a4", "d7", "g1"]);
  for (const id of board.corners) assert.equal(board.cells[id].tags.edges.length, 2);
});

test("corner marks wrap the scoring corners, off the board, and are optional", () => {
  const len = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Triangle: a chevron of two half edges; hexagon: three edges, the ends halved.
  for (const [s, per] of [[tri(7), 2], [hex(4), 3]]) {
    const segs = cornerMarks(s.board);
    assert.equal(segs.length, 3 * per);
    for (let i = 0; i < 3; i++) {
      const run = segs.slice(i * per, (i + 1) * per);
      const c = s.board.cells[s.board.corners[i]];
      for (let j = 1; j < per; j++) assert.deepEqual(run[j][0], run[j - 1][1], "one unbroken line");
      // A unit hexagon's edge is 1; the marks stand a little further out.
      assert.ok(Math.abs(len(run[0]) - len(run[per - 1])) < 1e-9, "ends alike");
      assert.ok(len(run[0]) > 0.5 && len(run[0]) < 0.7, "ends halved");
      for (const seg of run.slice(1, -1)) assert.ok(len(seg) > 1 && len(seg) < 1.4, "middle edges whole");
      // Every point lies outside the cell (its circumradius is 1).
      for (const [p, q] of run) for (const [x, y] of [p, q]) assert.ok(Math.hypot(x - c.x, y - c.y) > 0.99);
    }
  }
  const [decor] = game.boardDecor(hex().board);
  assert.equal(decor.optional, true);
  assert.equal(game.optionalDecor, "Corner marks");
});

test("Setup: one color scheme, and the board size", () => {
  assert.deepEqual(Object.keys(game.colorSchemes), ["brown"]);
  assert.equal(game.options.size.label, "Board size");
});

test("corner marks are black, or white on the dark theme", () => {
  const board = hex().board;
  for (const scheme of Object.values(game.colorSchemes)) {
    assert.equal(game.boardDecor(board, scheme)[0].stroke, "#111");
    assert.equal(game.boardDecor(board, { ...scheme, ...scheme.dark })[0].stroke, "#ffffff");
  }
});

test("White may swap before their first roll", () => {
  const s = tri(7, "on");
  roll(s, 4, 4);
  game.applyMove(s, [10]);
  assert.equal(game.toMove(s), 2);
  assert.deepEqual(game.legalMoves(s), ["keep", "swap"]);
  assert.deepEqual(game.chanceView(s), []);
  game.applyMove(s, "swap");
  assert.deepEqual(s.stacks[10], [2]);
  assert.equal(s.tops[10], 2);
  assert.equal(s.turn, 1);
  assert.equal(game.toMove(s), 0);
  // Black rolls and moves on; the swap is not offered again.
  roll(s, 2, 2);
  game.applyMove(s, [11]);
  assert.equal(game.toMove(s), 0);
});

test("keeping goes on to White's roll", () => {
  const s = tri(7, "on");
  roll(s, 3, 3);
  game.applyMove(s, [10]);
  game.applyMove(s, "keep");
  assert.equal(game.toMove(s), 0);
  roll(s, 5, 5);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("the dice panel shows the difference once both dice are rolled", () => {
  const s = tri();
  game.applyMove(s, "roll:2");
  assert.equal(game.chanceView(s)[0].result, undefined);
  game.applyMove(s, "roll:6");
  assert.equal(game.chanceView(s)[0].result, "difference 4");
});

test("a double places on a vacant cell, even with stacks to sow or cap", () => {
  const s = tri(9);
  const a = at(s, "c5");
  stack(s, a, [1]);
  roll(s, 4, 4);
  assert.equal(game.toMove(s), 1);
  const legal = game.legalMoves(s);
  assert.ok(legal.every((m) => m.length === 1 && m[0] !== a));
  assert.equal(legal.length, s.board.size - 1);
  game.applyMove(s, [5]);
  assert.deepEqual(s.stacks[5], [1]);
  assert.equal(game.toMove(s), 0);
  assert.equal(s.turns, 1);
});

test("otherwise sow a stack of exactly the difference that you cap", () => {
  const s = tri(9);
  const a = at(s, "c5"), b = at(s, "d7"), c = at(s, "b3"), d = at(s, "e6");
  stack(s, a, [2, 1, 1]);     // height 3, Black caps
  stack(s, b, [1, 1, 2]);     // height 3, White caps: not Black's
  stack(s, c, [1, 1, 1, 1]);  // height 4: not the difference
  stack(s, d, [1, 1]);        // height 2: not the difference
  roll(s, 2, 5);
  assert.deepEqual(turnOptions(s), { kind: "sow", ids: [a] });
  const legal = game.legalMoves(s);
  assert.ok(legal.length > 0 && legal.every((m) => m[0] === a && m.length === 4));
  assert.match(game.turnHint(s), /sow a stack of 3/);
  assert.deepEqual(game.markers(s).filter((m) => m.kind === "target").map((m) => m.id), [a]);
});

test("with no stack of the difference, cap one of your own stacks", () => {
  const s = tri(9);
  const a = at(s, "c5"), b = at(s, "d7"), c = at(s, "b3");
  stack(s, a, [2, 1]);
  stack(s, b, [1, 2]);   // White's
  stack(s, c, [1]);
  roll(s, 1, 6);
  const mine = [a, c].sort((x, y) => x - y);
  assert.deepEqual(turnOptions(s), { kind: "cap", ids: mine });
  assert.deepEqual(game.legalMoves(s).map(([id]) => id), mine);
  assert.match(game.turnHint(s), /caps no stack of 5: cap one of your stacks/);
  game.applyMove(s, [a]);
  assert.deepEqual(s.stacks[a], [2, 1, 1]);
});

test("capping no stack at all, a non-double places", () => {
  const s = tri();
  roll(s, 1, 6);
  assert.equal(turnOptions(s).kind, "place");
  assert.equal(game.legalMoves(s).length, s.board.size);
  assert.match(game.turnHint(s), /caps no stack: place/);
});

test("a free sow sows any stack you cap up to five tall, instead of the roll", () => {
  const s = tri(9, "off", 2);
  const a = at(s, "c5"), b = at(s, "d7"), c = at(s, "b3"), d = at(s, "e6");
  stack(s, a, [1, 1, 1, 1, 1, 1]);   // too tall
  stack(s, b, [2, 1, 1, 1, 1]);      // five
  stack(s, c, [1, 2]);               // White's
  stack(s, d, [1]);
  roll(s, 1, 6);   // only a cap
  assert.ok(game.legalMoves(s).includes("free"));
  assert.equal(game.moveLabel(s, "free"), "Free sow (2 left)");
  assert.match(game.turnHint(s), /Or spend a free sow \(2 left\)/);
  game.applyMove(s, "free");
  assert.equal(game.toMove(s), 1);
  assert.match(game.turnHint(s), /free sow/);
  const legal = game.legalMoves(s);
  assert.deepEqual([...new Set(legal.map((m) => m[0]))].sort((x, y) => x - y), [b, d].sort((x, y) => x - y));
  assert.ok(legal.every((m) => m.length === s.stacks[m[0]].length + 1));
  assert.deepEqual(game.markers(s).filter((m) => m.kind === "target").map((m) => m.id).sort(), [b, d].sort());
  const path = legal.find((m) => m[0] === d);
  game.applyMove(s, path);
  assert.deepEqual(s.stacks[d], [1]);
  assert.deepEqual(s.stacks[path[1]], [1]);
  assert.deepEqual(s.free, [0, 1, 2]);
  assert.equal(game.toMove(s), 0);
  assert.equal(s.turn, 2);
  assert.equal(game.scoreSummary(s, 1).sub, "1 free · corners");
});

test("free sows run out and need a stack to sow", () => {
  const s = tri(7, "off", 1);
  roll(s, 1, 2);
  assert.ok(!game.legalMoves(s).includes("free"), "no stack yet");
  game.applyMove(s, [3]);
  roll(s, 2, 2);
  game.applyMove(s, [20]);
  roll(s, 1, 5);
  game.applyMove(s, "free");
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.deepEqual(s.free, [0, 0, 1]);
  roll(s, 3, 3);
  assert.ok(game.legalMoves(s).includes("free"), "White still has one");
  game.applyMove(s, [21]);
  roll(s, 1, 5);
  assert.ok(!game.legalMoves(s).includes("free"), "none left");
  assert.equal(game.scoreSummary(s, 1).sub, "0 free · corners");
  assert.equal(tri().free[1], 0);
  assert.equal(game.scoreSummary(tri(), 1).sub, "corners");
});

test("a free sow cannot stand in for a placement: a double on a full board still ends it", () => {
  const s = tri(7, "off", 3);
  fill(s);   // Black caps every even cell, each one tall
  assert.ok(internals.freeSowable(s).length > 0);
  roll(s, 4, 4);
  assert.ok(game.outcome(s));
  assert.deepEqual(game.legalMoves(s), []);
});

test("a swap swaps the free sows left", () => {
  const s = tri(7, "on", 2);
  roll(s, 1, 1);
  game.applyMove(s, [10]);
  s.free[1] = 1;
  game.applyMove(s, "swap");
  assert.deepEqual(s.free, [0, 2, 1]);
});

test("paths never step straight back but may revisit cells", () => {
  const s = tri(10);
  const o = at(s, "d7");   // three rows from every side
  const paths = sowPaths(s.board, o, 3);
  assert.equal(paths.length, 6 * 5 * 5);
  for (const p of paths) for (let i = 2; i < p.length; i++) assert.notEqual(p[i], p[i - 2]);
  // A triangle of three mutual neighbours brings the path back to its origin.
  assert.ok(paths.some((p) => p[3] === o));
  // At the apex (two neighbours) the first two steps are forced round.
  assert.ok(sowPaths(s.board, at(s, "a1"), 3).every((p) => p[2] !== at(s, "a1")));
});

test("sowing leaves a new checker, drops the bottom first and the cap last", () => {
  const s = tri(9);
  const [o, x, y, z] = [at(s, "c5"), at(s, "c6"), at(s, "d7"), at(s, "d6")];
  stack(s, o, [2, 2, 1]);
  stack(s, y, [2]);
  roll(s, 4, 1);
  const move = [o, x, y, z];
  assert.ok(game.legalMoves(s).some((m) => moveKey(m) === moveKey(move)));
  game.applyMove(s, move);
  assert.deepEqual(s.stacks[o], [1]);
  assert.deepEqual(s.stacks[x], [2]);
  assert.deepEqual(s.stacks[y], [2, 2]);
  assert.deepEqual(s.stacks[z], [1]);
  assert.equal(s.tops[o], 1);
});

test("a sow that comes back to its origin lands on the checker left there", () => {
  const s = tri(9);
  const o = at(s, "c5");
  stack(s, o, [2, 1, 1]);
  roll(s, 5, 2);
  const loop = sowPaths(s.board, o, 3).find((p) => p[3] === o);
  game.applyMove(s, loop);
  assert.deepEqual(s.stacks[o], [1, 1]);
});

test("a double on a full board ends the game; the corner majority wins", () => {
  const corners = (s, owners) => s.board.corners.forEach((id, i) => stack(s, id, owners[i]));
  const s = tri(7);
  fill(s);
  corners(s, [[1], [1, 2], [2, 2, 1]]);
  assert.deepEqual([cornersOf(s, 1), cornersOf(s, 2)], [2, 1]);
  // A non-double still has moves: sow or cap.
  roll(s, 2, 3);
  assert.equal(game.outcome(s), null);
  assert.ok(game.legalMoves(s).length > 0);

  const t = tri(7);
  fill(t);
  corners(t, [[2], [1, 2], [2, 2, 1]]);
  roll(t, 3, 3);
  assert.deepEqual(game.outcome(t), { winner: 2 });
  assert.deepEqual(game.legalMoves(t), []);
  assert.match(game.outcomeLines(t, game.outcome(t))[0], /full and Black rolled a double/);
  // The final dice stay on show.
  assert.equal(game.chanceView(t)[0].result, "difference 0");
});

test("random playouts fill the board and end with a winner", () => {
  const rng = seededRng(5);
  for (const make of [() => tri(3, "on"), () => tri(7, "on"), () => hex(3, "on"), () => hex(5, "on"), () => tri(7, "on", 2)]) {
    for (let i = 0; i < 20; i++) {
      const s = make();
      const size = `${s.board.shape} ${s.board.size}`;
      const w = game.playout(s, rng);
      assert.ok(w === 1 || w === 2, `size ${size}: winner ${w}`);
      assert.ok(s.stacks.every((st) => st.length), "the board is full");
    }
  }
});

test("the log gives the difference with the second die", () => {
  const s = tri();
  const before = game.clone(s);
  game.applyMove(s, "roll:5");
  assert.equal(game.moveText(before, "roll:5"), null);
  assert.equal(game.moveText(s, "roll:2"), "rolled 2, difference 3");
});

test("stacks draw as piles of bars on a cell shaded for the top checker", () => {
  assert.equal(game.pieceStyles, undefined, "one style, no choice");
  assert.equal(game.pieceLabels, undefined, "no heights");
  const s = tri();
  stack(s, 0, [1, 2, 1]);
  stack(s, 1, [2, 2, 1, 2]);
  const ps = game.piecesOf(s);
  const tiles = ps.filter((p) => p.tile);
  assert.deepEqual(tiles.map((p) => p.id), [0, 1]);
  assert.notEqual(tiles[0].fill, tiles[1].fill, "shaded by owner");
  const bars = ps.filter((p) => p.bar && p.id === 0);
  assert.deepEqual(bars.map((p) => p.player), [1, 2, 1]);
  assert.ok(bars[0].bar.y > bars[1].bar.y && bars[1].bar.y > bars[2].bar.y, "bottom checker lowest");
  assert.ok(ps.every((p) => !p.label && p.shadow === false), "no heights on short piles");
});

test("a stack too tall to sow is one block marked 6+, as tall as a pile of five", () => {
  const s = tri();
  stack(s, 0, [1, 1, 1, 2, 2]);
  stack(s, 1, [1, 1, 1, 2, 2, 2]);
  stack(s, 2, Array.from({ length: 11 }, (_, i) => 1 + (i % 2)));
  const ps = game.piecesOf(s);
  const span = (bars) => Math.max(...bars.map((b) => b.y + b.height / 2)) - Math.min(...bars.map((b) => b.y - b.height / 2));
  const five = ps.filter((p) => p.bar && p.id === 0).map((p) => p.bar);
  assert.equal(five.length, 5);
  for (const [id, top] of [[1, 2], [2, 1]]) {
    const block = ps.filter((p) => p.bar && p.id === id);
    assert.equal(block.length, 1);
    assert.equal(block[0].player, top, "in the top checker's colour");
    assert.equal(block[0].label, "6+");
    assert.ok(Math.abs(block[0].bar.height - span(five)) < 1e-9);
    assert.equal(block[0].bar.width, five[0].width);
  }
});

test("tall stacks stay within the cell", () => {
  const s = tri();
  for (let n = 1; n <= 20; n++) stack(s, n, Array.from({ length: n }, (_, i) => 1 + (i % 2)));
  for (const { bar } of game.piecesOf(s).filter((p) => p.bar)) {
    assert.ok(bar.height > 0 && Math.abs(bar.y) + bar.height / 2 <= 0.4, `y ${bar.y}`);
  }
});


// ---- match play ----

const match = (swap = "off", size = 7) => newGame(game, { shape: "triangle", size, swap, freeSows: 1, match: 7 });

// Fill the board and give the corners to `owners`; `turn` is about to roll.
function lastRoll(s, owners, turn = 1) {
  fill(s);
  s.board.corners.forEach((id, i) => stack(s, id, [owners[i]]));
  s.turn = turn;
  s.turns = 40;
  s.phase = "roll";
}

test("a single game has no cube", () => {
  const s = tri(7);
  roll(s, 3, 3);
  game.applyMove(s, [4]);
  assert.equal(game.toMove(s), 0, "White rolls at once");
  assert.ok(game.piecesOf(s).every((p) => p.label !== "64"));
});

test("match: no doubling on a game's first turn; then roll or double, take or drop", () => {
  const s = match();
  assert.equal(game.toMove(s), 0);
  roll(s, 3, 3);
  game.applyMove(s, [4]);
  assert.equal(game.toMove(s), 2);
  assert.deepEqual(game.legalMoves(s), ["roll", "double"]);
  assert.equal(game.moveLabel(s, "double"), "Double to 2");
  game.applyMove(s, "double");
  assert.equal(game.toMove(s), 1);
  assert.equal(game.currentPlayer(s), 2);
  assert.deepEqual(game.legalMoves(s), ["take", "drop"]);

  const dropped = game.clone(s);
  const info = game.applyMove(dropped, "drop");
  assert.equal(describeMove(game, s, "drop", info), "drops: White wins 1 point, 0–1");
  assert.deepEqual(dropped.score, { 1: 0, 2: 1 });
  assert.deepEqual(s.score, { 1: 0, 2: 0 }, "clones keep their own score");
  assert.ok(dropped.stacks.every((st) => !st.length));
  assert.match(game.turnHint(dropped), /^White won game 1 for 1 point \(a dropped double\)\. Game 2, 0–1 to 7\./);

  game.applyMove(s, "take");
  assert.deepEqual([s.cube, s.owner], [2, 1]);
  assert.equal(game.toMove(s), 0, "the doubler rolls");
  roll(s, 3, 3);
  game.applyMove(s, [5]);
  assert.deepEqual(game.legalMoves(s), ["roll", "double"], "Black owns the cube");
  game.applyMove(s, "roll");
  roll(s, 3, 3);
  game.applyMove(s, [6]);
  assert.equal(game.toMove(s), 0, "White may not double");
});

test("match: a game scores the cube, and the players take turns to go first", () => {
  const s = match();
  lastRoll(s, [1, 1, 2]);
  s.cube = 4;
  s.owner = 2;
  s.free = [0, 0, 0];
  game.applyMove(s, "roll:2");
  const before = game.clone(s);
  const info = game.applyMove(s, "roll:2");
  assert.equal(describeMove(game, before, "roll:2", info), "rolled 2, difference 0: Black wins 4 points, 4–0");
  assert.equal(game.outcome(s), null);
  assert.deepEqual([s.game, s.turn, s.turns, s.cube, s.owner], [2, 2, 0, 1, 0]);
  assert.deepEqual(s.free, [0, 1, 1]);
  assert.equal(game.toMove(s), 0);
  lastRoll(s, [2, 1, 2]);
  roll(s, 5, 5);
  assert.deepEqual([s.game, s.turn], [3, 1]);
  assert.deepEqual(s.score, { 1: 4, 2: 1 });
});

test("match: the second player of each game may swap or double", () => {
  const s = match("on");
  roll(s, 4, 4);
  game.applyMove(s, [10]);
  assert.deepEqual(game.legalMoves(s), ["keep", "double", "swap"]);
  const doubled = game.clone(s);
  game.applyMove(doubled, "double");
  assert.deepEqual(game.legalMoves(doubled), ["take", "drop"], "doubling declines the swap");
  game.applyMove(doubled, "drop");
  assert.equal(doubled.turn, 2);
  roll(doubled, 4, 4);
  game.applyMove(doubled, [10]);
  assert.equal(game.toMove(doubled), 1);
  assert.deepEqual(game.legalMoves(doubled), ["keep", "double", "swap"], "offered to Black in game 2");
  assert.match(game.turnHint(doubled), /White's opening becomes Black's, and White moves next/);
  game.applyMove(doubled, "swap");
  assert.deepEqual(doubled.stacks[10], [1]);
  assert.deepEqual(doubled.score, { 1: 0, 2: 1 }, "the score stays");
  assert.equal(game.toMove(doubled), 2);
  assert.deepEqual(game.legalMoves(doubled), ["roll", "double"]);
});

test("match: the Crawford game has no doubling, and 7 points win", () => {
  const s = match();
  s.score = { 1: 5, 2: 3 };
  lastRoll(s, [1, 1, 2]);
  roll(s, 1, 1);
  assert.equal(s.crawford, true);
  assert.match(game.turnHint(s), /Crawford/);
  roll(s, 3, 3);
  game.applyMove(s, [4]);
  assert.equal(game.toMove(s), 0, "no doubling");
  lastRoll(s, [2, 2, 1]);
  roll(s, 1, 1);
  assert.equal(s.crawford, false);
  roll(s, 3, 3);
  game.applyMove(s, [4]);
  assert.ok(game.legalMoves(s).includes("double"), "doubling is back");

  const dropped = game.clone(s);
  dropped.score = { 1: 3, 2: 6 };
  game.applyMove(dropped, "double");
  game.applyMove(dropped, "drop");
  assert.deepEqual(game.outcome(dropped), { winner: s.turn });
  assert.deepEqual(game.legalMoves(dropped), []);
  assert.equal(game.outcomeLines(dropped).length, 1);

  lastRoll(s, [1, 2, 1]);
  roll(s, 6, 6);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.match(game.outcomeLines(s)[0], /Black wins the match 7–4/);
  assert.ok(s.stacks.every((st) => st.length), "the last board stays");
});

test("match: the cube shows its value and holder, clear of the cells", () => {
  for (const options of [{ shape: "triangle", size: 3 }, { shape: "triangle", size: 10 }, { shape: "hexagon", size: 3 }, { shape: "hexagon", size: 6 }]) {
    const s = newGame(game, { ...options, match: 7 });
    const cube = () => game.piecesOf(s).at(-1);
    const { board } = s, { bar, id } = cube(), c = board.cells[id], u = board.unit;
    const [x, y] = [c.x + bar.x * u, c.y + bar.y * u], half = (bar.width / 2) * u;
    const [vx, vy] = board.viewBox.split(" ").map(Number);
    assert.ok(x - half >= vx && y - half >= vy, "in view");
    for (const cell of board.cells) for (const [px, py] of cell.poly) {
      assert.ok(Math.abs(px - x) > half || Math.abs(py - y) > half, "off the cells");
    }
    assert.equal(cube().label, "64");
    const middle = cube().fill;
    Object.assign(s, { cube: 2, owner: 2 });
    assert.equal(cube().label, "2");
    assert.notEqual(cube().fill, middle);
  }
});

test("match: the AI's cube decisions", () => {
  const opts = { timeMs: 5000, iterations: 400, rng: seededRng(3) };
  // A full board all Black's: a certain sweep, too good to double, as the
  // drop would score only 1; but doubled, White drops.
  const s = match();
  fill(s);
  for (let id = 0; id < s.board.size; id++) stack(s, id, [1]);
  Object.assign(s, { turn: 1, turns: 40, phase: "decide", free: [0, 0, 0] });
  assert.deepEqual(rollout(s, opts.rng), { winner: 1, times: 2 });
  assert.equal(shouldDouble(s, opts), false);
  assert.equal(mcts(game, s, opts), "roll");
  game.applyMove(s, "double");
  assert.equal(shouldTake(s, opts), false);
  assert.equal(mcts(game, s, opts), "drop");
  // An even opening: no double, and a take.
  const even = match();
  roll(even, 3, 3);
  game.applyMove(even, [12]);
  assert.equal(shouldDouble(even, opts), false);
  assert.equal(shouldTake(even, opts), true);
  // Never a cube that already wins; always when the opponent needs one point.
  assert.equal(shouldDouble({ ...even, score: { 1: 0, 2: 6 } }, opts), false);
  assert.equal(mcts(game, { ...even, score: { 1: 6, 2: 0 }, swapClosed: true }, opts), "double");
  // A clear lead without sweeps is worth doubling.
  const lead = (p) => [{ winner: 2, times: 1, p }, { winner: 1, times: 1, p: 1 - p }];
  assert.equal(worthDoubling(even, lead(0.8)), true);
  assert.equal(worthDoubling(even, lead(0.6)), false);
});

test("match: capping all three corners is a sweep, worth twice the cube", () => {
  const s = match();
  lastRoll(s, [2, 2, 2]);
  s.cube = 2;
  s.owner = 1;
  game.applyMove(s, "roll:4");
  const before = game.clone(s);
  const info = game.applyMove(s, "roll:4");
  assert.equal(describeMove(game, before, "roll:4", info), "rolled 4, difference 0: White wins 4 points (sweep), 0–4");
  assert.match(game.turnHint(s), /^White won game 1 for 4 points \(a sweep\)\. Game 2/);
  lastRoll(s, [2, 2, 2]);
  s.cube = 2;
  roll(s, 4, 4);
  assert.match(game.outcomeLines(s)[0], /White wins the match 0–8, the last 4 points from a sweep/);
});

test("match: the AI plays a legal match through", () => {
  const rng = seededRng(8);
  const s = match("on", 4);
  for (let ply = 0; !game.outcome(s); ply++) {
    assert.ok(ply < 5000);
    const legal = game.legalMoves(s);
    const move = game.toMove(s) === 0 ? legal[Math.floor(rng() * 6)] : mcts(game, s, { timeMs: 1000, iterations: 40, rng });
    assert.ok(legal.some((m) => moveKey(m) === moveKey(move)), `illegal ${move}`);
    game.applyMove(s, move);
  }
  assert.ok(s.score[s.winner] >= 7);
});
