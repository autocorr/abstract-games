import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/storisende/game.js";
import { newGame, moveKey } from "../common/engine.js";

const { pieceMoves, scores, canCatchUp, VIRGIN, TERRITORY, WALL } = internals;

const at = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const keys = (moves) => moves.map(moveKey).sort();

// A position in play with the given pieces: [[name, player, height], ...].
function position(pieces, { size = 4, turn = 1 } = {}) {
  const s = newGame(game, { size, men: 2 });
  s.phase = "play";
  s.left = 0;
  s.swapClosed = true;
  s.turn = turn;
  for (const [name, p, h] of pieces) {
    s.owner[at(s, name)] = p;
    s.height[at(s, name)] = h;
  }
  return s;
}
const play = (s, a, b) => game.applyMove(s, [at(s, a), at(s, b)]);

test("opening: Black places, White may swap, then the other placer moves first", () => {
  const s = newGame(game, { size: 4, men: 3 });
  for (const n of ["d4", "d4", "c3"]) {
    assert.equal(game.toMove(s), 1);
    game.applyMove(s, [at(s, n)]);
  }
  assert.equal(game.toMove(s), 2);
  assert.ok(game.legalMoves(s).includes("swap"));
  game.applyMove(s, "swap");
  assert.equal(s.owner[at(s, "d4")], 2);
  assert.equal(s.height[at(s, "d4")], 2);
  assert.equal(game.toMove(s), 1);
  // Black may not place on White's men.
  assert.ok(!keys(game.legalMoves(s)).includes(String(at(s, "d4"))));
  for (const n of ["e5", "e5", "e5"]) game.applyMove(s, [at(s, n)]);
  assert.equal(s.phase, "play");
  assert.equal(game.toMove(s), 2);
  assert.ok(game.legalMoves(s).includes("pass"));
});

test("pieces move exactly their height, splitting from the top", () => {
  const s = position([["d4", 1, 2]]);
  const moves = keys(pieceMoves(s));
  // Two cells (whole stack) or one (top man) in each of six directions.
  assert.equal(moves.length, 12);
  play(s, "d4", "e4");   // the top man, one cell
  assert.equal(s.height[at(s, "d4")], 1);
  assert.equal(s.tile[at(s, "d4")], VIRGIN);   // not vacated
  assert.equal(s.height[at(s, "e4")], 1);
});

test("vacating a virgin cell makes territory; a double sprouts a man", () => {
  const s = position([["d4", 1, 2], ["a4", 2, 1]]);
  play(s, "d4", "f4");
  assert.equal(s.tile[at(s, "d4")], TERRITORY);
  assert.equal(s.owner[at(s, "d4")], 1);
  assert.equal(s.height[at(s, "d4")], 1);
  assert.equal(s.height[at(s, "f4")], 2);
});

test("a cell between two territories becomes Wall", () => {
  const s = position([["c4", 1, 1], ["e4", 1, 1], ["d4", 1, 1], ["a4", 2, 1]]);
  play(s, "c4", "c5");
  game.applyMove(s, "pass");
  play(s, "e4", "e5");
  game.applyMove(s, "pass");
  assert.equal(s.tile[at(s, "c4")], TERRITORY);
  assert.equal(s.tile[at(s, "e4")], TERRITORY);
  assert.notEqual(s.label[at(s, "c4")], s.label[at(s, "e4")]);
  play(s, "d4", "d3");
  assert.equal(s.tile[at(s, "d4")], WALL);
});

test("the Wall blocks pieces below it unless a friendly man stands on it", () => {
  const s = position([["b4", 1, 3], ["g4", 2, 2]]);
  s.tile[at(s, "c4")] = WALL;
  let moves = keys(pieceMoves(s));
  assert.ok(!moves.includes(moveKey([at(s, "b4"), at(s, "c4")])), "never lands on the Wall");
  assert.ok(!moves.includes(moveKey([at(s, "b4"), at(s, "d4")])), "cannot jump an empty Wall cell");
  s.owner[at(s, "c4")] = 1;
  s.height[at(s, "c4")] = 1;
  moves = keys(pieceMoves(s));
  assert.ok(moves.includes(moveKey([at(s, "b4"), at(s, "d4")])));
  assert.ok(moves.includes(moveKey([at(s, "b4"), at(s, "e4")])));
  assert.ok(!moves.includes(moveKey([at(s, "b4"), at(s, "c4")])));
  // From the Wall a piece goes anywhere along its line.
  const t = position([["c4", 2, 1]], { turn: 2 });
  t.tile[at(t, "c4")] = WALL;
  t.tile[at(t, "d4")] = WALL;
  assert.ok(keys(pieceMoves(t)).includes(moveKey([at(t, "c4"), at(t, "d4")])));
});

test("landing on the opponent captures the whole stack", () => {
  const s = position([["d4", 1, 1], ["e4", 2, 5]]);
  const info = play(s, "d4", "e4");
  assert.equal(info.captured, 5);
  assert.equal(s.owner[at(s, "e4")], 1);
  assert.equal(s.height[at(s, "e4")], 1);
});

test("two passes end the game; nations held alone score their cells", () => {
  const s = position([["d4", 1, 1], ["a4", 2, 1]]);
  // A Wall line splitting off the corner a4 (its two neighbours on the board).
  for (const n of ["b4", "a5", "b3"]) s.tile[at(s, n)] = WALL;
  const { score } = scores(s);
  assert.equal(score[2], 1);
  assert.equal(score[1], 37 - 4);
  game.applyMove(s, "pass");
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.equal(game.legalMoves(s).length, 0);
});

test("a nation with both colors counts for no one", () => {
  const s = position([["d4", 1, 1], ["a4", 2, 1]]);
  const { score } = scores(s);
  assert.deepEqual([score[1], score[2]], [0, 0]);
});

test("100 plies without a conversion or capture end the game", () => {
  const s = position([["d4", 1, 1], ["a4", 2, 1]]);
  s.tile[at(s, "d4")] = TERRITORY;
  s.tile[at(s, "e4")] = TERRITORY;
  s.played = 2;
  s.quiet = 99;
  play(s, "d4", "e4");
  assert.equal(game.outcome(s), null);
  game.applyMove(s, "pass");
  assert.equal(s.reason, "quiet");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  // A conversion resets the count.
  const t = position([["d4", 1, 1], ["a4", 2, 1]]);
  t.played = 2;
  t.quiet = 99;
  play(t, "d4", "e4");
  assert.equal(t.quiet, 0);
});

test("a player with no men loses", () => {
  const s = position([["d4", 1, 1], ["e4", 2, 1]]);
  s.played = 2;
  play(s, "d4", "e4");
  assert.equal(s.reason, "no men");
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("a player behind who can no longer gain territory loses", () => {
  // Wall cuts off the corner a4; White holds it, Black holds the rest.
  const s = position([["d4", 1, 1], ["d5", 1, 1], ["a4", 2, 1]]);
  for (const n of ["b4", "a5", "b3"]) s.tile[at(s, n)] = WALL;
  s.played = 2;
  assert.equal(canCatchUp(s, 2), false);
  assert.equal(canCatchUp(s, 1), true);
  play(s, "d5", "e5");
  assert.equal(s.reason, "hopeless");
  assert.deepEqual(game.outcome(s), { winner: 1 });
  // Ahead with one man, the game goes on.
  const t = position([["d4", 1, 1], ["d5", 1, 1], ["a4", 2, 1]], { turn: 2 });
  for (const n of ["b4", "a5", "b3"]) t.tile[at(t, n)] = WALL;
  t.played = 2;
  game.applyMove(t, "pass");
  assert.equal(game.outcome(t), null);
});

test("the swap hint explains that Black places in reply", () => {
  const s = newGame(game, { size: 4, men: 2 });
  game.applyMove(s, [at(s, "d4")]);
  game.applyMove(s, [at(s, "d4")]);
  assert.match(game.turnHint(s), /Black places 2 men in reply, then you move first/);
});

test("the AI places doubles, and swaps only against a strong placement", () => {
  const s = newGame(game, { size: 4, men: 4 });
  const first = game.aiMove(s, { timeMs: 50 });
  game.applyMove(s, first);
  assert.deepEqual(game.aiMove(s, { timeMs: 50 }), first, "the second man completes the double");

  const placed = (cells) => {
    const t = newGame(game, { size: 4, men: 4 });
    for (const n of cells) game.applyMove(t, [at(t, n)]);
    return t;
  };
  assert.equal(game.aiMove(placed(["d4", "d4", "c3", "c3"]), { timeMs: 500 }), "swap");
  assert.notEqual(game.aiMove(placed(["a4", "d1", "g1", "g4"]), { timeMs: 500 }), "swap");
});

test("in play, the AI passes after a pass when that wins", () => {
  // Black holds all but the walled-off corner a4, where White's man stands.
  const s = position([["d4", 1, 1], ["d5", 1, 1], ["a4", 2, 1]], { turn: 2 });
  for (const n of ["b4", "a5", "b3"]) s.tile[at(s, n)] = WALL;
  s.played = 2;
  game.applyMove(s, "pass");
  assert.equal(game.aiMove(s, { timeMs: 10 }), "pass");
  // Behind (but with a double, so not yet lost), it does not.
  const t = position([["d4", 1, 1], ["d5", 1, 1], ["a4", 2, 2]], { turn: 1 });
  for (const n of ["b4", "a5", "b3"]) t.tile[at(t, n)] = WALL;
  t.played = 2;
  game.applyMove(t, "pass");
  assert.equal(game.outcome(t), null);
  assert.equal(game.aiMove(t, { timeMs: 10 }), null);
});
