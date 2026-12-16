import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/rosette/game.js";
import { randomFill } from "../games/rosette/playout.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { scores, hashCells, keyOf, searchMoves, rosettes, lives, margin } = internals;
const BLACK = 1, WHITE = 2;

// A position on a board of the given side, with stones placed.
function position({ side = 4, black = [], white = [], turn = BLACK, komi = 5.5 } = {}) {
  const s = newGame(game, { side, komi });
  for (const id of black) s.cells[id] = BLACK;
  for (const id of white) s.cells[id] = WHITE;
  s.turn = turn;
  [s.h1, s.h2] = hashCells(s.board, s.cells);
  s.history = new Set([keyOf(s.board, s.h1, s.h2, turn)]);
  return s;
}

const legalPoints = (s) => game.legalMoves(s).filter(Array.isArray).map((m) => m[0]);

// The hexagon nearest the board's centre, its corners clockwise from the
// top, and each corner's neighbour outside the hexagon.
function centreHex(b) {
  const cx = (b.bounds.minX + b.bounds.maxX) / 2, cy = (b.bounds.minY + b.bounds.maxY) / 2;
  let best = 0, bestD = Infinity;
  b.hexes.forEach((ids, k) => {
    const x = ids.reduce((a, id) => a + b.cells[id].x, 0) / 6, y = ids.reduce((a, id) => a + b.cells[id].y, 0) / 6;
    const d = Math.hypot(x - cx, y - cy);
    if (d < bestD) { bestD = d; best = k; }
  });
  const ring = b.hexes[best];
  const outer = ring.map((id) => b.neighbours[id].find((n) => !ring.includes(n)));
  return { ring, outer };
}

test("boards: 6 side² points on 3 side² - 3 side + 1 hexagons, two or three neighbours each", () => {
  for (const side of [3, 4, 5, 6]) {
    const b = game.createBoard({ side });
    assert.equal(b.size, 6 * side * side);
    assert.equal(b.hexes.length, 3 * side * side - 3 * side + 1);
    b.neighbours.forEach((ns, id) => {
      assert.ok(ns.length === 2 || ns.length === 3);
      for (const m of ns) assert.ok(Math.abs(Math.hypot(b.cells[id].x - b.cells[m].x, b.cells[id].y - b.cells[m].y) - 1) < 1e-9);
    });
    assert.equal(new Set(b.cells.map((c) => c.tags.name)).size, b.size);
    // Each hexagon's corners go round it: consecutive ones are neighbours.
    for (const ids of b.hexes) ids.forEach((id, k) => assert.ok(b.neighbours[id].includes(ids[(k + 1) % 6])));
  }
});

test("Black moves first, on any point, and may pass", () => {
  const s = newGame(game, { side: 4, komi: 5.5 });
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.legalMoves(s).length, 97);
  assert.ok(game.legalMoves(s).includes("pass"));
});

test("captures: a group without liberties is removed", () => {
  const b = game.createBoard({ side: 4 });
  const { ring } = centreHex(b);
  const x = ring[0], [y, ...rest] = b.neighbours[x];
  const s = position({ black: [x], white: rest, turn: WHITE });
  const info = game.applyMove(s, [y]);
  assert.deepEqual(info.removed, [x]);
  assert.equal(s.cells[x], 0);
  assert.equal(s.captures[WHITE], 1);
});

test("rosettes: a group holding one lives without liberties", () => {
  const b = game.createBoard({ side: 4 });
  const { ring, outer } = centreHex(b);
  const s = position({ white: ring, black: outer.slice(1), turn: BLACK });
  assert.equal(rosettes(b, s.cells).length, 1);
  assert.ok(legalPoints(s).includes(outer[0]));
  const info = game.applyMove(s, [outer[0]]);
  assert.deepEqual(info.removed, []);
  assert.ok(ring.every((id) => s.cells[id] === WHITE));
  assert.ok(lives(b, s.cells, ring[0]));
  // Without the rosette (one corner missing, the group open only there),
  // filling the gap's last liberty captures.
  const t = position({ white: ring.slice(1), black: [...outer.slice(1), outer[0]], turn: BLACK });
  assert.equal(rosettes(b, t.cells).length, 0);
  const removed = game.applyMove(t, [ring[0]]).removed;
  assert.equal(removed.length, 5);
});

test("suicide is illegal, unless the stone captures or completes a rosette", () => {
  const b = game.createBoard({ side: 4 });
  const { ring, outer } = centreHex(b);
  // A lone point surrounded by white stones with liberties.
  const x = ring[0];
  const s = position({ white: b.neighbours[x], turn: BLACK });
  assert.ok(!legalPoints(s).includes(x));
  // Black's five corners whose only liberty is the sixth, ring[0], whose
  // outer neighbour is white: playing there completes a rosette.
  const r = position({ black: ring.slice(1), white: outer, turn: BLACK });
  assert.ok(legalPoints(r).includes(ring[0]));
  game.applyMove(r, [ring[0]]);
  assert.equal(rosettes(b, r.cells)[0].player, BLACK);
  assert.ok(ring.every((id) => r.cells[id] === BLACK));
});

test("ko: recapturing at once would recreate the position with the same player to move", () => {
  const b = game.createBoard({ side: 5 });
  const { ring } = centreHex(b);
  const x = ring[0], y = ring[1];
  const [a, a2] = b.neighbours[x].filter((n) => n !== y);
  const [c, d] = b.neighbours[y].filter((n) => n !== x);
  const s = position({ side: 5, black: [x, c, d], white: [a, a2], turn: WHITE });
  assert.deepEqual(game.applyMove(s, [y]).removed, [x]);
  assert.ok(!legalPoints(s).includes(x));
  // After an exchange elsewhere the board differs, and the retake is legal.
  const far = legalPoints(s).find((id) => ![x, y, a, a2, c, d].some((n) => b.neighbours[n].includes(id)));
  game.applyMove(s, [far]);
  const far2 = legalPoints(s).find((id) => ![x, y, a, a2, c, d, far].some((n) => n === id || b.neighbours[n].includes(id)));
  game.applyMove(s, [far2]);
  assert.ok(legalPoints(s).includes(x));
});

test("scoring: stones plus single-colour regions, komi to White; two passes end the game", () => {
  const s = position({ side: 4, komi: 5.5 });
  const b = s.board;
  const { ring } = centreHex(b);
  s.cells[ring[0]] = BLACK;
  assert.deepEqual(scores(s), { [BLACK]: b.size, [WHITE]: 0 });
  s.cells[ring[3]] = WHITE;
  assert.deepEqual(scores(s), { [BLACK]: 1, [WHITE]: 1 });
  assert.equal(margin(s), -5.5);
  [s.h1, s.h2] = hashCells(b, s.cells);
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});

test("a pass between placements does not end the game", () => {
  const s = position({ side: 4 });
  game.applyMove(s, "pass");
  game.applyMove(s, [legalPoints(s)[0]]);
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
});

test("playouts leave every group with a liberty or a rosette, and fill the board", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seededRng(seed);
    const s = newGame(game, { side: 4, komi: 5.5 });
    for (let k = 0; k < 10; k++) {   // a few real moves first, captures included
      const moves = game.legalMoves(s).filter(Array.isArray);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    randomFill(s, rng, 1000);
    const { board, cells } = s;
    for (let id = 0; id < cells.length; id++) if (cells[id]) assert.ok(lives(board, cells, id), `seed ${seed}: dead group at ${id}`);
    // At the end no vacant point is left but eyes and the like.
    for (let id = 0; id < cells.length; id++) {
      if (cells[id]) continue;
      assert.ok(board.neighbours[id].every((n) => cells[n]), `seed ${seed}: open point ${id}`);
    }
  }
});

test("random games end", () => {
  for (let seed = 1; seed <= 3; seed++) {
    const rng = seededRng(seed);
    const s = newGame(game, { side: 4, komi: 5.5 });
    let plies = 0;
    while (!game.outcome(s)) {
      const all = game.legalMoves(s);
      const moves = all.filter((m) => m !== "pass" || rng() < 0.02 || all.length === 1);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
      assert.ok(++plies < 5000);
    }
  }
});

test("AI: passes after an opponent's pass when ahead; never fills its own eyes", () => {
  const b = game.createBoard({ side: 4 });
  const { ring } = centreHex(b);
  const s = position({ side: 4, black: [ring[0]], white: [ring[3]], turn: WHITE, komi: 5.5 });
  game.applyMove(s, "pass");   // White passes; Black is behind on the komi
  assert.ok(margin(s) < 0);
  assert.notEqual(game.aiMove(s, { timeMs: 0, iterations: 20, rng: seededRng(1) }), "pass");
  // An eye: a vacant point all of whose neighbours are the mover's.
  const x = ring[0];
  const e = position({ side: 4, black: b.neighbours[x], turn: BLACK });
  assert.ok(legalPoints(e).includes(x));
  assert.ok(!searchMoves(e).some((m) => Array.isArray(m) && m[0] === x));
  const w = position({ side: 4, black: [ring[0]], white: [ring[3], ring[2]], turn: BLACK, komi: 0.5 });
  game.applyMove(w, "pass");   // Black passes; White leads
  assert.equal(game.aiMove(w, { timeMs: 0, iterations: 1, rng: seededRng(1) }), "pass");
});
