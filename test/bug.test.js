import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/bug/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { analyze, shapeOf, growCells, findEats } = internals;

// A position on a board of the given side: stones at axial [q, r] cells,
// with `turn` to move at the start of a turn.
function position(size, black, white, turn = 1) {
  const s = newGame(game, { size });
  const at = (qr) => s.board.at(...qr);
  for (const qr of black) s.cells[at(qr)] = 1;
  for (const qr of white) s.cells[at(qr)] = 2;
  s.turn = turn;
  s.options = growCells(s.board, s.cells, turn, analyze(s.board, s.cells));
  return { s, at };
}

const cellsOf = (s) => new Set(game.legalMoves(s).map(([id]) => id));

test("the boards are hexagons of 19, 37, 61 and 91 cells", () => {
  for (const [size, n] of [[3, 19], [4, 37], [5, 61], [6, 91]]) assert.equal(newGame(game, { size }).board.size, n);
});

test("shapes up to turning and reflection: 1, 1, 3, 7 and 22 of sizes 1 to 5", () => {
  const s = newGame(game, { size: 6 });
  const { board } = s;
  const centre = board.at(0, 0);
  // Every connected set of n cells holding the centre, grown cell by cell.
  let sets = new Map([[String(centre), [centre]]]);
  const counts = [];
  for (let n = 1; n <= 5; n++) {
    const shapes = new Set([...sets.values()].map((ids) => shapeOf(board, { ids, shape: null })));
    counts.push(shapes.size);
    const next = new Map();
    for (const ids of sets.values()) {
      for (const c of ids) for (const nb of board.neighbours[c]) {
        if (ids.includes(nb)) continue;
        const grown = [...ids, nb].sort((x, y) => x - y);
        next.set(grown.join(","), grown);
      }
    }
    sets = next;
  }
  assert.deepEqual(counts, [1, 1, 3, 7, 22]);
});

test("a grow may not merge bugs or outgrow the largest bug", () => {
  // Black singles at (-1,0) and (1,0); a white pair far off.
  const { s, at } = position(4, [[-1, 0], [1, 0]], [[0, 3], [1, 2]]);
  const legal = cellsOf(s);
  assert.ok(!legal.has(at([0, 0])), "touches both black bugs");
  assert.ok(legal.has(at([-2, 0])), "grows a single to two, the largest size");
  assert.ok(legal.has(at([-3, 3])), "a new bug");
  // With only singles on the board, no bug may grow.
  const { s: t, at: at2 } = position(4, [[-1, 0]], [[2, 0]]);
  assert.ok(!cellsOf(t).has(at2([-2, 0])));
  assert.ok(cellsOf(t).has(at2([-3, 3])));
});

test("a bug eats a touching enemy bug of its shape, then grows, possibly onto it", () => {
  // White single at (1,0); Black starts a bug at (0,0) beside it.
  const { s, at } = position(4, [], [[1, 0], [-3, 3]]);
  game.applyMove(s, [at([0, 0])]);
  assert.equal(game.toMove(s), 1);
  assert.equal(s.phase, "eat");
  assert.deepEqual(new Set(s.eats.flatMap((e) => e.eaten)), new Set([at([1, 0])]));
  assert.ok(cellsOf(s).has(at([1, 0])), "the bonus may go where the eaten bug was");
  const info = game.applyMove(s, [at([1, 0])]);
  assert.equal(info.eaten, 1);
  assert.equal(s.cells[at([1, 0])], 1);
  assert.equal(game.toMove(s), 2);
  assert.equal(s.phase, "grow");
});

test("bugs of different shapes do not eat", () => {
  // A black line of three beside a white bent three.
  const { s } = position(4, [[0, 0], [1, 0], [2, 0]], [[0, 1], [-1, 2], [-2, 2]]);
  const a = analyze(s.board, s.cells);
  assert.equal(findEats(s.board, s.cells, 1, a).length, 0);
  // The same white bug straightened is eaten.
  const { s: t } = position(4, [[0, 0], [1, 0], [2, 0]], [[0, 1], [-1, 1], [-2, 1]]);
  assert.equal(findEats(t.board, t.cells, 1, analyze(t.board, t.cells)).length, 1);
});

test("a bug that could only grow by merging does not eat", () => {
  // Black single in the corner (2,0) beside a white single at (2,-1). Every
  // cell it could grow into touches another black bug.
  const black = [[2, 0], [2, -2], [1, -2], [0, 1], [-1, 1]];
  const { s } = position(3, black, [[2, -1]]);
  assert.equal(findEats(s.board, s.cells, 1, analyze(s.board, s.cells)).length, 0);
  // Without the pair at (0,1), (-1,1) it may grow to (1,0) or (1,1), and eats.
  const { s: t, at } = position(3, black.slice(0, 3), [[2, -1]]);
  const eats = findEats(t.board, t.cells, 1, analyze(t.board, t.cells));
  assert.equal(eats.length, 1);
  assert.deepEqual(new Set(eats[0].cells), new Set([at([1, 0]), at([1, 1])]));
});

test("eats chain: a bug that grows into a new shape eats again", () => {
  // White single at (1,0), white pair at (-2,0), (-3,0).
  const { s, at } = position(4, [], [[1, 0], [-2, 0], [-3, 0]]);
  game.applyMove(s, [at([0, 0])]);
  // Growing west makes a pair beside the white pair.
  game.applyMove(s, [at([-1, 0])]);
  assert.equal(s.cells[at([1, 0])], 0);
  assert.equal(game.toMove(s), 1);
  assert.equal(s.phase, "eat");
  assert.deepEqual(new Set(s.eats.flatMap((e) => e.eaten)), new Set([at([-2, 0]), at([-3, 0])]));
  game.applyMove(s, [at([-2, 0])]);
  assert.equal(game.toMove(s), 2);
  assert.deepEqual(s.last.eaten.length, 3);
  // Growing east onto the eaten cell instead ends the turn.
  const { s: t, at: at2 } = position(4, [], [[1, 0], [-2, 0], [-3, 0]]);
  game.applyMove(t, [at2([0, 0])]);
  game.applyMove(t, [at2([1, 0])]);
  assert.equal(game.toMove(t), 2);
});

test("the player to move who cannot grow wins", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 200; g++) {
    const s = newGame(game, { size: [3, 4][g % 2] });
    while (game.legalMoves(s).length) {
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    assert.equal(s.winner, s.turn);
    assert.equal(growCells(s.board, s.cells, s.turn, analyze(s.board, s.cells)).length, 0);
    assert.deepEqual(game.outcome(s), { winner: s.turn });
  }
});

test("no turn ends with an eat left to make", () => {
  const rng = seededRng(9);
  for (let g = 0; g < 100; g++) {
    const s = newGame(game, { size: 4 });
    while (!s.winner) {
      const before = s.turn;
      game.applyMove(s, game.legalMoves(s)[Math.floor(rng() * game.legalMoves(s).length)]);
      if (s.turn !== before) {
        assert.equal(findEats(s.board, s.cells, before, analyze(s.board, s.cells)).length, 0);
      }
    }
  }
});

test("the log names the eats", () => {
  const { s, at } = position(4, [], [[1, 0], [-3, 3]]);
  game.applyMove(s, [at([0, 0])]);
  const before = game.clone(s);
  const info = game.applyMove(s, [at([1, 0])]);
  assert.equal(game.moveText(before, [at([1, 0])], info), `${s.board.cells[at([1, 0])].tags.name} (eats 1)`);
});
