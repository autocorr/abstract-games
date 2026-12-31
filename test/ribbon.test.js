import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/ribbon/game.js";
import { solve } from "../games/ribbon/solve.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";

const { counts, trapped } = internals;
const start = (size = 48, swap = "after") => newGame(game, { size, swap });
const dests = (s) => game.legalMoves(s).filter(Array.isArray).map(([id]) => id).sort((a, b) => a - b);
const randomMove = (s, rng) => { const m = game.legalMoves(s); return m[Math.floor(rng() * m.length)]; };

test("ribbons: a square grid of rows and columns, without the short edges", () => {
  for (const size of [48, 160]) {
    const { board } = start(size);
    const seen = new Set();
    board.cells.forEach(({ x, y, tags: { row, col } }, id) => {
      seen.add(`${row},${col}`);
      const linked = board.links[id].filter((to) => to >= 0);
      assert.ok(linked.every((to) => board.neighbours[id].includes(to)));
      // All neighbors but at most one, the one across the short edge.
      assert.ok(board.neighbours[id].length - linked.length <= 1);
      board.links[id].forEach((to, d) => {
        if (to < 0) return;
        assert.equal(board.links[to][(d + 2) % 4], id);
        const t = board.cells[to];
        assert.deepEqual([t.tags.col - col, t.tags.row - row], [[1, 0], [0, 1], [-1, 0], [0, -1]][d]);
        // Horizontal ribbons are drawn across, vertical ones down.
        assert.ok(d % 2 ? Math.abs(t.y - y) > Math.abs(t.x - x) : Math.abs(t.x - x) > Math.abs(t.y - y));
      });
    });
    assert.equal(seen.size, size);
  }
});

test("the colored scheme: rows light or dark, columns orange or blue", () => {
  const { board } = start(160);
  const fill = game.colorSchemes.ribbons.cellFill;
  const byParity = new Map();
  for (const c of board.cells) {
    const key = `${c.tags.row % 2},${c.tags.col % 2}`;
    if (!byParity.has(key)) byParity.set(key, fill(c));
    assert.equal(fill(c), byParity.get(key));
  }
  assert.equal(new Set(byParity.values()).size, 4);
});

test("the pawn moves like a rook, stopping before stones, and leaves a stone", () => {
  const s = start();
  assert.equal(game.legalMoves(s).length, 48);
  const at = s.board.rays.findIndex((rays) => rays.length === 5 && rays[0].length >= 3);
  game.applyMove(s, [at]);
  assert.equal(game.toMove(s), 1, "Black places the pawn and moves first");
  assert.equal(s.cells[at], 0, "no stone under the pawn");
  assert.deepEqual(dests(s), s.board.rays[at].flat().sort((a, b) => a - b));
  // The fifth path is one step, to the neighbor on neither ribbon.
  const [step] = s.board.rays[at][4];
  assert.equal(s.board.rays[at][4].length, 1);
  assert.ok(s.board.neighbours[at].includes(step) && !s.board.links[at].includes(step));
  const ray = s.board.rays[at][0];
  const blocked = game.clone(s);
  blocked.cells[ray[1]] = 2;
  assert.ok(dests(blocked).includes(ray[0]));
  assert.ok(!dests(blocked).includes(ray[1]) && !dests(blocked).includes(ray[2]));
  game.applyMove(s, [ray[1]]);
  assert.equal(s.cells[at], 1);
  assert.equal(s.pawn, ray[1]);
  assert.equal(s.cells.filter(Boolean).length, 1);
  assert.equal(game.toMove(s), 2);
});

test("swap after the first move: Black's stone becomes White's, and Black moves", () => {
  const s = start();
  game.applyMove(s, [20]);
  assert.ok(!game.legalMoves(s).includes("swap"));
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.ok(game.legalMoves(s).includes("swap"));
  game.applyMove(s, "swap");
  assert.equal(s.cells[20], 2);
  assert.equal(game.toMove(s), 1);
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.ok(!game.legalMoves(s).includes("swap"));
});

test("swap before the first move: White moves first or lets Black", () => {
  const s = start(48, "before");
  game.applyMove(s, [20]);
  assert.equal(game.toMove(s), 2);
  assert.ok(game.legalMoves(s).includes("yield") && !game.legalMoves(s).includes("swap"));
  const yielded = game.clone(s);
  game.applyMove(yielded, "yield");
  assert.equal(game.toMove(yielded), 1);
  assert.ok(!game.legalMoves(yielded).includes("yield"));
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.equal(s.cells[20], 2);
  assert.equal(game.toMove(s), 1);
  assert.ok(game.legalMoves(s).every(Array.isArray));
});

test("a trapped pawn: every neighbor is filled, and the majority wins", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 400; g++) {
    const s = start(g % 2 ? 48 : 160, g % 4 < 2 ? "after" : "before");
    while (!game.outcome(s)) game.applyMove(s, randomMove(s, rng));
    assert.ok(trapped(s.board, s.cells, s.pawn));
    assert.equal(game.legalMoves(s).length, 0);
    const [empty, b, w] = counts(s.board, s.cells, s.pawn);
    assert.equal(empty, 0);
    assert.equal((b + w) % 2, 1);
    assert.equal(game.outcome(s).winner, b > w ? 1 : 2);
  }
});

test("playouts end in a trapped pawn with a winner", () => {
  const rng = seededRng(3);
  for (let g = 0; g < 200; g++) {
    const s = start(g % 2 ? 48 : 160);
    for (let k = g % 9; k > 0 && !game.outcome(s); k--) game.applyMove(s, randomMove(s, rng));
    const w = game.playout(s, rng);
    assert.ok(w === 1 || w === 2);
  }
});

// Plain minimax over the game's own rules, with no table.
function minimax(s) {
  const end = game.outcome(s);
  if (end) return end.winner;
  const p = game.toMove(s);
  for (const m of game.legalMoves(s)) {
    const next = game.clone(s);
    game.applyMove(next, m);
    if (minimax(next) === p) return p;
  }
  return 3 - p;
}

test("the solver agrees with plain minimax, and its move wins", () => {
  const rng = seededRng(11);
  let checked = 0, lost = 0;
  while (checked < 150) {
    const s = start();
    for (let k = 0; k < 23 && !game.outcome(s); k++) {
      const moves = game.legalMoves(s).filter(Array.isArray);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    if (game.outcome(s)) continue;
    const { wins, move } = solve(s);
    assert.equal(minimax(s) === game.toMove(s), wins);
    if (wins) {
      const p = game.toMove(s);
      game.applyMove(s, [move]);
      assert.equal(minimax(s), p);
    } else lost++;
    checked++;
  }
  assert.ok(lost > 5 && lost < 145);
});

test("the AI returns a legal move", () => {
  for (const swap of ["after", "before"]) {
    const s = start(48, swap);
    for (let k = 0; k < 6 && !game.outcome(s); k++) {
      const move = mcts(game, s, { iterations: 200, rng: seededRng(k) });
      assert.ok(game.legalMoves(s).some((m) => String(m) === String(move)));
      game.applyMove(s, move);
    }
  }
});
