import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/hawalis/game.js";
import { SOUTH, NORTH } from "../common/mancala.js";
import { newGame, moveKey } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

// South's houses A-G (outer row, left to right) then H-N (inner row,
// right to left), ids 0-13; North's a-g (outer row, right to left) then
// h-n (inner row, left to right), ids 14-27; then the stores.
const { positionKey } = game.mancala;
const store = (s, p) => s.pits[p === SOUTH ? 28 : 29];
const H = 7, K = 10, N = 13, d = 17, k = 24;

function position(south, north, turn = SOUTH, stores = [0, 0]) {
  const s = newGame(game, {});
  s.pits.set([...south, ...north, ...stores]);
  s.turn = turn;
  s.seen = { key: positionKey(s), prev: null };
  return s;
}
const keys = (s) => game.legalMoves(s).map(moveKey).map(Number).sort((a, b) => a - b);
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

test("the start: two seeds a house on four rows of seven, South first from any house", () => {
  const s = newGame(game, {});
  assert.deepEqual([...s.pits.slice(0, 28)], Array(28).fill(2));
  assert.equal(game.toMove(s), SOUTH);
  assert.deepEqual(keys(s), range(0, 14));
  const name = (id) => s.board.cells[id].tags.name;
  assert.deepEqual([0, 6, 7, 13, 14, 20, 21, 27].map(name), ["A", "G", "H", "N", "a", "g", "h", "n"]);
  // A at bottom left, H above G, a at top right, h below g.
  const at = (id) => [s.board.cells[id].x, s.board.cells[id].y];
  assert.ok(at(0)[1] > at(13)[1] && at(13)[1] > at(21)[1] && at(21)[1] > at(20)[1]);
  assert.equal(at(H)[0], at(6)[0]);
  assert.equal(at(14)[0], at(6)[0]);
  assert.equal(at(21)[0], at(20)[0]);
});

test("igGameCenter's relay example: H, then K, N and B relay, ending in D", () => {
  const s = position([0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 1], [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 0, 0, 1, 0]);
  const info = game.applyMove(s, [H]);
  assert.deepEqual(info.laps, [H, K, N, 1]);
  assert.equal(info.taken, 0);
  assert.equal(game.moveText(null, [H], info), "H (4 laps)");
});

test("igGameCenter's capture example: ending in empty K captures k and d across", () => {
  const s = position([0, 3, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 2, 0], [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 1, 0, 1, 0]);
  const info = game.applyMove(s, [H]);
  assert.deepEqual(info.caught, [k, d]);
  assert.equal(store(s, SOUTH), 3);
  assert.equal(game.moveText(null, [H], info), "H (captures 3)");
});

test("single seeds: only when no house holds more, and only into an empty house", () => {
  const south = [1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
  const north = Array(14).fill(2);
  // A and D reach empty houses; C would land on D, and N on A.
  assert.deepEqual(keys(position(south, north)), [0, 3]);
  // With a house of two, only that one.
  assert.deepEqual(keys(position([...south.slice(0, 5), 2, ...south.slice(6)], north)), [5]);
});

test("a move whose relay would never end is not allowed", () => {
  // From random play: N would relay forever.
  const s = position([2, 1, 0, 1, 0, 2, 1, 0, 5, 0, 1, 0, 1, 2], [4, 1, 0, 2, 0, 1, 0, 1, 3, 1, 0, 4, 0, 2], SOUTH, [9, 12]);
  assert.deepEqual(keys(s), [0, 5, 8]);
  const loop = { ...s, pits: s.pits.slice() };
  assert.equal(game.mancala.sow(loop.pits, N, SOUTH).laps.length, 500);
});

test("capturing all your opponent's seeds wins", () => {
  const s = position([0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0], [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], SOUTH, [26, 24]);
  game.applyMove(s, [H]);
  assert.equal(store(s, SOUTH), 29);
  assert.deepEqual(game.outcome(s), { winner: SOUTH });
  assert.equal(s.reason, "score");
});

test("with seeds but no move, you lose", () => {
  // North sows a to b; every one of South's single seeds is then blocked.
  const s = position(Array(14).fill(1), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], NORTH, [20, 21]);
  game.applyMove(s, [14]);
  assert.deepEqual(game.outcome(s), { winner: NORTH });
  assert.equal(s.reason, "stuck");
  assert.deepEqual(game.outcomeLines(s), ["South could not sow from any of their houses.", "South 20, North 21."]);
});

test("random games end, keep every seed, and a third repetition is a draw", () => {
  const rng = seededRng(11);
  let cycles = 0;
  for (let g = 0; g < 4000 && cycles < 1; g++) {
    const s = newGame(game, {});
    let plies = 0;
    while (!game.outcome(s)) {
      const ms = game.legalMoves(s);
      game.applyMove(s, ms[Math.floor(rng() * ms.length)]);
      assert.ok(++plies < 2000);
      assert.equal(s.pits.reduce((a, b) => a + b, 0), 56);
    }
    if (s.reason === "score") assert.ok(store(s, game.outcome(s).winner) >= 28);
    if (s.reason !== "cycle") continue;
    cycles++;
    assert.deepEqual(game.outcome(s), { winner: 0 });
    assert.match(game.outcomeLines(s)[0], /third time: a draw/);
  }
  assert.ok(cycles > 0, "some random game ends in a cycle");
});

test("the AI takes a winning capture", () => {
  const s = position([2, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0], [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], SOUTH, [25, 22]);
  assert.deepEqual(keys(s), [0, H]);
  const move = mcts(game, s, { timeMs: 200, rng: seededRng(1) });
  assert.deepEqual(move, [H]);
});
