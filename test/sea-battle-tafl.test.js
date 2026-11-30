import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/sea-battle-tafl/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { BLACK, WHITE, SHIP, QUIET_LIMIT } = internals;

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const path = (s, text) => text.split("-").map((n) => sq(s, n));

// A position with pieces on the named squares; "S" prefix marks the ship.
function position({ white = [], black = [], ship = "e5", turn = BLACK }) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  s.cells[sq(s, ship)] = WHITE | SHIP;
  s.turn = turn;
  s.moves = null;
  s.seen = [];
  return s;
}

test("16 attackers, 8 defenders and the ship; Black moves first", () => {
  const s = newGame(game, {});
  const count = (v) => [...s.cells].filter((x) => x === v).length;
  assert.equal(count(BLACK), 16);
  assert.equal(count(WHITE), 8);
  assert.equal(s.cells[sq(s, "e5")], WHITE | SHIP);
  assert.equal(game.toMove(s), BLACK);
});

test("custodial captures by the moving piece only; moving in is safe", () => {
  const s = position({ black: ["a1", "c4", "c6"], white: ["c5", "h8"], ship: "g5" });
  game.applyMove(s, path(s, "a1-a5"));
  assert.equal(s.cells[sq(s, "c5")], WHITE, "a5 is not adjacent");
  const t = position({ black: ["b1", "c6", "a8"], white: ["c5", "h8"], ship: "g5" });
  const info = game.applyMove(t, path(t, "b1-b5"));
  assert.equal(info.captured.length, 0, "no partner on d5");
  const u = position({ black: ["d1", "b5"], white: ["c5", "h8"], ship: "g5" });
  assert.equal(describeMove(game, u, path(u, "d1-d5")), "d1–d5×c5");
  game.applyMove(u, path(u, "d1-d5"));
  assert.equal(u.cells[sq(u, "c5")], 0);
  // Moving into a sandwich is safe.
  const v = position({ black: ["b5", "d5", "a9"], white: ["c1", "h8"], ship: "g4", turn: WHITE });
  game.applyMove(v, path(v, "c1-c5"));
  assert.equal(v.cells[sq(v, "c5")], WHITE);
});

test("the treasure ship neither captures nor assists", () => {
  const s = position({ black: ["d5", "a9"], white: ["h8"], ship: "f1", turn: WHITE });
  game.applyMove(s, path(s, "f1-f5"));
  // f5 reached... it is not an edge; d5 not captured (ship unarmed, no partner).
  assert.equal(s.cells[sq(s, "d5")], BLACK);
  const t = position({ black: ["d5", "a9"], white: ["e1", "h8"], ship: "c5", turn: WHITE });
  game.applyMove(t, path(t, "e1-e5"));
  assert.equal(t.cells[sq(t, "d5")], BLACK, "ship does not assist");
});

test("the ship is captured only on all four sides; escape at the edge", () => {
  const s = position({ black: ["d5", "f5", "e6", "a9"], white: ["h8"], ship: "e5" });
  game.applyMove(s, path(s, "a9-a4"));
  assert.equal(s.winner, null);
  s.turn = BLACK; s.moves = null;
  game.applyMove(s, path(s, "a4-e4"));
  assert.equal(s.winner, BLACK);
  const t = position({ black: ["a1"], white: ["h8"], ship: "e5", turn: WHITE });
  game.applyMove(t, path(t, "e5-e9"));
  assert.equal(t.winner, WHITE);
});

test("enclosing every white piece wins for Black", () => {
  const ring = ["d4", "e3", "f4", "g5", "f6", "e7", "d6"];
  const s = position({ black: [...ring, "a1"], white: ["e4"], ship: "e5" });
  game.applyMove(s, path(s, "a1-a5"));
  assert.equal(s.winner, null);
  s.turn = BLACK; s.moves = null;
  game.applyMove(s, path(s, "a5-c5"));
  assert.equal(s.winner, BLACK);
});

test("a third repetition loses for White; quiet limit draws", () => {
  const s = position({ black: ["a1"], white: ["h8"], ship: "e5" });
  s.seen = [String.fromCharCode(s.turn, ...s.cells)];
  for (let i = 0; i < 2 && s.winner === null; i++) {
    for (const m of ["a1-a2", "h8-h7", "a2-a1", "h7-h8"]) game.applyMove(s, path(s, m));
  }
  assert.equal(s.winner, BLACK);
  const t = position({ black: ["a1"], white: ["h8"], ship: "e5" });
  t.quiet = QUIET_LIMIT - 1;
  game.applyMove(t, path(t, "a1-a2"));
  assert.equal(t.winner, 0);
});

const { tacticalMoves } = internals;
const names = (s, moves) => moves.map(([f, t]) => `${s.board.cells[f].tags.name}-${s.board.cells[t].tags.name}`).sort();

test("AI: White takes an open lane to the edge", () => {
  const s = position({ black: ["a1", "e1", "a5", "i5"], white: ["h8"], ship: "e5", turn: WHITE });
  assert.deepEqual(names(s, tacticalMoves(s)), ["e5-e9"]);
  assert.deepEqual(game.aiMove(s, { timeMs: 0, iterations: 50 }), path(s, "e5-e9"));
});

// The ship's moves to the edge in `s` (whoever is to move).
function escapes(s) {
  const u = game.clone(s);
  u.turn = WHITE; u.moves = null;
  const ship = u.cells.indexOf(WHITE | SHIP);
  return game.legalMoves(u).filter(([a, b]) => a === ship && u.board.cells[b].tags.edges.length);
}

// Whether White, to move in `s`, can move the ship to a square with two lanes.
function hasFork(s) {
  const ship = s.cells.indexOf(WHITE | SHIP);
  return game.legalMoves(s).some(([a, b]) => {
    if (a !== ship) return false;
    const w = game.clone(s);
    game.applyMove(w, [a, b]);
    return w.winner === null && escapes(w).length >= 2;
  });
}

test("AI: Black doesn't open a lane for the ship, and blocks an open one", () => {
  // e8 blocks the ship's lane north: moving it away would lose.
  const s = position({ black: ["e8", "e2", "b5", "h5", "a1"], white: ["i9"], ship: "e5" });
  const moves = tacticalMoves(s);
  assert.ok(moves.length > 0);
  const opens = (m) => { const u = game.clone(s); game.applyMove(u, m); return escapes(u).length > 0; };
  assert.ok(opens(path(s, "e8-d8")));
  assert.ok(!moves.some(opens), "no move opens the lane");
  for (let i = 0; i < 5; i++) assert.ok(!opens(game.aiMove(s, { timeMs: 0, iterations: 200 })));
  // An open lane north must be blocked.
  const t = position({ black: ["e2", "b5", "h5", "a8"], white: ["i9"], ship: "e5" });
  assert.equal(escapes(t).length, 1);
  const blocks = tacticalMoves(t);
  assert.ok(blocks.length > 0);
  for (const m of blocks) {
    const u = game.clone(t);
    game.applyMove(u, m);
    assert.equal(escapes(u).length, 0, `${names(t, [m])} leaves a lane`);
  }
});

test("AI: Black avoids letting the ship reach a fork", () => {
  // The ship can move only along the e-file; b3-b7 close the lanes west.
  const s = position({ black: ["e8", "e2", "b3", "b4", "b6", "b7"], white: ["d5", "f5"], ship: "e5" });
  const allow = (m) => { const u = game.clone(s); game.applyMove(u, m); return hasFork(u); };
  assert.ok(allow(path(s, "b4-b5")), "b4-b5 opens row 4: a fork on e4");
  assert.ok(allow(path(s, "e8-e9")), "e8-e9 lets the ship to e8: a fork on row 8");
  for (const m of tacticalMoves(s)) {
    const u = game.clone(s);
    game.applyMove(u, m);
    assert.ok(!escapes(u).length && !hasFork(u), `${names(s, [m])} allows the ship a lane or a fork`);
  }
});

test("AI: Black closes the fourth side when it can", () => {
  const s = position({ black: ["d5", "f5", "e6", "a4"], white: ["h8"], ship: "e5" });
  assert.deepEqual(names(s, tacticalMoves(s)), ["a4-e4"]);
  assert.deepEqual(game.aiMove(s, { timeMs: 0, iterations: 20 }), path(s, "a4-e4"));
});
