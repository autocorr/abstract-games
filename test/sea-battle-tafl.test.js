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
