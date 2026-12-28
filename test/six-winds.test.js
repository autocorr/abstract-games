import { test } from "node:test";
import assert from "node:assert/strict";
import game, { arrowOf, groupCount } from "../games/six-winds/game.js";
import { searchMove, searchBoard } from "../games/six-winds/ai.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const WHITE = 1, BLACK = 2;
const id = (s, q, r) => s.board.at(q, r);
const mv = (s, a, b) => [id(s, ...a), id(s, ...b)];
const arrows = (s) => new Set(game.legalMoves(s).map((m) => arrowOf(s.board, m).key));

// A custom position on a board of side 6: axial coordinates by player.
function position(white, black, { turn = WHITE, taken = [] } = {}) {
  const s = newGame(game, { size: 6 });
  s.cells.fill(0);
  for (const c of white) s.cells[id(s, ...c)] = WHITE;
  for (const c of black) s.cells[id(s, ...c)] = BLACK;
  s.taken = taken;
  s.turn = turn;
  return game.refresh(s);
}

test("no start allows a capture, for either player, and the sides mirror each other", () => {
  for (const size of [5, 6, 7, 8]) {
    const s = newGame(game, { size });
    const at = (p) => s.board.cells.filter((c) => s.cells[c.id] === p);
    assert.equal(at(WHITE).length, 3 * (size - 2));
    assert.equal(groupCount(s, WHITE), 3);
    assert.deepEqual(at(WHITE).map(({ coord: { q, r } }) => id(s, -q, -r)).sort(), at(BLACK).map((c) => c.id).sort());
    for (const turn of [WHITE, BLACK]) {
      s.turn = turn;
      game.refresh(s);
      assert.ok(game.legalMoves(s).length > 50);
      assert.ok(game.legalMoves(s).every((m) => s.cells[m[1]] === 0));
    }
  }
});

test("a slide takes its arrow, and all are free again after five", () => {
  const s = position([[0, 0], [-5, 0]], [[5, -5], [-5, 5]]);
  assert.equal(arrowOf(s.board, mv(s, [0, 0], [3, 0])).key, "E");
  assert.equal(arrowOf(s.board, mv(s, [0, 0], [2, -2])).key, "NE");
  assert.equal(arrowOf(s.board, mv(s, [0, 0], [0, 2])).key, "SE");
  game.applyMove(s, mv(s, [0, 0], [3, 0]));
  assert.ok(!arrows(s).has("E"));
  for (let i = 1; i < 5; i++) {
    assert.equal(s.taken.length, i);
    game.applyMove(s, game.legalMoves(s).find((m) => !s.cells[m[1]]));
  }
  assert.equal(s.turn, BLACK);   // who now has the choice of six
  assert.deepEqual(s.taken, []);
  assert.equal(arrows(s).size, 6);
});

test("sliders stop at the first piece, capturing an enemy", () => {
  const s = position([[0, 0], [0, 2], [-5, 0]], [[2, 0], [-5, 5]]);
  const to = game.legalMoves(s).filter((m) => m[0] === id(s, 0, 0)).map((m) => m[1]);
  assert.ok(to.includes(id(s, 1, 0)) && to.includes(id(s, 2, 0)) && !to.includes(id(s, 3, 0)));
  assert.ok(to.includes(id(s, 0, 1)) && !to.includes(id(s, 0, 2)) && !to.includes(id(s, 0, 3)));
  assert.deepEqual(game.applyMove(s, mv(s, [0, 0], [2, 0])), { arrow: "E", captured: true });
});

test("uniting your pieces wins, and uniting both sides wins for the mover", () => {
  const s = position([[0, 0], [3, 0]], [[5, -5], [-5, 5]]);
  game.applyMove(s, mv(s, [3, 0], [1, 0]));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  // White takes the piece that kept Black apart.
  const lone = position([[0, 0], [-5, 0]], [[3, 0], [-5, 5], [-4, 5]]);
  game.applyMove(lone, mv(lone, [0, 0], [3, 0]));
  assert.deepEqual(game.outcome(lone), { winner: BLACK });
  const both = position([[1, 0], [3, -1]], [[3, 0], [-5, 5], [-4, 5]]);
  game.applyMove(both, mv(both, [1, 0], [3, 0]));
  assert.deepEqual(game.outcome(both), { winner: WHITE });
});

test("a third repetition is a draw, and the arrows left are part of a position", () => {
  const s = position([[0, 0], [-5, 0]], [[0, -4], [-5, 5]]);
  // Find a loop of single steps, one piece a side, that brings back both the
  // pieces and all the arrows, and go round it twice.
  const start = s.cells.join("") + s.turn;
  const path = [];
  (function walk(t, depth) {
    if (path.done) return;
    if (depth && t.cells.join("") + t.turn === start && t.taken.length === 0) { path.done = true; return; }
    if (depth === 10) return;
    const mover = t.turn === WHITE ? path.filter((_, i) => i % 2 === 0).at(-1)?.[1] ?? id(s, 0, 0) : path.filter((_, i) => i % 2).at(-1)?.[1] ?? id(s, 0, -4);
    for (const m of game.legalMoves(t)) {
      if (m[0] !== mover || t.cells[m[1]] || !t.board.neighbours[m[0]].includes(m[1])) continue;
      const u = game.clone(t);
      game.applyMove(u, m);
      if (game.outcome(u)) continue;
      path.push(m);
      walk(u, depth + 1);
      if (path.done) return;
      path.pop();
    }
  })(game.clone(s), 0);
  assert.equal(path.length, 10);   // two rounds of the arrows
  for (let round = 0; round < 2; round++) for (const m of path) {
    assert.equal(game.outcome(s), null);
    game.applyMove(s, m);
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repeated");
});

test("the AI plays legal moves and takes a win", () => {
  const s = position([[0, 0], [3, 0]], [[5, -5], [-5, 5]]);
  game.applyMove(s, searchMove(s, { timeMs: 50, rng: seededRng(1) }));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  const t = newGame(game);
  for (let i = 0; i < 12; i++) {
    const move = searchMove(t, { timeMs: Infinity, maxNodes: 1000, rng: seededRng(i) });
    assert.ok(game.legalMoves(t).some((x) => String(x) === String(move)));
    game.applyMove(t, move);
  }
});

test("the AI finds a move that unites, whenever there is one", () => {
  for (const size of [5, 6, 8]) {
    const rng = seededRng(size);
    let wins = 0, checked = 0;
    for (let g = 0; g < 8; g++) {
      const s = newGame(game, { size });
      while (!game.outcome(s)) {
        const moves = game.legalMoves(s), me = s.turn, found = searchBoard(s).winningMove();
        const next = moves[Math.floor(rng() * moves.length)];
        // Trying every move is slow: do so when one is claimed, and now and then.
        if (!found && rng() < 0.9) { game.applyMove(s, next); continue; }
        checked++;
        const uniting = moves.filter((m) => {
          const t = game.clone(s);
          game.applyMove(t, m);
          return t.winner === me && t.reason === "united";
        }).map(String);
        if (uniting.length) wins++;
        assert.equal(found !== 0, uniting.length > 0);
        if (found) assert.ok(uniting.includes(String([found & 255, found >> 8 & 255])));
        game.applyMove(s, next);
      }
    }
    assert.ok(wins > 5 && checked > 2 * wins);
  }
});

test("the AI's score is kept up as moves are played and taken back", () => {
  for (const size of [6, 7]) {
    const s = newGame(game, { size }), rng = seededRng(4);
    for (let i = 0; i < 40 && !game.outcome(s); i++) {
      const search = searchBoard(s), before = search.score(), moves = new Int32Array(768);
      const m = moves[Math.floor(rng() * search.generate(moves, 0))];
      search.play(m);
      const after = search.score();
      search.unplay(m);
      assert.equal(search.score(), before);
      game.applyMove(s, [m & 255, m >> 8 & 255]);
      if (!game.outcome(s)) assert.equal(searchBoard(s).score(), after);
    }
  }
});

test("on every board side the evaluation agrees with the engine that trained it", () => {
  // The side, cells by id, the player to move, the arrows left as bits, and the score in logits.
  for (const [size, cells, turn, left, logits] of [
    [5, "0022110000010000011000000100000000020000002201000200022201010", 2, 43, 1.403],
    [5, "0001000010000010000000000000000000010000002000100200020002000", 2, 46, 2.436],
    [6, "0222201000001010000011000000011000000000000000000002000000002200001002000002102000102210100", 2, 46, -0.866],
    [6, "0000000000000020000000100000201100000002000000000002010001000000000000200020200000000000100", 1, 46, 2.962],
    [7, "0222201000002001020000001000000001100000000011000000000010000000000000200000010002010000000022000000002000200002200001020011110", 2, 43, -0.487],
    [7, "2001000000000000000000002002000000000000001010100000000000000000000000020000000000000000000001002000000000100202002021000000000", 2, 35, -0.347],
    [8, "0222220010000000110000200011000000000100000020000000000001010001000000020000100000000000000020000000001002200100000000220000000000220000000002000000000020000000201111110", 2, 15, -0.347],
    [8, "0020000000002000000000001001000000000000020000000102000000010000001000000000000000000000000100000000000000100000200020000000100000000000000120020000002000000000000000010", 1, 23, -1.351],
  ]) {
    const s = newGame(game, { size });
    s.cells = Uint8Array.from(cells, Number);
    s.turn = turn;
    s.taken = s.board.arrows.filter((_, i) => !(left >> i & 1));
    assert.ok(Math.abs(searchBoard(s).score() / 1000 - logits) < 0.002);
  }
});

test("the frame around each corner tells whether the arrow pointing there is left", () => {
  const s = newGame(game, { size: 6 }), { frame, cells } = s.board;
  const center = cells[id(s, 0, 0)];
  game.boardDecor(s.board).forEach(({ key, polygons: [[, corner]] }, d) => {
    const end = cells[s.board.lines[center.id][d].at(-1)];   // the corner cell that way
    const cross = (corner[0] - center.x) * (end.y - center.y) - (corner[1] - center.y) * (end.x - center.x);
    const dot = (corner[0] - center.x) * (end.x - center.x) + (corner[1] - center.y) * (end.y - center.y);
    assert.ok(Math.abs(cross) < 1e-6 && dot > 0);
    assert.equal(key, arrowOf(s.board, [center.id, end.id]).key);
  });
  assert.equal(frame.length, 6);
  const start = game.decorFills(s);
  assert.equal(new Set(Object.values(start)).size, 1);
  game.applyMove(s, mv(s, [-5, 1], [0, 1]));   // east
  const fills = game.decorFills(s);
  assert.deepEqual(Object.keys(fills).filter((k) => fills[k] !== start[k]), ["E"]);
});

test("the arrows show in the order taken, then those left", () => {
  const s = newGame(game, { size: 6 });
  const panel = () => { const [{ taken, left }] = game.chanceView(s); return [taken, left]; };
  assert.deepEqual(panel(), [[], ["E", "NE", "NW", "W", "SW", "SE"]]);
  game.applyMove(s, mv(s, [-5, 1], [0, 1]));   // east
  const next = game.legalMoves(s).find((m) => arrowOf(s.board, m).key === "NW");
  game.applyMove(s, next);
  assert.deepEqual(panel(), [["E", "NW"], ["NE", "W", "SW", "SE"]]);
});
