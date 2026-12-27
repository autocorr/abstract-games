import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/causeway/game.js";
import { lockedStones, blackChance } from "../games/causeway/evaluate.js";
import { mcts } from "../common/ai/mcts.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, findChain, canLeave, randomMove, captures } = internals;

const id = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const move = (s, text) => text.split("-").map((n) => id(s, n));
const moves = (s) => game.legalMoves(s).map((m) => (typeof m === "string" ? m : m.map((i) => s.board.cells[i].tags.name).join("-"))).sort();

// A 40-cell position with stones on the named cells.
function position({ black = [], white = [], turn = BLACK, reach = "step" }) {
  const s = newGame(game, { size: 4, move: reach });
  s.cells.fill(0);
  for (const n of black) s.cells[id(s, n)] = BLACK;
  for (const n of white) s.cells[id(s, n)] = WHITE;
  s.turn = turn;
  s.chain = findChain(s.board, s.cells);
  return s;
}

// A bare top-to-bottom chain: black on odd ranks, white on even ones.
const BLACKS = ["b9", "b7", "b5", "b3", "b1"], WHITES = ["a8", "a6", "a4", "a2"];

test("the board starts full, with equal colors and only enemies adjacent", () => {
  for (const size of [4, 5, 6, 7]) {
    const s = newGame(game, { size });
    for (const p of [BLACK, WHITE]) assert.equal(s.cells.filter((v) => v === p).length, size * (size + 1));
    s.board.neighbours.forEach((ns, i) => ns.forEach((n) => assert.notEqual(s.cells[i], s.cells[n])));
  }
});

test("a turn is a capture, and then a step or none", () => {
  const s = newGame(game, { size: 4 });
  game.applyMove(s, move(s, "b3-c4"));
  assert.equal(s.cells[id(s, "b3")], 0);
  assert.equal(s.cells[id(s, "c4")], BLACK);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(moves(s), ["c4-b3", "stay"]);   // the other stones beside b3 are white
  const t = game.clone(s);
  game.applyMove(t, "stay");
  assert.equal(game.toMove(t), WHITE);
  game.applyMove(s, move(s, "c4-b3"));
  assert.deepEqual([s.cells[id(s, "b3")], s.cells[id(s, "c4")]], [BLACK, 0]);
  assert.equal(game.toMove(s), WHITE);
});

test("the move after a capture: a step, two, a straight slide, or a slide along a path", () => {
  // White's g8 is loose; the black stone at f5 stands in its way.
  const goes = (reach) => {
    const s = position({ black: [...BLACKS, "f5", "c8"], white: [...WHITES, "g8"], turn: WHITE, reach });
    s.stepping = true;
    return moves(s).filter((m) => m.startsWith("g8-")).map((m) => m.slice(3));
  };
  const step = ["f7", "f9", "h7", "h9"], two = ["e6", "e8", "g6", "i6", "i8"];
  assert.deepEqual(goes("step"), step);
  assert.deepEqual(goes("double"), [...step, ...two].sort());
  assert.deepEqual(goes("line"), [...step, "e6", "i6", "d5", "c4"].sort());
  const all = goes("path");
  for (const n of [...goes("double"), ...goes("line"), "d1", "i2"]) assert.ok(all.includes(n), n);
  assert.ok(!all.includes("f5") && !all.includes("g8"));
});

test("a longer move can mend a chain that a step cannot", () => {
  const at = (reach) => moves(position({ black: [...BLACKS, "d5"], white: WHITES, reach }));
  for (const reach of ["step", "line"]) assert.ok(!at(reach).includes("b5-a6"), reach);
  for (const reach of ["double", "path"]) assert.ok(at(reach).includes("b5-a6"), reach);
});

test("a turn with no step to make ends with the capture", () => {
  // Once c8 takes b7, every white stone is one the only chain needs.
  const s = position({ black: [...BLACKS, "g2", "h3"], white: [...WHITES, "c8"], turn: WHITE });
  game.applyMove(s, move(s, "c8-b7"));
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(moves(s), ["g2-h3", "h3-g2"]);
});

test("a capture may break the last chain only if a step mends it, and then it must", () => {
  // b5 leaves the only chain for a4; c4 cannot mend it, but a stone beside b5 can.
  const broken = { black: [...BLACKS], white: WHITES };
  assert.deepEqual(captures(position(broken)), []);
  const s = position({ black: [...BLACKS, "c6"], white: WHITES });
  assert.ok(moves(s).includes("b5-a6"));
  const before = game.clone(s), m = move(s, "b5-a6");
  game.applyMove(s, m);
  assert.equal(game.moveText(before, m), "b5×a6");
  assert.equal(s.chain, null);
  assert.ok(!game.legalMoves(s).includes("stay"));
  assert.ok(moves(s).includes("c6-b5"));
  assert.match(game.turnHint(s), /must mend/);
  game.applyMove(s, move(s, "c6-b5"));
  assert.equal(s.chain.length, 9);
});

test("stones cut off from the chain stay on the board", () => {
  const s = position({ black: [...BLACKS, "d5", "f5"], white: [...WHITES, "c4", "e4", "g4"] });
  game.applyMove(s, move(s, "d5-c4"));
  if (s.stepping) game.applyMove(s, "stay");
  for (const n of ["e4", "f5", "g4"]) assert.notEqual(s.cells[id(s, n)], 0);
  assert.equal(game.outcome(s), null);
});

test("a player with no capture passes, without a step", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "g4", "h3"] });
  assert.deepEqual(moves(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), WHITE);
});

test("the game ends when neither player can capture, and most stones in the causeway win", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c8", "f1", "h1"], turn: WHITE });
  game.applyMove(s, move(s, "c8-b7"));
  if (s.stepping) game.applyMove(s, "stay");
  assert.deepEqual(game.outcome(s), { winner: WHITE });   // 5 of 9; f1 and h1 do not count
  assert.equal(s.chain.length, 9);
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcomeLines(s), ["White holds 5 of the causeway's 9 stones."]);
});

test("random games: a chain stands after every turn, and they end at a bare odd one", () => {
  const rng = seededRng(7);
  for (const size of [4, 5, 6, 7]) for (let g = 0; g < 16; g++) {
    const s = newGame(game, { size, move: ["step", "double", "line", "path"][g % 4] });
    let passes = 0, stones = s.cells.length;
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s), m = randomMove(s, rng), stepping = s.stepping;
      assert.ok(legal.some((l) => String(l) === String(m)));
      passes = m === "pass" ? passes + 1 : 0;
      assert.ok(passes < 2, "someone can always capture");
      game.applyMove(s, m);
      if (!stepping && m !== "pass") stones--;
      assert.equal(s.cells.filter((v) => v).length, stones);
      if (!s.stepping) assert.ok(findChain(s.board, s.cells));
    }
    assert.equal(s.chain.length % 2, 1);
    for (const i of s.chain) {
      assert.ok(!canLeave(s, i));
      assert.equal(s.board.neighbours[i].filter((n) => s.cells[n] && !s.chain.includes(n)).length, 0);
    }
    assert.equal(s.winner, s.chain.filter((i) => s.cells[i] === BLACK).length * 2 > s.chain.length ? BLACK : WHITE);
  }
});

test("the evaluation finds the stones every chain needs, and treats the colors alike", () => {
  const rng = seededRng(11);
  for (const size of [4, 5, 6, 7]) for (let g = 0; g < 8; g++) {
    const s = newGame(game, { size, move: ["step", "double", "line", "path"][g % 4] }), n = size;
    // The reflection (x, y) -> (y + 1, x - 1) swaps the colors' starting cells.
    const at = new Map(s.board.cells.map((c) => [`${c.x},${c.y}`, c.id]));
    const mirror = s.board.cells.map((c) => at.get(`${c.y + 1},${c.x - 1}`));
    assert.equal(new Set(mirror).size, 2 * n * (n + 1));
    while (!game.outcome(s)) {
      game.applyMove(s, randomMove(s, rng));
      if (s.stepping) continue;
      const stones = [...s.cells.keys()].filter((i) => s.cells[i]);
      assert.deepEqual(lockedStones(s.board, s.cells), stones.filter((i) => !canLeave(s, i)));
      const p = blackChance(s.board, s.cells, BLACK, s.reach);
      assert.ok(p > 0 && p < 1);
      const swapped = new Uint8Array(s.cells.length);
      for (const i of stones) swapped[mirror[i]] = 3 - s.cells[i];
      assert.ok(Math.abs(blackChance(s.board, swapped, WHITE, s.reach) - (1 - p)) < 1e-9);
    }
  }
});

test("the AI takes a win in one", () => {
  const s = position({ black: BLACKS, white: [...WHITES, "c8"], turn: WHITE });
  const m = mcts(game, s, { iterations: 200, rng: seededRng(1) });
  game.applyMove(s, m);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
});
