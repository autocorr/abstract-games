import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/palago/game.js";
import { WHITE, BLUE, TILES, TURNS, geometry, Position } from "../games/palago/rules.js";
import { winningTurns, bestTurn, opening } from "../games/palago/ai.js";
import { mcts } from "../common/ai/mcts.js";
import { newGame, moveKey } from "../common/engine.js";
import { pointKey } from "../common/board/graph.js";
import { seededRng, randInt } from "../common/rng.js";

const board = game.createBoard({}), at = (q, r) => board.at(q, r);

// Tiles by the line between their straights, as the log draws them.
const TURN = { "\\": 0, "/": 1, "-": 2 };
// A position from tiles [q, r, line], with `turn` to play.
function position(tiles, turn, rule = "draw") {
  const s = newGame(game, { runOut: rule });
  for (const [q, r, line] of tiles) { s.order.push(at(q, r)); s.tiles[at(q, r)] = TURN[line] + 1; }
  s.turn = turn;
  return s;
}
const tile = (q, r, line) => Array(TURN[line] + 1).fill(at(q, r));
const isLegal = (s, move) => game.legalMoves(s).some((m) => moveKey(m) === moveKey(move));
function play(s, move) {
  assert.ok(isLegal(s, move), "the move is legal");
  return game.applyMove(s, move);
}

// The groups again, written out plainly from the drawn corners: colors with a
// creature, as bits.
function plainCreatures(tiles, order) {
  const parent = new Map(), count = new Map(), links = [];
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const key = (c, k) => `${k % 2}|${pointKey(board.cells[c].poly[k % 6])}`;
  for (const c of order) {
    const o = tiles[c] - 1;
    for (let k = 0; k < 6; k++) { const p = key(c, k); if (!parent.has(p)) parent.set(p, p); count.set(p, (count.get(p) || 0) + 1); }
    // The corners beside each tip are the two ends of the other color's straight.
    for (const tip of [o, o + 3]) links.push([key(c, tip + 1), key(c, tip + 5)]);
  }
  for (const [a, b] of links) parent.set(find(a), find(b));
  const open = new Set(), straight = new Set(links.map(([a]) => find(a)));
  for (const [p, n] of count) if (n < 3) open.add(find(p));
  let done = 0;
  for (const p of straight) if (!open.has(p)) done |= p[0] === "1" ? BLUE : WHITE;
  return done;
}

// Plays random turns; before each, calls visit(position, player to move).
function randomTurns(seed, visit, games) {
  const rng = seededRng(seed), pos = new Position(geometry(board));
  for (let i = 0; i < games; i++) {
    pos.clear();
    let me = WHITE, done = 0;
    while (!done && pos.count < TILES) {
      const hexes = pos.frontier(board.start), a = hexes[randInt(rng, hexes.length)];
      const others = board.neighbours[a].filter((c) => !pos.tile[c]);
      if (!others.length) continue;
      if (pos.count) visit(pos, me);
      for (const c of [a, others[randInt(rng, others.length)]]) {
        if (done) break;
        done = pos.place(c, randInt(rng, TURNS));
        assert.equal(done, plainCreatures(pos.tile, pos.placed.slice(0, pos.count)));
      }
      me = 3 - me;
    }
  }
}

test("Palago: groups match the plain rules, and taking back restores them", () => {
  const groups = (pos) => {
    const out = [];
    for (let n = 1; n < pos.groups; n++) if (pos.alive[n]) out.push(`${pos.blue[n]} ${pos.links[n]} ${pos.freedoms[n]}`);
    return out.sort();
  };
  randomTurns(1, (pos) => {
    const before = groups(pos), fresh = new Position(pos.g);
    for (let i = 0; i < pos.count; i++) fresh.place(pos.placed[i], pos.tile[pos.placed[i]] - 1);
    assert.deepEqual(before, groups(fresh));
    for (const c of pos.frontier(0)) { pos.place(c, c % TURNS); pos.takeBack(); }
    assert.deepEqual(groups(pos), before);
  }, 12);
});

test("Palago: the AI's winning turns are there exactly when some turn wins", () => {
  const wins = (pos, player) => {
    for (const a of pos.frontier(0)) {
      for (let o = 0; o < TURNS; o++) {
        const done = pos.place(a, o);
        let won = done === player;
        if (!done) for (const b of board.neighbours[a]) for (let q = 0; q < TURNS && !won && !pos.tile[b]; q++) { won = pos.place(b, q) === player; pos.takeBack(); }
        pos.takeBack();
        if (won) return true;
      }
    }
    return false;
  };
  let found = 0;
  randomTurns(2, (pos) => {
    for (const player of [WHITE, BLUE]) {
      const some = winningTurns(pos, player).length > 0;
      assert.equal(some, wins(pos, player));
      if (some) found++;
    }
  }, 12);
  assert.ok(found > 20);
});

test("Palago: White starts in the middle with two adjacent tiles, turned any way", () => {
  const s = newGame(game, {});
  assert.equal(game.legalMoves(s).length, 3 * 6 * 3);
  play(s, [...tile(0, 0, "/"), ...tile(1, 0, "-")]);
  assert.equal(s.order.length, 2);
  assert.equal(game.toMove(s), BLUE);
  assert.ok(!isLegal(s, tile(0, 1, "-")), "one tile is not a turn");
  assert.ok(isLegal(s, [...tile(2, 0, "-"), ...tile(3, 0, "-")]), "the second tile need only touch the first");
  assert.ok(!isLegal(s, [...tile(3, 0, "-"), ...tile(4, 0, "-")]));
  assert.ok(!isLegal(s, [...tile(2, 0, "-"), ...tile(-1, 0, "-")]), "the tiles touch each other");
});

// The designer's Figure 5: a hole that closes a creature of each color.
const SEKI = [
  [0, -1, "/"], [1, -1, "-"], [2, -1, "\\"],
  [-1, 0, "\\"], [0, 0, "-"], [2, 0, "/"],
  [-1, 1, "\\"], [0, 1, "-"], [1, 1, "/"],
];
test("Palago: a turn that completes creatures of both colors loses", () => {
  for (const mover of [WHITE, BLUE]) {
    const s = position(SEKI, mover);
    play(s, tile(1, 0, "-"));
    assert.equal(s.done, WHITE | BLUE);
    assert.deepEqual(game.outcome(s), { winner: 3 - mover });
    assert.deepEqual(game.legalMoves(s), []);
  }
});

test("Palago: a hole takes a first tile only if it completes a creature", () => {
  const s = position(SEKI, WHITE), hole = at(1, 0);
  const into = game.legalMoves(s).filter((m) => m[0] === hole);
  assert.ok(into.length && into.every((m) => m.every((c) => c === hole)));
  for (const line of ["\\", "/", "-"]) {
    const t = position([...SEKI, [1, 0, line]], WHITE);
    assert.equal(isLegal(s, tile(1, 0, line)), plainCreatures(t.tiles, t.order) !== 0);
  }
});

test("Palago: a circle of tips is no creature; the tiles running out draws or counts straights", () => {
  // Three tiles with a tip each at the corner they share.
  const s = position([[0, 0, "\\"], [1, -1, "-"]], BLUE);
  play(s, [...tile(1, 0, "/"), ...tile(2, 0, "-")]);
  assert.equal(game.outcome(s), null);
  const pos = board.position;
  let circle = false;
  for (let n = 1; n < pos.groups; n++) if (pos.alive[n] && !pos.freedoms[n] && !pos.links[n]) circle = true;
  assert.ok(circle, "a closed circle of tips");

  // A long row of level tiles: both colors run its length, then one tile turned.
  for (const rule of ["draw", "largest"]) {
    const row = Array.from({ length: TILES - 2 }, (_, q) => [q, 0, "-"]);
    const t = position(row, WHITE, rule);
    play(t, [...tile(-1, 0, "-"), ...tile(-2, 0, "-")]);
    assert.deepEqual(game.outcome(t), { winner: 0 });
    const u = position(row, WHITE, rule);
    play(u, [...tile(0, 1, "/"), ...tile(1, 1, "/")]);
    const w = board.position.largest(WHITE), b = board.position.largest(BLUE);
    assert.notEqual(w, b);
    assert.deepEqual(game.outcome(u), { winner: rule === "draw" ? 0 : w > b ? WHITE : BLUE });
  }
});

test("Palago: taps place a turn's tiles and turn them", () => {
  const s = position([[0, 0, "-"], [1, 0, "-"]], WHITE);
  const tap = (sel, ...hexes) => hexes.reduce((was, [q, r]) => game.tapSelection(s, at(q, r), was), sel);
  const A = [2, 0], B = [3, 0];
  assert.deepEqual(tap([], [0, 0]), [], "a tile in play");
  assert.deepEqual(tap([], B), [], "touches no tile");
  assert.deepEqual(tap([], A, A), tile(2, 0, "/"));
  assert.deepEqual(tap([], A, A, A, A), tile(2, 0, "\\"));
  const both = tap([], A, B, B, A, A);
  assert.deepEqual(both, [...tile(2, 0, "-"), ...tile(3, 0, "/")]);
  assert.ok(isLegal(s, both));
  assert.deepEqual(tap(both, [3, -1]), [...tile(2, 0, "-"), ...tile(3, -1, "\\")], "the second tile moves");
  assert.deepEqual(tap(both, [-1, 0]), tile(-1, 0, "\\"), "a new start");
  assert.equal(game.selectionPieces(s, both).length, 4);
});

test("Palago: the view takes in the tiles and every hex a turn can reach", () => {
  const s = newGame(game, {}), rng = seededRng(4);
  while (!game.outcome(s)) {
    const moves = game.legalMoves(s), { shown, viewBox } = game.view(s), [x, y, w, h] = viewBox.split(" ").map(Number);
    assert.equal(game.view(s), game.view(s));
    const set = new Set(shown);
    for (const m of moves) for (const c of m) assert.ok(set.has(c));
    for (const c of shown) for (const [px, py] of board.cells[c].poly) assert.ok(px >= x && px <= x + w && py >= y && py <= y + h);
    game.applyMove(s, moves[randInt(rng, moves.length)]);
  }
});

test("Palago: the AI opens as the designer advises, wins when it can and holds off threats", () => {
  const rng = seededRng(3), pos = new Position(geometry(board));
  for (let i = 0; i < 20; i++) assert.equal(opening(pos, board.start, rng).length, 4);
  let won = 0, held = 0;
  randomTurns(6, (p, me) => {
    const before = p.count, turn = bestTurn(p, me, { stop: (n) => n > 20, maxDepth: 1 });
    assert.equal(p.count, before, "the search takes its tiles back");
    if (!turn) return;
    const [a, o, b, q] = turn, wins = winningTurns(p, me).length, threats = winningTurns(p, 3 - me).length;
    let done = p.place(a, o);
    if (!done && turn.length > 2) done = p.place(b, q);
    if (wins) { assert.equal(done, me); won++; }
    else {
      assert.equal(done, 0);
      assert.equal(winningTurns(p, 3 - me).length, 0);
      if (threats) held++;
    }
    while (p.count > before) p.takeBack();
  }, 6);
  assert.ok(won > 5 && held > 0, `${won} won, ${held} held`);
});

test("Palago: the AI keeps to its time", () => {
  const s = position([[0, 0, "-"], [1, 0, "/"]], BLUE), t0 = performance.now();
  assert.ok(isLegal(s, mcts(game, s, { timeMs: 100 })));
  assert.ok(performance.now() - t0 < 1000);
});
