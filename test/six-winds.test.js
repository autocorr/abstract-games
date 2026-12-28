import { test } from "node:test";
import assert from "node:assert/strict";
import game, { arrowOf, groupCount } from "../games/six-winds/game.js";
import { searchMove, searchBoard } from "../games/six-winds/ai.js";
import { newGame } from "../common/engine.js";
import { seededRng, shuffle } from "../common/rng.js";

const WHITE = 1, BLACK = 2;
const id = (s, q, r) => s.board.at(q, r);
const mv = (s, a, b) => [id(s, ...a), id(s, ...b)];
const arrows = (s) => new Set(game.legalMoves(s).map((m) => arrowOf(s.board, m).key));

// A custom position: axial coordinates by player.
function position(white, black, { turn = WHITE, taken = [], size = 6 } = {}) {
  const s = newGame(game, { size });
  s.cells.fill(0);
  for (const c of white) s.cells[id(s, ...c)] = WHITE;
  for (const c of black) s.cells[id(s, ...c)] = BLACK;
  s.taken = taken;
  s.turn = turn;
  return game.refresh(s);
}

// So many pieces a side on a board of side 5, anywhere.
function scattered(rng, pieces, { turn = WHITE, taken = [] } = {}) {
  const s = newGame(game, { size: 5 }), free = shuffle(s.board.cells.map((c) => c.id), rng);
  s.cells.fill(0);
  for (const p of [WHITE, BLACK]) for (let k = pieces; k > 0; k--) s.cells[free.pop()] = p;
  return game.refresh(Object.assign(s, { turn, taken }));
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

test("a player with no move loses", () => {
  const s = position([[4, 0], [4, -2]], [[-4, 0], [0, 0], [0, 4]], { size: 5, taken: ["W", "NW", "SW", "SE"] });
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "stuck");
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

test("the AI unites four groups with one move", () => {
  const s = position([[1, 0], [-1, 1], [0, -1], [3, -3]], [[5, -5], [-5, 5]]);
  assert.equal(groupCount(s, WHITE), 4);
  const found = searchBoard(s).winningMove();
  assert.deepEqual([found & 255, found >> 8 & 255], mv(s, [3, -3], [0, 0]));
});

const MATE = 1000000;
const played = (s, m) => { const t = game.clone(s); game.applyMove(t, m); return t; };
const fixedDepth = (s, maxDepth, seed = 1) => {
  const stats = {}, move = searchMove(s, { timeMs: Infinity, maxDepth, reduce: false, rng: seededRng(seed), stats });
  return { move, score: stats.score + 0 };   // no -0
};

// The worth of a position to the side to move by the plainest alpha-beta, with
// no table or order of moves. Too shallow for a position to come back.
function plainScore(b, depth, alpha = -Infinity, beta = Infinity, ply = 0) {
  if (b.winningMove()) return MATE - ply - 1;
  if (!depth) return b.score();
  const moves = new Int32Array(768), end = b.generate(moves, 0);
  let best = -(MATE - ply);
  for (let i = 0; i < end && best < beta; i++) {
    const captured = b.cells[moves[i] >> 8 & 255];
    b.play(moves[i]);
    best = Math.max(best, captured && b.united(b.side()) ? -(MATE - ply - 1) : -plainScore(b, depth - 1, -beta, -Math.max(alpha, best), ply + 1));
    b.unplay(moves[i]);
  }
  return best;
}

test("the AI's search finds what trying every move does", () => {
  const rng = seededRng(3);
  let decided = 0;
  for (let g = 0; g < 40; g++) {
    const deep = g % 4 === 0, taken = shuffle(["E", "NE", "NW", "W", "SW", "SE"], rng).slice(0, g % 5);
    const s = scattered(rng, deep ? 4 : 2 + g % 3, { turn: g % 2 ? WHITE : BLACK, taken });
    if (game.outcome(s)) continue;
    // From depth 4 on, moves in another order lead to the same positions.
    for (const depth of deep ? [4] : [1, 2, 3]) {
      const { move, score } = fixedDepth(s, depth), t = played(s, move);
      assert.equal(score, plainScore(searchBoard(s), depth));
      if (Math.abs(score) > MATE - 100) decided++;
      else assert.equal(-plainScore(searchBoard(t), depth - 1), score);
    }
  }
  assert.ok(decided > 10);
});

test("the AI's score does not depend on the order it tries the moves in", () => {
  // Two positions where a wrong use of the table shows: entries of other
  // positions in the first, lower and upper bounds confused in the second.
  const s = newGame(game, { size: 5 }), rng = seededRng(2);
  for (let i = 0; i < 14; i++) {
    const moves = game.legalMoves(s);
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  for (const t of [s, scattered(seededRng(9), 5)]) {
    assert.equal(game.outcome(t), null);
    assert.equal(new Set([1, 2, 3].map((seed) => fixedDepth(t, 5, seed).score)).size, 1);
  }
});

test("the AI leaves the enemy without a move", () => {
  const s = position([[4, 0], [4, -2], [4, -4]], [[-4, 0], [0, 0], [0, 4], [-4, 4]], { size: 5, turn: BLACK, taken: ["NW", "SW", "SE"] });
  const { move, score } = fixedDepth(s, 3), t = played(s, move);
  assert.equal(score, MATE - 1);
  assert.deepEqual([game.outcome(t), t.reason], [{ winner: BLACK }, "stuck"]);
});

test("the AI knows which positions have come up before", () => {
  const rng = seededRng(6);
  let draws = 0, losses = 0;
  for (let g = 0; g < 10; g++) {
    const s = newGame(game, { size: 5 });
    while (!game.outcome(s)) {
      // Take a quiet move whose position the game has seen once, then twice.
      const m = game.legalMoves(s).find(([, to]) => !s.cells[to]), key = m && played(s, m).seen.at(-1);
      const { score } = fixedDepth(s, 1), seen = (n) => fixedDepth({ ...s, seen: [...Array(n).fill(key), ...s.seen] }, 1);
      if (m && score < 0 && !game.outcome(played(s, m))) {
        if (!searchBoard(played(s, m)).winningMove()) {
          draws++;
          assert.deepEqual(seen(1), { move: m, score: 0 });
        } else {
          // Coming back once more would still let the enemy unite.
          losses++;
          assert.equal(seen(1).score, score);
        }
        assert.deepEqual(seen(2), { move: m, score: 0 });
        assert.deepEqual(game.outcome(played({ ...s, seen: [key, key, ...s.seen] }, m)), { winner: 0 });
      }
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
  }
  assert.ok(draws > 5 && losses > 5);
});

test("each position has a key of its own, in both halves", () => {
  const texts = new Map(), halves = [new Map(), new Map()], rng = seededRng(8);
  for (let g = 0; g < 10; g++) {
    const s = newGame(game, { size: 5 });
    while (!game.outcome(s)) {
      const b = searchBoard(s), text = s.seen.at(-1);
      // The same pieces with the other player to move, or another arrow left, are another position.
      const turned = searchBoard({ ...s, turn: 3 - s.turn }), fewer = searchBoard({ ...s, taken: [...s.taken, s.board.arrows.find((a) => !s.taken.includes(a))] });
      [b.key1(), b.key2()].forEach((key, i) => {
        assert.equal(halves[i].get(key) ?? text, text);
        halves[i].set(key, text);
        assert.equal(texts.get(text + i) ?? key, key);
        texts.set(text + i, key);
        assert.notEqual(key, [turned.key1(), turned.key2()][i]);
        assert.notEqual(key, [fewer.key1(), fewer.key2()][i]);
      });
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
  }
});

test("the AI keeps to its time and its number of positions", (t) => {
  let clock = 0;
  const { mock } = t.mock.method(performance, "now", () => clock++);
  const timed = {};
  searchMove(newGame(game, { size: 8 }), { timeMs: 20, maxDepth: 4, rng: seededRng(1), stats: timed });
  mock.restore();
  assert.ok(timed.nodes < 10000);   // of some 240,000 to that depth
  const s = newGame(game);
  let changed = 0;
  for (let i = 0; i < 10; i++) {
    const stats = {}, rng = () => seededRng(i);
    const move = searchMove(s, { timeMs: Infinity, maxNodes: 3000, maxDepth: 4, rng: rng(), stats });
    assert.ok(stats.depth > 1 && stats.nodes <= 3001);
    assert.deepEqual(game.aiMove(s, { timeMs: Infinity, iterations: 30, rng: rng() }), move);
    if (String(searchMove(s, { timeMs: Infinity, maxNodes: 0, rng: rng() })) !== String(move)) changed++;
    game.applyMove(s, move);
  }
  assert.ok(changed > 0);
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
