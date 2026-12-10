import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/odd/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { seededRng } from "../common/rng.js";

const { analyze, scoring, CELLS, pocketOf } = internals;
const BLACK = 1, WHITE = 2;

// A full board with stones at axial coords set to `colour`, and the rest
// of the board in the other colour.
function filled(cellsOf, rest) {
  const s = newGame(game, {});
  s.cells.fill(rest);
  for (const [colour, coords] of cellsOf) for (const [q, r] of coords) s.cells[s.board.at(q, r)] = colour;
  return s;
}

test("either player may place either colour on any empty cell", () => {
  const s = newGame(game, {});
  const n = CELLS;
  assert.equal(n, 61);
  assert.equal(s.board.size, n + 2, "two pockets");
  assert.equal(game.legalMoves(s).length, 2 * n);
  game.applyMove(s, [pocketOf(WHITE), 30]);
  assert.equal(s.cells[30], WHITE);
  assert.equal(game.toMove(s), 2);
  assert.equal(game.legalMoves(s).length, 2 * (n - 1));
  game.applyMove(s, [pocketOf(BLACK), 0]);
  assert.equal(s.cells[0], BLACK);
  assert.equal(game.toMove(s), 1);
});

test("only groups of five or more score, of both colours", () => {
  // Black lines of 5 and 4 in a white sea, which is one scoring group.
  const s = filled([[BLACK, [[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, -4], [2, -4], [3, -4], [4, -4]]]], WHITE);
  const [total, black, white] = scoring(analyze(s.board, s.cells));
  assert.deepEqual([total, black, white], [2, 1, 1]);
});

test("Odd wins an odd count, Even an even one", () => {
  const s = newGame(game, {});
  const n = CELLS;
  // A random game, judged against the count.
  const rng = seededRng(5);
  while (!game.outcome(s)) {
    const moves = game.legalMoves(s);
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  const [total] = scoring(analyze(s.board, s.cells));
  assert.equal(game.outcome(s).winner, total % 2 ? 1 : 2);
  assert.equal(game.legalMoves(s).length, 0);
  assert.equal(s.stones, n);
});

test("a single-colour board is one scoring group: Odd wins", () => {
  const s = newGame(game, {});
  const n = CELLS;
  for (let id = 0; id < n; id++) game.applyMove(s, [pocketOf(BLACK), id]);
  assert.equal(game.outcome(s).winner, 1);
});

test("playouts fill the board and agree with the count", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = newGame(game, {});
    game.applyMove(s, [pocketOf(BLACK), 30]);
    const winner = game.playout(s, seededRng(seed));
    assert.ok(s.cells.every((c) => c));
    const [total] = scoring(analyze(s.board, s.cells));
    assert.equal(winner, total % 2 ? 1 : 2);
  }
});

test("the log names the colour and the cell", () => {
  const s = newGame(game, {});
  const n = CELLS;
  const name = s.board.cells[30].tags.name;
  assert.equal(describeMove(game, s, [pocketOf(WHITE), 30], null), `white ${name}`);
  assert.equal(describeMove(game, s, [pocketOf(BLACK), 30], null), `black ${name}`);
});
