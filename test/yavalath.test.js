import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/yavalath/game.js";
import { chooseMove, searchMove, searchBoard, evenOpenings } from "../games/yavalath/ai.js";
import { winningCells, effect, longest, QUIET, LOSE } from "../common/four-not-three.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const at = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;

// A position with the given stones (names), `turn` to move, swap closed.
function position(black, white, turn = 1) {
  const s = newGame(game, {});
  for (const n of black) s.cells[at(s, n)] = 1;
  for (const n of white) s.cells[at(s, n)] = 2;
  s.empty -= black.length + white.length;
  s.turn = turn;
  s.swapClosed = true;
  return s;
}

// Cells along the middle row: a5 .. i5.
test("four in a row wins", () => {
  const s = position(["a5", "b5", "c5"], ["e1"]);
  game.applyMove(s, [at(s, "d5")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.deepEqual(game.legalMoves(s), []);
});

test("exactly three in a row is not allowed, for its own colour only", () => {
  const s = position(["a5", "b5"], []);
  const c5 = at(s, "c5");
  const canPlay = (t) => game.legalMoves(t).some(([id]) => id === c5);
  assert.ok(!canPlay(s));
  s.turn = 2;
  assert.ok(canPlay(s));
});

// All cells but the named ones filled, with no line of three or more
// for either colour (found by a seeded search).
function filled(open) {
  const s = newGame(game, {});
  const { cells, board } = s;
  const order = board.cells.map((c) => c.id).filter((id) => !open.includes(board.cells[id].tags.name));
  const rng = seededRng(1);
  const fill = (i) => {
    if (i === order.length) return true;
    const first = rng() < 0.5 ? 1 : 2;
    for (const p of [first, 3 - first]) {
      if (longest(board, cells, order[i], p) >= 3) continue;
      cells[order[i]] = p;
      if (fill(i + 1)) return true;
      cells[order[i]] = 0;
    }
    return false;
  };
  assert.ok(fill(0));
  s.empty = open.length;
  s.swapClosed = true;
  return s;
}

test("a full board loses for the player to move", () => {
  const s = filled(["a9"]);
  const a9 = at(s, "a9");
  const p = [1, 2].find((q) => effect(s.board, s.cells, a9, q) === QUIET);
  s.turn = p;
  game.applyMove(s, [a9]);
  assert.deepEqual(game.outcome(s), { winner: p });
  assert.deepEqual(game.outcomeLines(s), [`${game.players[3 - p].name} has no legal move.`]);
  assert.deepEqual(game.markers(s).map((m) => m.kind), ["ring"]);
});

test("a player whose every empty cell makes three loses", () => {
  // Two cells left: i1, where White would make three, and Black's move a9.
  const s = filled(["a9", "i1"]);
  const { cells, board } = s;
  const a9 = at(s, "a9"), i1 = at(s, "i1");
  const d = [0, 1, 2, 3, 4, 5].find((k) => board.step(i1, k) >= 0);
  const n1 = board.step(i1, d), n2 = board.step(n1, d), n3 = board.step(n2, d);
  cells[n1] = cells[n2] = 2;
  cells[n3] = 1;
  for (let k = 0; k < 6; k++) {   // no four for White on the other axes
    const n = board.step(i1, k);
    if (k !== d && n >= 0) cells[n] = 1;
  }
  for (let k = 0; k < 6; k++) {   // and only a quiet move for Black at a9
    const n = board.step(a9, k);
    if (n >= 0) cells[n] = 2;
  }
  assert.equal(effect(board, cells, i1, 2), LOSE);
  s.turn = 1;
  game.applyMove(s, [a9]);
  assert.equal(s.empty, 1);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.deepEqual(game.legalMoves(s), []);
});

test("random games and playouts never draw or make a losing three", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const rng = seededRng(seed);
    const s = newGame(game, {});
    while (!game.outcome(s)) {
      const moves = game.legalMoves(s);
      assert.notEqual(game.applyMove(s, moves[Math.floor(rng() * moves.length)])?.result, LOSE);
    }
    assert.equal(game.outcome(s).winner, s.cells[s.last]);
    const t = newGame(game, {});
    assert.ok(game.playout(t, rng));
    assert.equal(game.outcome(t).winner, t.cells[t.last]);
  }
});

test("three and four made by the same stone wins", () => {
  // d5 completes a5-d5 along the row and a three along another axis.
  const s = position(["a5", "b5", "c5"], []);
  const d5 = at(s, "d5");
  const { nbr } = s.board;
  s.cells[nbr[6 * d5 + 1]] = 1;
  s.cells[nbr[6 * nbr[6 * d5 + 1] + 1]] = 1;
  game.applyMove(s, [d5]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("a gap keeps lines apart: two and one make no three", () => {
  const s = position(["a5", "b5", "d5"], []);
  game.applyMove(s, [at(s, "f5")]);
  assert.equal(game.outcome(s), null);
  // Filling the gap makes five: a win.
  game.applyMove(s, [at(s, "e5")]);
  game.applyMove(s, [at(s, "c5")]);
  assert.deepEqual(game.outcome(s), { winner: 1 });
});

test("the opponent's stones break a line", () => {
  const s = position(["a5", "b5"], ["c5"]);
  game.applyMove(s, [at(s, "d5")]);
  assert.equal(game.outcome(s), null);
});

test("swap recolours Black's opening stone and Black moves next", () => {
  const s = newGame(game, {});
  const e5 = at(s, "e5");
  game.applyMove(s, [e5]);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[e5], 2);
  assert.equal(game.toMove(s), 1);
});

test("the AI wins at once, and blocks a single threat safely", () => {
  const win = position(["a5", "b5", "c5"], ["e1"]);
  assert.deepEqual(game.aiMove(win, {}), [at(win, "d5")]);
  const block = position(["g1"], ["a5", "b5", "c5"]);
  assert.deepEqual(winningCells(block, 2), [at(block, "d5")]);
  assert.deepEqual(game.aiMove(block, {}), [at(block, "d5")]);
});

test("the AI does not make three", () => {
  const s = position(["e5", "f5", "e1", "e2"], ["a5", "a9", "i1", "h2"]);
  const rng = seededRng(3);
  const move = mcts(game, s, { iterations: 2000, rng });
  assert.notEqual(effect(s.board, s.cells, move[0], 1), LOSE);
});

// Calls check(state, board) before every move of random games, with the board
// of the search played along. With passWins no one takes a win while there is
// another move, so that games last.
function alongside(games, check, passWins = false) {
  for (let seed = 1; seed <= games; seed++) {
    const rng = seededRng(seed), s = newGame(game, {}), b = searchBoard(s), line = [];
    s.swapClosed = true;
    while (!game.outcome(s)) {
      check(s, b);
      const all = game.legalMoves(s), quiet = passWins ? all.filter(([c]) => effect(s.board, s.cells, c, s.turn) === QUIET) : [];
      const moves = quiet.length ? quiet : all, [id] = moves[Math.floor(rng() * moves.length)];
      game.applyMove(s, [id]);
      line.push(id << 8);
      b.play(id << 8);
    }
    if (s.winner === s.cells[s.last] && longest(s.board, s.cells, s.last, s.winner) < 4) assert.ok(b.verdict(0) < 0);
    while (line.length) b.unplay(line.pop());
    assert.deepEqual([b.key1(), b.key2(), b.left(), ...b.wins, ...b.barred], [0, 0, 61, 0, 0, 0, 0]);
  }
}

test("the search's board knows the moves, wins and barred cells of the rules", () => {
  const out = new Int32Array(100);
  alongside(60, (s, b) => {
    const wins = [1, 2].map((p) => winningCells(s, p)), me = s.turn - 1;
    const barred = [1, 2].map((p) => s.board.cells.filter(({ id }) => !s.cells[id] && effect(s.board, s.cells, id, p) === LOSE).length);
    assert.deepEqual([b.wins, b.barred], [wins.map((w) => w.length), barred]);
    const win = b.winningMove();
    assert.ok(win ? wins[me].includes(win >> 8 & 255) : !wins[me].length);
    const legal = game.legalMoves(s).map(([id]) => id), blocks = legal.filter((id) => wins[1 - me].includes(id));
    const made = [...out.subarray(0, b.generate(out, 0))].map((m) => m >> 8 & 255).sort((x, y) => x - y);
    assert.deepEqual(made, blocks.length ? blocks : legal);
  });
});

test("the sums kept up move by move are those of a fresh board", () => {
  alongside(20, (s, b) => {
    const fresh = searchBoard(s);
    assert.deepEqual([b.score(), b.key1(), b.key2(), [...b.lines]], [fresh.score(), fresh.key1(), fresh.key2(), [...fresh.lines]]);
  });
});

test("the evaluation is the same for the colors exchanged and the board turned or reflected", () => {
  const ids = new Map(newGame(game, {}).board.cells.map(({ id, coord: { q, r } }) => [`${q},${r}`, id]));
  const views = [(q, r) => [-r, q + r], (q, r) => [r, q]];
  alongside(10, (s, b) => {
    const other = { ...s, cells: s.cells.map((v) => v && 3 - v), turn: 3 - s.turn };
    assert.equal(searchBoard(other).score(), b.score());
    for (const view of views) {
      const cells = new Uint8Array(61);
      for (const { id, coord: { q, r } } of s.board.cells) cells[ids.get(view(q, r).join())] = s.cells[id];
      assert.equal(searchBoard({ ...s, cells }).score(), b.score());
    }
  });
});

test("the search's wins and losses near the end are those of a full search", () => {
  const wins = (s) => {   // whether the player to move wins
    if (game.outcome(s)) return game.outcome(s).winner === s.turn;
    return game.legalMoves(s).some((m) => { const t = game.clone(s); game.applyMove(t, m); return !wins(t); });
  };
  const results = new Set();
  alongside(150, (s) => {
    if (s.empty > 12) return;
    const stats = {};
    searchMove(s, { timeMs: Infinity, rng: seededRng(1), stats });
    assert.ok(Math.abs(stats.score) > 900000);
    assert.equal(stats.score > 0, wins(s));
    results.add(stats.score > 0);
  }, true);
  assert.equal(results.size, 2);
});

test("the AI opens evenly, and swaps when the opening favors Black", () => {
  const rng = seededRng(2), limits = { timeMs: Infinity, iterations: 300 }, s = newGame(game, {});
  const even = evenOpenings(s.board), names = new Set();
  assert.equal(even.length, 30);
  for (let i = 0; i < 40; i++) names.add(game.aiMove(s, { ...limits, rng })[0]);
  assert.ok(names.size > 10 && [...names].every((id) => even.includes(id)));
  const reply = (name) => {
    const t = newGame(game, {});
    game.applyMove(t, [at(t, name)]);
    assert.equal(typeof chooseMove(t, { timeMs: Infinity, maxNodes: 30000, rng: seededRng(1) }), "number");   // no swap on offer
    return game.aiMove(t, { ...limits, rng: seededRng(1) });
  };
  assert.equal(reply("e5"), SWAP);
  assert.notEqual(reply("e2"), SWAP);
});
