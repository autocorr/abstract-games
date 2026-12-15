import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/tumbleweed/game.js";
import { geometry, settledOwners } from "../games/tumbleweed/position.js";
import { hexHexBoard, DIRS6 } from "../common/board/hex.js";
import { newGame, moveKey } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";

const { RED, WHITE, NEUTRAL, EMPTY, KEEP, PASS } = internals;
const keys = (moves) => new Set(moves.map(moveKey));

// Each line's first stack, counted from scratch.
function bruteSight(p) {
  const { size, step } = p.geo;
  const out = [];
  for (let id = 0; id < size; id++) {
    const c = [0, 0, 0, 0];
    for (let d = 0; d < 6; d++) {
      let j = id;
      do j = step[j * 6 + d]; while (p.color[j] === EMPTY);
      c[p.color[j]]++;
    }
    out.push(c);
  }
  return out;
}
const sightOf = (p) => Array.from({ length: p.geo.size }, (_, id) => [0, 1, 2, 3].map((c) => p.sight(id, c)));

// A game past the opening, Red to move: red on `a`, white on `b`, kept.
function opened(size, a, b, opts = {}) {
  const s = newGame(game, { size, ...opts });
  game.applyMove(s, [a]);
  game.applyMove(s, [b]);
  game.applyMove(s, KEEP);
  return s;
}

test("cell ids match the board's", () => {
  for (const side of [4, 6, 8]) {
    const geo = geometry(side), board = hexHexBoard(side);
    assert.equal(geo.size, board.size);
    board.cells.forEach((c, id) => assert.deepEqual(geo.coords[id], [c.coord.q, c.coord.r]));
    assert.equal(geo.total - geo.size, 6 * side);
    const nb = [0, 0, 0];
    for (const k of geo.nb) nb[k]++;
    assert.deepEqual(nb, [3 * (side - 1) * (side - 2) + 1, 6 * (side - 2), 6]);
  }
});

test("sight stays equal to a fresh count through random play", () => {
  const rng = seededRng(7);
  for (const size of [4, 6]) {
    const s = newGame(game, { size });
    let plies = 0;
    while (!game.outcome(s) && plies++ < 300) {
      const moves = game.legalMoves(s).filter((m) => m !== PASS);
      game.applyMove(s, moves.length ? moves[Math.floor(rng() * moves.length)] : PASS);
      assert.deepEqual(sightOf(s.pos), bruteSight(s.pos));
    }
  }
});

test("the start: a neutral stack of two in the center", () => {
  const s = newGame(game, { size: 6 });
  const c = s.pos.geo.center;
  assert.equal(s.pos.color[c], NEUTRAL);
  assert.equal(s.pos.height[c], 2);
  assert.equal(game.legalMoves(s).length, s.pos.geo.size - 1);
  assert.equal(game.toMove(s), RED);
});

test("keep: Red moves first; swap: the stacks change colors and White moves first", () => {
  const s = newGame(game, { size: 5 });
  game.applyMove(s, [0]);
  game.applyMove(s, [10]);
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(keys(game.legalMoves(s)), new Set([KEEP, "swap"]));
  const kept = game.clone(s);
  game.applyMove(kept, KEEP);
  assert.equal(game.toMove(kept), RED);
  assert.equal(kept.pos.color[0], RED);
  game.applyMove(s, "swap");
  assert.equal(game.toMove(s), WHITE);
  assert.equal(s.pos.color[0], WHITE);
  assert.equal(s.pos.color[10], RED);
  assert.deepEqual(sightOf(s.pos), bruteSight(s.pos));
});

test("a placement is as tall as the mover's stacks in sight, and must outgrow the cell", () => {
  const geo = geometry(5);
  const at = (q, r) => geo.coords.findIndex(([a, b]) => a === q && b === r);
  const t = opened(5, at(-2, -2), at(3, 0));
  const id = at(0, -2);      // sees red at (-2, -2) to the west and nothing else of red's
  assert.equal(t.pos.sight(id, RED), 1);
  assert.ok(keys(game.legalMoves(t)).has(moveKey([id])));
  game.applyMove(t, [id]);
  assert.equal(t.pos.color[id], RED);
  assert.equal(t.pos.height[id], 1);
  // Red's own stack of one cannot be reinforced with sight of one.
  game.applyMove(t, PASS);
  assert.equal(t.pos.sight(at(-2, -2), RED), 1);
  assert.ok(!keys(game.legalMoves(t)).has(moveKey([at(-2, -2)])));
});

test("forbidding outsighted placements", () => {
  const geo = geometry(5);
  const at = (q, r) => geo.coords.findIndex(([a, b]) => a === q && b === r);
  for (const outsighted of ["allowed", "forbidden"]) {
    const s = opened(5, at(-4, 2), at(4, -2), { outsighted });
    const cell = at(-2, 2);             // sees red (-4, 2) to the west
    s.pos.set(at(-1, 2), WHITE, 1);     // and white next to it, east
    s.pos.set(at(-2, 3), WHITE, 1);     // and south-east
    const red = s.pos.sight(cell, RED), white = s.pos.sight(cell, WHITE);
    assert.ok(red >= 1 && white > red, `red ${red}, white ${white}`);
    assert.equal(keys(game.legalMoves(s)).has(moveKey([cell])), outsighted === "allowed");
  }
});

test("two passes end the game, scored by stacks and empty cells in majority sight", () => {
  const s = opened(4, 0, 36);
  game.applyMove(s, PASS);
  assert.equal(game.outcome(s), null);
  game.applyMove(s, PASS);
  const [red, white] = s.pos.counts();
  assert.deepEqual([s.result.red, s.result.white], [red, white]);
  assert.equal(s.result.how, "passes");
  assert.equal(game.outcome(s).winner, red > white ? RED : white > red ? WHITE : 0);
  assert.deepEqual(game.legalMoves(s), []);
});

test("settled: a board White cannot reach is all Red's", () => {
  const s = opened(4, 0, 36);
  const { pos } = s;
  assert.equal(settledOwners(pos), null);
  // Red stacks everywhere but one cell, which then sees only red.
  for (let id = 1; id < pos.geo.size; id++) pos.set(id, RED, 6);
  const owners = settledOwners(pos);
  assert.ok(owners);
  assert.ok(owners.every((o) => o === RED));
});

test("a placement that settles the board ends the game", () => {
  const s = opened(4, 0, 36);
  const { pos } = s;
  for (let id = 2; id < pos.geo.size; id++) pos.set(id, RED, 6);
  pos.set(1, EMPTY, 0);
  game.applyMove(s, [1]);
  assert.equal(s.result.how, "settled");
  assert.equal(game.outcome(s).winner, RED);
});

test("random games end, and the log names every ply", () => {
  const rng = seededRng(3);
  for (const size of [4, 5]) {
    const s = newGame(game, { size });
    let plies = 0;
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      const before = game.clone(s);
      const move = moves[Math.floor(rng() * moves.length)];
      const info = game.applyMove(s, move);
      if (move !== "swap") assert.ok(game.moveText(before, move, info) !== "");
      assert.ok(plies++ < 6 * s.pos.geo.size + 10);
    }
  }
});

test("the AI plays a legal move at every stage, and passes to win after a pass", () => {
  const rng = seededRng(5);
  const s = newGame(game, { size: 5 });
  for (let ply = 0; ply < 8; ply++) {
    const move = mcts(game, s, { timeMs: 0, iterations: 60, rng });
    assert.ok(keys(game.legalMoves(s)).has(moveKey(move)), `ply ${ply}: ${moveKey(move)}`);
    game.applyMove(s, move);
  }
  // Red far ahead, White passes: Red passes to end it.
  const t = opened(4, 0, 36);
  for (let id = 1; id < 20; id++) if (t.pos.color[id] === EMPTY) t.pos.set(id, RED, 3);
  game.applyMove(t, PASS);   // Red passes
  game.applyMove(t, PASS);   // the game ends
  assert.ok(game.outcome(t));
  const u = opened(4, 0, 36);
  for (let id = 1; id < 20; id++) if (u.pos.color[id] === EMPTY) u.pos.set(id, WHITE, 3);
  u.turn = WHITE;
  u.passes = 1;
  assert.equal(mcts(game, u, { timeMs: 0, iterations: 10, rng }), PASS);
});
