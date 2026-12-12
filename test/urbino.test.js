import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/urbino/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, HOUSE, PALACE, TOWER, YIELD, PASS, code, slot, lots, scoring } = internals;

const sq = (s, n) => s.board.cells.find((c) => c.tags.name === n).id;
const names = (s, ids) => ids.map((id) => s.board.cells[id].tags.name).sort();
const has = (s, m) => game.legalMoves(s).some((x) => moveKey(x) === moveKey(m));
const TYPES = { h: HOUSE, p: PALACE, t: TOWER };

// A position after the opening: architects on `arch`, buildings given as
// { "c3": "Bh", "d3": "Wt", ... } (color, type), `turn` to move.
function position({ arch, buildings = {}, turn = BLACK, monuments = "off" }) {
  const s = newGame(game, { monuments });
  for (const [n, v] of Object.entries(buildings)) {
    const p = v[0] === "B" ? BLACK : WHITE, t = TYPES[v[1]];
    s.cells[sq(s, n)] = code(p, t);
    s.supply[p][t]--;
  }
  s.arch = arch.map((n) => sq(s, n));
  s.turn = turn;
  return s;
}
const build = (s, p, t, n) => [slot(p, TYPES[t]), sq(s, n)];

test("the opening: two architects, then Black builds or lets White build first", () => {
  const s = newGame(game);
  assert.equal(game.legalMoves(s).length, 81);
  game.applyMove(s, [sq(s, "a1")]);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!has(s, [sq(s, "a1")]), "not on the first architect");
  game.applyMove(s, [sq(s, "c1")]);
  assert.equal(game.toMove(s), BLACK);
  assert.ok(has(s, YIELD));
  assert.ok(game.legalMoves(s).every((m) => m === YIELD || m[0] >= 81), "no repositioning on the first turn");
  game.applyMove(s, YIELD);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!has(s, YIELD));
  assert.ok(game.legalMoves(s).every((m) => m[0] >= 81));
  game.applyMove(s, build(s, WHITE, "h", "b1"));
  assert.equal(game.toMove(s), BLACK);
  assert.ok(game.legalMoves(s).some((m) => Array.isArray(m) && m[0] < 81), "repositioning from then on");
  assert.equal(describeMove(game, s, build(s, BLACK, "t", "b2")), "Tower b2");
});

test("lots: squares both architects see; buildings and architects block sight", () => {
  // In one line with nothing between: the squares between them, plus
  // the crossings of their other lines.
  let s = position({ arch: ["a1", "e1"] });
  const l = names(s, lots(s.cells, s.arch[0], s.arch[1]));
  for (const n of ["b1", "c1", "d1"]) assert.ok(l.includes(n));
  assert.ok(!l.includes("f1"), "nothing beyond the other architect");
  assert.ok(l.includes("c3"), "a1's diagonal crosses e1's");
  // A building in between blocks the line.
  s = position({ arch: ["a1", "e1"], buildings: { c1: "Wh" } });
  const l2 = names(s, lots(s.cells, s.arch[0], s.arch[1]));
  assert.ok(!l2.includes("b1") && !l2.includes("d1"));
});

test("palaces and towers may not neighbor their own type", () => {
  const s = position({ arch: ["a1", "a5"], buildings: { b3: "Wp", b2: "Wh" } });
  // a3 is a lot (between the architects); b3 is a palace beside it.
  assert.ok(has(s, build(s, BLACK, "h", "a3")));
  assert.ok(has(s, build(s, BLACK, "t", "a3")));
  assert.ok(!has(s, build(s, BLACK, "p", "a3")), "no palace beside a palace");
});

test("districts hold at most one block per color", () => {
  // a4 is a lot of architects on d4 and d1. Black blocks on a3 and a5 in
  // separate districts: joining them at a4 is fine for Black (one block),
  // but not for White, whose house would join two districts each holding
  // a black block.
  const arch = ["d4", "d1"];
  let s = position({ arch, buildings: { a3: "Bh", a5: "Bh" }, turn: BLACK });
  assert.ok(has(s, build(s, BLACK, "h", "a4")));
  s = position({ arch, buildings: { a3: "Bh", a5: "Bh" }, turn: WHITE });
  assert.ok(!has(s, build(s, WHITE, "h", "a4")));
  // A district holding a black block not touching the new square: Black
  // may not add a second block to it.
  s = position({ arch, buildings: { a3: "Wh", a2: "Wh", b2: "Bh" }, turn: BLACK });
  assert.ok(!has(s, build(s, BLACK, "h", "a4")), "would make a second black block");
  s = position({ arch, buildings: { a3: "Wh", a2: "Wh", b2: "Bh" }, turn: WHITE });
  assert.ok(has(s, build(s, WHITE, "h", "a4")), "extends White's block");
  // Buildings touching only diagonally are separate districts.
  s = position({ arch, buildings: { a3: "Bh", b5: "Bh", c5: "Wh" }, turn: BLACK });
  assert.ok(has(s, build(s, BLACK, "h", "a4")));
});

test("a reposition is legal only if a building can then be erected", () => {
  // The architect on a1 is walled in and sees nothing: there is no lot
  // until it moves, wherever the other goes.
  const s = position({ arch: ["a1", "i9"], buildings: { a2: "Wh", b1: "Wh", b2: "Wh" } });
  const moves = game.legalMoves(s);
  assert.ok(moves.every((m) => m[0] === sq(s, "a1")), "only the walled-in architect moves");
  assert.ok(moves.length > 0);
  for (const m of game.legalMoves(s)) {
    if (m[0] >= 81) continue;
    const t = game.clone(s);
    game.applyMove(t, m);
    assert.ok(game.legalMoves(t).length && game.legalMoves(t)[0] !== PASS);
  }
});

test("a player who cannot build passes; two passes in a row end the game", () => {
  const s = position({ arch: ["e5", "e7"], buildings: { a1: "Bh", a2: "Wh" } });
  s.supply[BLACK] = [0, 0, 0, 0];
  s.supply[WHITE] = [0, 0, 0, 0];
  assert.deepEqual(game.legalMoves(s), [PASS]);
  game.applyMove(s, PASS);
  assert.equal(game.outcome(s), null);
  assert.deepEqual(game.legalMoves(s), [PASS]);
  game.applyMove(s, PASS);
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcome(s), { winner: 0 }, "1 against 1, house against house: tied, no points");
});

test("scoring follows the rules' examples", () => {
  // A: White 4 houses + 2 palaces (8) against Black 2 houses, a palace, a tower (7).
  let s = position({ arch: ["i9", "i8"], buildings: {
    a1: "Wh", a2: "Wh", a3: "Wh", a4: "Wh", b1: "Wp", b3: "Wp",
    c1: "Bh", c2: "Bh", d2: "Bp", d1: "Bt",
  } });
  let sc = scoring(s);
  assert.deepEqual([sc.points[BLACK], sc.points[WHITE]], [0, 8]);
  // B: White 1 house + 2 palaces (5) against Black 2 houses + a tower (5): Black's tower wins.
  s = position({ arch: ["i9", "i8"], buildings: { a1: "Wh", a2: "Wp", b1: "Wp", c1: "Bt", c2: "Bh", c3: "Bh" } });
  sc = scoring(s);
  assert.deepEqual([sc.points[BLACK], sc.points[WHITE]], [5, 0]);
  // C: a house and a palace each: neither scores. D, E: one color only.
  s = position({ arch: ["i9", "i8"], buildings: {
    a1: "Wh", a2: "Wp", b1: "Bp", c1: "Bh",
    g1: "Wh", g2: "Wh", g3: "Wt", e9: "Bh",
  } });
  sc = scoring(s);
  assert.deepEqual([sc.points[BLACK], sc.points[WHITE]], [0, 0]);
});

test("monuments: the best one per block counts twice, and breaks ties", () => {
  // The rules' figure 5: White a ducal palace (10), a tower, 3 houses = 16;
  // Black a cathedral (16) and a house = 17.
  const buildings = {
    a3: "Wp", b3: "Wh", c3: "Wp", b4: "Wh", b2: "Wh", c2: "Bh", a1: "Wt", b1: "Wh",
    d3: "Bt", d2: "Bp", d1: "Bt",
  };
  let s = position({ arch: ["i9", "i8"], buildings, monuments: "on" });
  let sc = scoring(s);
  assert.deepEqual(sc.results, [{ black: 17, white: 16, winner: BLACK }]);
  // Without the house, Black ties at 16 and wins with the better monument.
  delete buildings.c2;
  s = position({ arch: ["i9", "i8"], buildings, monuments: "on" });
  sc = scoring(s);
  assert.deepEqual(sc.results, [{ black: 16, white: 16, winner: BLACK }]);
  // Without monuments, 8 against White's 11.
  s = position({ arch: ["i9", "i8"], buildings });
  assert.deepEqual(scoring(s).results, [{ black: 8, white: 11, winner: WHITE }]);
});

test("the AI and playouts run", () => {
  const s = newGame(game);
  for (const n of ["e5", "c3"]) game.applyMove(s, [sq(s, n)]);
  const move = mcts(game, s, { iterations: 200, rng: seededRng(1) });
  assert.ok(has(s, move));
  const w = game.playout(s, seededRng(2));
  assert.ok([0, BLACK, WHITE].includes(w));
});
