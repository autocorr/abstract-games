import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/fanorona/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { offers, pack, OFFERS } from "../games/fanorona/opening.js";

const { WHITE, BLACK, QUIET_LIMIT, positionKey, base } = internals;
const at = (name) => (Number(name[1]) - 1) * 9 + name.charCodeAt(0) - 97;
const mv = (...names) => names.map(at);

function position(white, black, { turn = WHITE, further = "optional" } = {}) {
  const s = newGame(game, { further });
  s.cells.fill(0);
  for (const n of white) s.cells[at(n)] = WHITE;
  for (const n of black) s.cells[at(n)] = BLACK;
  s.counts = { [WHITE]: white.length, [BLACK]: black.length };
  s.turn = turn;
  s.moves = null;
  s.seen = { key: positionKey(s), before: null };
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).sort();
const list = (...moves) => moves.map((m) => (typeof m === "string" ? m : moveKey(mv(...m)))).sort();
const names = (s, player) => s.board.cells.filter((c) => s.cells[c.id] === player).map((c) => c.tags.name).sort();

test("Fanorona: 22 pieces a side round an empty center, White first", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(s.counts, { [WHITE]: 22, [BLACK]: 22 });
  assert.equal([...s.cells.slice(18, 27)].join(""), "212102121");
  assert.equal(s.cells.filter((v) => v === WHITE).length, 22);
  assert.equal(s.cells.filter((v) => v === BLACK).length, 22);
  // The five opening captures; only d3-e3 can be made both ways.
  assert.deepEqual(keys(s), list(["d2", "e3"], ["e2", "e3"], ["f2", "e3"], ["d3", "e3", "f3"], ["d3", "e3", "c3"]));
});

test("Fanorona: 12 pieces a side on 5x5", () => {
  const s = newGame(game, { cols: 5 });
  assert.deepEqual(s.counts, { [WHITE]: 12, [BLACK]: 12 });
  assert.equal([...s.cells.slice(10, 15)].join(""), "21021");
  assert.equal(s.cells.filter((v) => v === WHITE).length, 12);
});

test("Fanorona: diagonals only through every other point", () => {
  assert.deepEqual(keys(position(["b1"], ["i5"])), list(["b1", "a1"], ["b1", "c1"], ["b1", "b2"]));
  assert.equal(keys(position(["e3"], ["i5"])).length, 8);
  assert.deepEqual(keys(position(["a1"], ["i5"])), list(["a1", "a2"], ["a1", "b1"], ["a1", "b2"]));
});

test("Fanorona: approach takes the unbroken line ahead", () => {
  const s = position(["a2", "i1"], ["c2", "d2", "e2", "g2"]);
  assert.deepEqual(keys(s), list(["a2", "b2"]));
  assert.equal(game.moveText(s, mv("a2", "b2")), "a2–b2A");
  game.applyMove(s, mv("a2", "b2"));
  assert.deepEqual(names(s, BLACK), ["g2"]);
});

test("Fanorona: withdrawal takes the unbroken line behind", () => {
  const s = position(["c3", "h1"], ["d3", "e3", "g3"]);
  assert.deepEqual(keys(s), list(["c3", "b3"]));
  assert.equal(game.moveText(s, mv("c3", "b3")), "c3–b3W");
  game.applyMove(s, mv("c3", "b3"));
  assert.deepEqual(names(s, BLACK), ["g3"]);
});

test("Fanorona: a step that captures both ways takes only the line chosen", () => {
  const s = position(["d3"], ["c3", "b3", "f3", "g3", "a5"]);
  assert.ok(!keys(s).includes(moveKey(mv("d3", "e3"))));
  const forward = game.clone(s), back = game.clone(s);
  game.applyMove(forward, mv("d3", "e3", "f3"));
  assert.deepEqual(names(forward, BLACK), ["a5", "b3", "c3"]);
  game.applyMove(back, mv("d3", "e3", "c3"));
  assert.deepEqual(names(back, BLACK), ["a5", "f3", "g3"]);
  const shown = game.selectionPieces(s, mv("d3", "e3")).filter((p) => p.player === WHITE);
  assert.deepEqual(shown.map((p) => p.id), [at("e3")]);
});

test("Fanorona: the same piece may capture on, or stop", () => {
  // a1-a2 takes a3; then a2-b2 takes c2.
  const s = position(["a1", "i1"], ["a3", "c2", "i5"]);
  game.applyMove(s, mv("a1", "a2"));
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.forcedCell(s), at("a2"));
  assert.deepEqual(keys(s), list("stop", ["a2", "b2"]));
  const t = game.clone(s);
  game.applyMove(t, "stop");
  assert.equal(game.toMove(t), BLACK);
  assert.deepEqual(names(t, BLACK), ["c2", "i5"]);
  game.applyMove(s, mv("a2", "b2"));
  assert.equal(game.toMove(s), BLACK);   // nothing more to capture
  assert.deepEqual(names(s, BLACK), ["i5"]);
  assert.deepEqual(s.trail, mv("a1", "a2", "b2"));
});

test("Fanorona: going on is compulsory with that option", () => {
  const s = position(["a1", "i1"], ["a3", "c2", "i5"], { further: "compulsory" });
  game.applyMove(s, mv("a1", "a2"));
  assert.deepEqual(keys(s), list(["a2", "b2"]));
});

test("Fanorona: not twice running in one direction, nor back to a point", () => {
  // b2-c2 takes a2 by withdrawal; c2-d2 would take e2 but goes the same way.
  const s = position(["b2", "i1"], ["a2", "e2", "i5"]);
  game.applyMove(s, mv("b2", "c2"));
  assert.equal(game.toMove(s), BLACK);
  // c2-b2 takes a2 by approach; b2-c2 would then take d2, but returns.
  const t = position(["c2", "i1"], ["a2", "d2", "i5"]);
  game.applyMove(t, mv("c2", "b2", "a2"));
  assert.equal(game.toMove(t), BLACK);
  assert.deepEqual(names(t, BLACK), ["d2", "i5"]);
});

test("Fanorona: capturing every piece wins, even in mid-turn", () => {
  const s = position(["a1"], ["a3"]);
  game.applyMove(s, mv("a1", "a2"));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("Fanorona: a player with no move passes", () => {
  const s = position(["a1"], ["a2", "b1", "b2", "a3", "c1", "c3"]);
  assert.deepEqual(game.legalMoves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.toMove(s), BLACK);
});

test("Fanorona: draws by repetition and by quiet moves", () => {
  const cycle = [mv("a1", "a2"), mv("i5", "i4"), mv("a2", "a1"), mv("i4", "i5")];
  const s = position(["a1"], ["i5"]);
  for (let i = 0; i < 8; i++) {
    assert.equal(game.outcome(s), null);
    game.applyMove(s, cycle[i % 4]);
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");
  const t = position(["a1"], ["i5"]);
  t.quiet = QUIET_LIMIT - 1;
  game.applyMove(t, cycle[0]);
  assert.equal(t.reason, "quiet");
});

test("Fanorona: the AI finds a two-step win", () => {
  const s = position(["a1", "i1"], ["a3", "c2"]);
  const search = () => mcts(game, s, { timeMs: 1e6, iterations: 50, rng: seededRng(1) });
  assert.deepEqual(search(), mv("a1", "a2"));
  game.applyMove(s, search());
  assert.deepEqual(search(), mv("a2", "b2"));
});

// ---- the swap rule ----

// Play whole turns of the first legal capture, ending each as soon as it may.
function offered(opts = {}) {
  const s = newGame(game, { swap: "3", ...opts });
  while (s.turns < 3) {
    assert.equal(game.toMove(s), WHITE);
    assert.ok(!game.legalMoves(s).includes("swap"));
    game.applyMove(s, s.chain && game.legalMoves(s).includes("stop") ? "stop" : game.legalMoves(s)[0]);
  }
  return s;
}

test("Fanorona: no swap without the swap rule", () => {
  const s = newGame(game, {});
  while (s.turns < 3) game.applyMove(s, s.chain ? "stop" : game.legalMoves(s)[0]);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("Fanorona: the first player makes three turns, then Black may swap", () => {
  for (const further of ["optional", "compulsory"]) {
    const s = offered({ further });
    assert.equal(game.toMove(s), BLACK);
    assert.ok(game.legalMoves(s).includes("swap"));
    const before = [...s.cells], counts = s.counts;
    const declined = game.clone(s);
    game.applyMove(declined, game.legalMoves(declined)[0]);
    assert.ok(!game.legalMoves(declined).includes("swap"));
    game.applyMove(s, "swap");
    // Turned half round, colors exchanged, White to move.
    assert.deepEqual([...s.cells], before.reverse().map((p) => p && 3 - p));
    assert.deepEqual(s.counts, { [WHITE]: counts[BLACK], [BLACK]: counts[WHITE] });
    assert.equal(game.toMove(s), WHITE);
    assert.ok(!game.legalMoves(s).includes("swap"));
  }
});

test("Fanorona: the swap keeps the setup's shape", () => {
  const s = newGame(game, {}), start = [...s.cells];
  base.swapColours(s);
  assert.deepEqual([...s.cells], start);
});

test("Fanorona: the AI swaps a bad position for Black and keeps a good one", () => {
  assert.equal(offers(base, newGame(base, { swap: "3" })).length, 724);
  // Offers that one side won in every one of 8 or 9 self-play games.
  const list = offers(base, newGame(base, { swap: "3", further: "compulsory" }));
  const answer = (i) => {
    const s = game.clone(list[i].state);
    s.swapClosed = false;
    return mcts(game, s, { timeMs: 1e6, iterations: 500, rng: seededRng(1) });
  };
  for (const i of [154, 220]) assert.equal(answer(i), "swap");
  for (const i of [188, 203]) assert.notEqual(answer(i), "swap");
});

test("Fanorona: the AI offers listed positions", () => {
  for (const further of ["optional", "compulsory"]) {
    const possible = new Set(offers(base, newGame(base, { swap: "3", further })).map((o) => pack(o.state.cells)));
    for (const key of OFFERS[further].trim().split(/\s+/)) assert.ok(possible.has(key), key);
    for (let seed = 1; seed <= 3; seed++) {
      const rng = seededRng(seed), s = newGame(game, { swap: "3", further });
      while (s.turns < 3) game.applyMove(s, mcts(game, s, { timeMs: 0, iterations: 1, rng }));
      assert.ok(OFFERS[further].includes(pack(s.cells)));
    }
  }
});
