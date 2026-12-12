import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/puluc/game.js";
import { newGame, moveKey, CHANCE, sampleChance } from "../common/engine.js";
import { playAndDescribe } from "../common/log.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { WHITE: W, BLACK: B, HOME, THROWS, freePieces } = internals;

// A position from stacks listed bottom to top ("WB": a white piece under
// a black one) by cell, `turn` to move with `thrown`.
function position(cells, { turn = W, thrown = 0, removed = [0, 0] } = {}) {
  const s = newGame(game);
  s.stacks = s.stacks.map(() => []);
  for (const [id, str] of Object.entries(cells)) s.stacks[id] = [...str].map((c) => (c === "W" ? W : B));
  s.turn = turn;
  s.removed = { [W]: removed[0], [B]: removed[1] };
  if (thrown) game.applyMove(s, "throw:" + thrown);
  return s;
}
const text = (s, m) => playAndDescribe(game, s, m).entry.text;
const keys = (s) => game.legalMoves(s).map(moveKey).sort();
const str = (st) => st.map((p) => (p === W ? "W" : "B")).join("");

test("eleven spaces, five pieces in each city; White throws first", () => {
  const s = newGame(game);
  assert.equal(s.board.cells.length, 12, "eleven spaces and the tray for the lots");
  assert.equal(str(s.stacks[0]), "WWWWW");
  assert.equal(str(s.stacks[10]), "BBBBB");
  assert.equal(game.toMove(s), CHANCE);
  assert.equal(game.currentPlayer(s), W);
});

test("the four lots: 1-4 marked sides, 5 when all are blank", () => {
  const p = Object.fromEntries(game.chances(newGame(game)).map((o) => [o.move, o.p * 16]));
  assert.deepEqual(p, { "throw:1": 4, "throw:2": 6, "throw:3": 4, "throw:4": 1, "throw:5": 1 });
  assert.equal(THROWS.reduce((a, o) => a + o.p, 0), 1);
});

test("entering counts the first track space as one, for either side", () => {
  const s = newGame(game);
  game.applyMove(s, "throw:3");
  assert.deepEqual(keys(s), ["0-3"]);
  game.applyMove(s, [0, 3]);
  assert.equal(str(s.stacks[3]), "W");
  game.applyMove(s, "throw:2");
  assert.deepEqual(keys(s), ["10-8"]);
});

test("you may not land on a stack you top", () => {
  const s = position({ 0: "WW", 2: "W", 4: "W" }, { thrown: 2 });
  assert.deepEqual(keys(s), ["4-6"], "entering and the piece on 2 are blocked");
});

test("landing on an enemy captures the stack; captives ride under the captor", () => {
  const s = position({ 0: "WWWW", 3: "W", 5: "B", 10: "BBBB" }, { thrown: 2 });
  const info = game.applyMove(s, [3, 5]);
  assert.equal(info.capture, 1);
  assert.equal(str(s.stacks[5]), "BW");
  assert.equal(text(position({ 0: "WWWW", 3: "W", 5: "B", 10: "BBBB" }, { thrown: 2 }), [3, 5]), "3×5");
  // Black recaptures the stack from its city: the white captor becomes a
  // captive and the black piece is freed.
  game.applyMove(s, "throw:5");
  assert.ok(keys(s).includes("10-5"));
  game.applyMove(s, [10, 5]);
  assert.equal(str(s.stacks[5]), "BWB");
  assert.equal(freePieces(s, B), 5);
  assert.equal(freePieces(s, W), 4);
});

test("reaching or passing the enemy city: your pieces go home, captives are removed", () => {
  const s = position({ 0: "W", 8: "BWBW", 10: "BBB" }, { thrown: 4 });
  assert.ok(keys(s).includes("8-10"));
  const info = game.applyMove(s, [8, 10]);
  assert.deepEqual([info.home, info.removed], [2, 2]);
  assert.equal(str(s.stacks[0]), "WWW");
  assert.equal(s.stacks[8].length, 0);
  assert.equal(str(s.stacks[10]), "BBB", "pieces in their city are not captured");
  assert.equal(s.removed[B], 2);
});

test("you win when every enemy piece is removed or captive", () => {
  const s = position({ 2: "BBW", 7: "B" }, { thrown: 5, removed: [0, 2] });
  game.applyMove(s, [2, 7]);
  assert.equal(str(s.stacks[7]), "BBBW");
  assert.deepEqual(game.outcome(s), { winner: W });
  assert.deepEqual(game.legalMoves(s), []);
});

test("the stack nearest the enemy city can always move", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 50; g++) {
    const s = newGame(game);
    while (!game.outcome(s)) {
      if (game.toMove(s) === CHANCE) {
        game.applyMove(s, sampleChance(game, s, rng));
      } else {
        const moves = game.legalMoves(s);
        assert.ok(moves.length);
        game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
      }
    }
  }
});

test("log text", () => {
  const s = position({ 0: "W", 9: "BW", 10: "B" }, { thrown: 1 });
  assert.equal(text(game.clone(s), [0, 1]), "in–1");
  assert.equal(text(game.clone(s), [9, 10]), "9–home (1 removed)");
  assert.equal(text(newGame(game), "throw:5"), "threw 5");
});

test("MCTS takes the winning capture", () => {
  const s = position({ 0: "W", 3: "W", 5: "B", 10: "" }, { thrown: 2, removed: [0, 4] });
  const move = mcts(game, s, { iterations: 300, rng: seededRng(1) });
  assert.equal(moveKey(move), "3-5");
});
