import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/joust/game.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";

const { EMPTY, WHITE, BLACK, STONE } = internals;

const opts = (o = {}) => ({ size: 8, catapult: "off", ...o });
const idOf = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const nameOf = (s, id) => s.board.cells[id].tags.name;
const names = (s, moves) => moves.map((m) => m.map((id) => nameOf(s, id)).join("-")).sort();
const play = (s, ...ms) => {
  for (const m of ms) game.applyMove(s, m.split("-").map((n) => idOf(s, n)));
};

// A position from scratch, both knights placed, `turn` to move.
function position({ white, black, stones = [], turn = WHITE, catapult = "off" }) {
  const s = newGame(game, opts({ catapult }));
  s.cells.fill(EMPTY);
  s.cells[idOf(s, white)] = WHITE;
  s.cells[idOf(s, black)] = BLACK;
  for (const n of stones) s.cells[idOf(s, n)] = STONE;
  s.knight = { [WHITE]: idOf(s, white), [BLACK]: idOf(s, black) };
  s.turn = turn;
  return s;
}

test("White places on the first rank", () => {
  const s = newGame(game, opts());
  assert.equal(game.toMove(s), WHITE);
  assert.deepEqual(names(s, game.legalMoves(s)), ["a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1"]);
});

test("Black places on the last rank, not opposite White nor White's square turned half around", () => {
  const s = newGame(game, opts());
  play(s, "c1");
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(names(s, game.legalMoves(s)), ["a8", "b8", "d8", "e8", "g8", "h8"]);
});

test("on 9×9, the centre file rules out only one square", () => {
  const s = newGame(game, opts({ size: 9 }));
  play(s, "e1");
  assert.equal(game.legalMoves(s).length, 8);
});

test("knight moves skip stones and the other knight, and leave a stone", () => {
  const s = position({ white: "d4", black: "f5", stones: ["e6", "e2"] });
  assert.deepEqual(names(s, game.legalMoves(s)), ["d4-b3", "d4-b5", "d4-c2", "d4-c6", "d4-f3"]);
  play(s, "d4-f3");
  assert.equal(s.cells[idOf(s, "d4")], STONE);
  assert.equal(s.cells[idOf(s, "f3")], WHITE);
  assert.equal(game.toMove(s), BLACK);
});

test("a player whose knight cannot move loses", () => {
  // Black on a8 can only go to b6 and c7; White takes c7 and b6 is a stone.
  const s = position({ white: "e8", black: "a8", stones: ["b6"] });
  play(s, "e8-c7");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("the AI takes a win in one", () => {
  const s = position({ white: "e8", black: "a8", stones: ["b6"] });
  const move = mcts(game, s, { timeMs: 200, iterations: 2000 });
  assert.deepEqual(names(s, [move]), ["e8-c7"]);
});

test("Catapult: the knight's square stays empty and the stone goes a knight's move from the landing", () => {
  const s = position({ white: "a1", black: "h8", stones: ["c2"], catapult: "on" });
  // a1 reaches only b3; the stone may go back to a1, the square just left.
  assert.deepEqual(names(s, game.legalMoves(s)),
    ["a1-b3-a1", "a1-b3-a5", "a1-b3-c1", "a1-b3-c5", "a1-b3-d2", "a1-b3-d4"]);
  const move = ["a1", "b3", "d4"].map((n) => idOf(s, n));
  assert.equal(game.moveText(s, move), "a1–b3, stone d4");
  game.applyMove(s, move);
  assert.equal(s.cells[idOf(s, "a1")], EMPTY);
  assert.equal(s.cells[idOf(s, "b3")], WHITE);
  assert.equal(s.cells[idOf(s, "d4")], STONE);
});

test("Catapult: the stone can trap the opponent's knight", () => {
  // Black on a8 reaches only b6 (a stone) and c7, where White's stone lands.
  const s = position({ white: "f4", black: "a8", stones: ["b6"], catapult: "on" });
  play(s, "f4-e6-c7");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.cells[idOf(s, "f4")], EMPTY);
});
