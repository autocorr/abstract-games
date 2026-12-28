import { test } from "node:test";
import assert from "node:assert/strict";
import game, { arrowOf, groupCount } from "../games/six-winds/game.js";
import { chooseMove, searchMove, searchBoard } from "../games/six-winds/ai.js";
import { newGame } from "../common/engine.js";
import { SWAP } from "../common/swap.js";
import { OPENINGS } from "../games/six-winds/openings.js";
import { seededRng, shuffle } from "../common/rng.js";

const WHITE = 1, BLACK = 2;
const id = (s, q, r) => s.board.at(q, r);
const mv = (s, a, b) => [id(s, ...a), id(s, ...b)];
const arrows = (s) => new Set(game.legalMoves(s).map((m) => arrowOf(s.board, m).key));

// A custom position: axial coordinates by player.
function position(white, black, { turn = WHITE, taken = [], quiet = 0, size = 6 } = {}) {
  const s = newGame(game, { size });
  s.cells.fill(0);
  for (const c of white) s.cells[id(s, ...c)] = WHITE;
  for (const c of black) s.cells[id(s, ...c)] = BLACK;
  Object.assign(s, { turn, taken, quiet, swapClosed: true });
  return game.refresh(s);
}

const played = (s, m) => { const t = game.clone(s); game.applyMove(t, m); return t; };

// So many pieces a side on a board of side 5, anywhere.
function scattered(rng, pieces, { turn = WHITE, taken = [], quiet = 0 } = {}) {
  const s = newGame(game, { size: 5 }), free = shuffle(s.board.cells.map((c) => c.id), rng);
  s.cells.fill(0);
  for (const p of [WHITE, BLACK]) for (let k = pieces; k > 0; k--) s.cells[free.pop()] = p;
  return game.refresh(Object.assign(s, { turn, taken, quiet, swapClosed: true }));
}

test("no start allows a capture, for either player, and the sides mirror each other", () => {
  for (const size of [5, 6, 7, 8]) {
    const s = Object.assign(newGame(game, { size }), { swapClosed: true });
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

test("50 turns in a row without a capture are a draw", () => {
  // White's piece at the center can capture to the east, or go beside its other one.
  const at = (quiet) => {
    const s = position([[0, 0], [-5, 0]], [[3, 0], [-5, 5], [5, -5]]);
    s.quiet = quiet;
    return s;
  };
  const quietMove = [[0, 0], [2, 0]], capture = [[0, 0], [3, 0]], uniting = [[0, 0], [-4, 0]];
  const after = (quiet, m) => played(at(quiet), mv(at(quiet), ...m));
  assert.equal(game.outcome(after(48, quietMove)), null);
  assert.deepEqual([game.outcome(after(49, quietMove)), after(49, quietMove).reason], [{ winner: 0 }, "quiet"]);
  assert.deepEqual([game.outcome(after(49, capture)), after(49, capture).quiet], [null, 0]);
  assert.deepEqual(game.outcome(after(49, uniting)), { winner: WHITE });
  // Every turn without a capture counts, whoever's it is.
  const s = newGame(game), rng = seededRng(1);
  for (let i = 1; i <= 50; i++) {
    assert.equal(game.outcome(s), null);
    const quiet = game.legalMoves(s).filter((m) => m !== SWAP && !s.cells[m[1]] && played(s, m).reason !== "united");
    game.applyMove(s, quiet[Math.floor(rng() * quiet.length)]);
    assert.equal(s.quiet, i);
  }
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

test("Black may swap after White's first move, which changes the color of every piece", () => {
  const s = newGame(game);
  assert.ok(!game.legalMoves(s).includes(SWAP));
  game.applyMove(s, mv(s, [-5, 1], [0, 1]));   // east
  assert.ok(game.legalMoves(s).includes(SWAP));
  const before = [...s.cells];
  assert.equal(game.moveText(s, SWAP), "swapped");
  game.applyMove(s, SWAP);
  assert.deepEqual([...s.cells], before.map((v) => (v ? 3 - v : 0)));
  assert.equal(s.turn, WHITE);
  assert.deepEqual(s.taken, ["E"]);
  assert.equal(s.quiet, 1);
  // White moves the pieces that were Black's, and there is no swapping back.
  assert.ok(game.legalMoves(s).every((m) => m !== SWAP && s.cells[m[0]] === WHITE && arrowOf(s.board, m).key !== "E"));
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.ok(!game.legalMoves(s).includes(SWAP));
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
const fixedDepth = (s, maxDepth, seed = 1) => {
  const stats = {}, move = searchMove(s, { timeMs: Infinity, maxDepth, reduce: false, rng: seededRng(seed), stats });
  return { move, score: stats.score + 0 };   // no -0
};

// The worth of a position to the side to move by the plainest alpha-beta, with
// no table or order of moves.
function plainScore(b, depth, alpha = -Infinity, beta = Infinity, ply = 0) {
  if (b.drawn()) return 0;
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
    const s = scattered(rng, deep ? 4 : 2 + g % 3, { turn: g % 2 ? WHITE : BLACK, taken, quiet: g % 3 ? 0 : 47 });
    if (game.outcome(s)) continue;
    // From depth 4 on, moves in another order lead to the same positions.
    for (const depth of deep ? [4] : [1, 2, 3]) {
      const { move, score } = fixedDepth(s, depth), t = played(s, move);
      assert.equal(score, plainScore(searchBoard(s), depth) + 0);
      if (Math.abs(score) > MATE - 100) decided++;
      else if (!game.outcome(t)) assert.equal(0 - plainScore(searchBoard(t), depth - 1), score);
    }
  }
  assert.ok(decided > 10);
});

test("the AI's score does not depend on the order it tries the moves in", () => {
  // Positions where a wrong use of the table shows: entries of other positions
  // in the first, lower and upper bounds confused in the others.
  const s = newGame(game, { size: 5 }), rng = seededRng(2);
  for (let i = 0; i < 14; i++) {
    const moves = game.legalMoves(s);
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  for (const t of [s, ...[21, 24, 36].map((seed) => scattered(seededRng(seed), 5))]) {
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

test("the AI counts the turns without a capture", () => {
  const b = searchBoard(position([[0, 0], [-5, 0]], [[3, 0], [-5, 5], [5, -5]], { quiet: 48 }));
  const find = (captures) => {
    const moves = new Int32Array(768);
    return moves.subarray(0, b.generate(moves, 0)).find((m) => (b.cells[m >> 8 & 255] !== 0) === captures);
  };
  for (const captures of [true, false, true]) {
    const first = find(captures);
    b.play(first);
    const second = find(false);
    b.play(second);
    assert.equal(b.drawn(), !captures);   // the 50th turn, unless the first captured
    b.unplay(second);
    assert.ok(!b.drawn());
    b.unplay(first);
  }
  // A lost position, unless the count runs out first.
  const rng = seededRng(6);
  let lost = 0;
  for (let g = 0; g < 60; g++) {
    const s = scattered(rng, 3);
    if (game.outcome(s) || fixedDepth(s, 2).score > -MATE + 100) continue;
    lost++;
    for (const quiet of [48, 49]) {
      const t = { ...s, quiet }, { move, score } = fixedDepth(t, 2), u = played(t, move);
      if (quiet === 49) assert.deepEqual([score, game.outcome(u)], [0, { winner: 0 }]);
      else assert.ok(score < -MATE + 100 && !game.outcome(u));   // one turn too many
    }
  }
  assert.ok(lost > 3);
});

test("the AI swaps when the opening favors White, and opens evenly itself", () => {
  const rng = seededRng(2), limits = { timeMs: Infinity, maxNodes: 3000 };
  for (const size of [5, 6, 7, 8]) {
    const s = newGame(game, { size }), names = new Set();
    for (let i = 0; i < 20; i++) names.add(game.aiMove(s, { timeMs: Infinity, iterations: 30, rng }).map((id) => s.board.cells[id].tags.name).join("-"));
    const even = OPENINGS[size].trim().split(/\s+/), legal = new Set(game.legalMoves(s).map((m) => m.map((id) => s.board.cells[id].tags.name).join("-")));
    assert.ok(names.size > 5 && [...names].every((n) => even.includes(n)) && even.every((n) => legal.has(n)));
  }
  const start = newGame(game);
  const choices = game.legalMoves(start).slice(0, 40).map((m) => {
    const s = played(start, m), stats = {}, move = searchMove(s, { ...limits, rng: seededRng(1), stats });
    const chosen = game.aiMove(s, { timeMs: Infinity, iterations: 30, rng: seededRng(1) });
    assert.deepEqual(chosen, stats.score < 0 ? SWAP : move);
    assert.deepEqual(chooseMove(s, { ...limits, rng: seededRng(1) }), move);   // no swap on offer
    return chosen === SWAP;
  });
  assert.equal(new Set(choices).size, 2);
});

test("each position has a key of its own, in both halves", () => {
  const texts = new Map(), halves = [new Map(), new Map()], rng = seededRng(8);
  for (let g = 0; g < 10; g++) {
    const s = newGame(game, { size: 5 });
    while (!game.outcome(s)) {
      const b = searchBoard(s), text = [...s.cells, s.turn, ...s.taken.toSorted()].join();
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
  const s = Object.assign(newGame(game), { swapClosed: true });
  game.applyMove(s, mv(s, [-5, 1], [0, 1]));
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
    [5, "0021010000200000001100001100000000001000002000022020000200012", 1, 62, -0.686],
    [5, "0201000000010000000020000100000000000000002100022101002020100", 2, 54, 2.787],
    [6, "0022201000201010000200000000001000000210000000000002100000000000010000001002102000002210100", 1, 59, 1.343],
    [6, "0002201012000010000000000000001101000001000000020000000000000000000001200002000200200210100", 2, 51, 1.636],
    [7, "0222000002000000000011000002200002001000000011100002000000000000000000200000010002010000001022001100000020000002000000010011000", 1, 61, 1.275],
    [7, "2022000000200000000000000000200002002000000111100000000000200001000220000000010000010001000002010000000000020102000010010010200", 2, 30, -1.882],
    [8, "0220020010002000010000101001000010000200000220000000000002110000001000000000100000000000000020000000210002000000000000200000200000220002000000000000000020000000001101110", 1, 62, 0.373],
    [8, "0200000000201001000001000001000020000000010200020000000002100100001000000002101000020000000020000000210000002000000000000001000001000002000000000000000202000000000100100", 2, 58, 1.717],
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
