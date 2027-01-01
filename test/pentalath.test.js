import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/pentalath/game.js";
import { playout, candidates } from "../games/pentalath/ai.js";
import { positionKey } from "../games/pentalath/rules.js";
import { newGame } from "../common/engine.js";
import { seededRng, randInt } from "../common/rng.js";
import { SWAP } from "../common/swap.js";

const WHITE = 1, BLACK = 2;

// A position from its rows, top to bottom, left to right: W, B and ".".
// Rows left out at the top are empty.
function position(rows, turn) {
  const s = newGame(game, {}), byRow = new Map();
  for (const c of s.board.cells) byRow.set(c.coord.r, [...(byRow.get(c.coord.r) ?? []), c]);
  const all = [...byRow.keys()].sort((a, b) => a - b).map((r) => byRow.get(r).sort((a, b) => a.x - b.x));
  s.rowsOf = all.map((row) => row.map((c) => c.id));
  rows.forEach((row, i) => {
    const ids = s.rowsOf[9 - rows.length + i];
    assert.equal(row.length, ids.length);
    [...row].forEach((ch, k) => { s.cells[ids[k]] = ch === "W" ? WHITE : ch === "B" ? BLACK : 0; });
  });
  s.turn = turn;
  s.swapClosed = true;
  s.history = [positionKey(s.cells, turn)];
  return s;
}
const legal = (s, id) => game.legalMoves(s).some((m) => m[0] === id);

// The example on the designer's page.
test("a group with no freedom is captured", () => {
  const s = position([
    "...W.B..",
    "..WBWB.",
    ".WBWB.",
    ".WBWB",
  ], BLACK);
  const [a, b, c, d] = s.rowsOf.slice(5);
  const info = game.applyMove(s, [a[4]]);
  assert.deepEqual([...info.removed].sort((x, y) => x - y), [b[4], c[3], d[3]]);
  for (const id of info.removed) assert.equal(s.cells[id], 0);
  assert.equal(s.cells[a[3]], WHITE);
  assert.equal(game.outcome(s), null);
});

test("no suicide, unless the stone captures", () => {
  // The corner cell at the bottom left, ringed by White.
  const s = position(["......", "....."], BLACK);
  const corner = s.rowsOf[8][0];
  const around = s.board.neighbours[corner];
  for (const n of around) s.cells[n] = WHITE;
  assert.ok(!legal(s, corner));
  s.turn = WHITE;
  assert.ok(legal(s, corner));
  // With the White stones out of freedoms themselves, Black may capture them.
  s.turn = BLACK;
  for (const n of around) for (const m of s.board.neighbours[n]) if (m !== corner && s.cells[m] !== WHITE) s.cells[m] = BLACK;
  assert.ok(legal(s, corner));
  assert.equal(game.applyMove(s, [corner]).removed.length, around.length);
});

test("five in a row wins, and so do more; four do not", () => {
  for (const [row, k, wins] of [["WWWW.....", 4, true], ["WWW.WW...", 3, true], ["WWW......", 3, false]]) {
    const s = position([row, "........", ".......", "......", "....."], WHITE);
    const info = game.applyMove(s, [s.rowsOf[4][k]]);
    assert.equal(info.five, wins);
    assert.deepEqual(game.outcome(s), wins ? { winner: WHITE } : null);
    if (wins) {
      assert.deepEqual(game.legalMoves(s), []);
      assert.deepEqual(game.outcomeLines(s), ["White made five in a row."]);
    }
  }
});

test("an earlier position may not come back with the same player to move", () => {
  const s = newGame(game, {});
  s.swapClosed = true;
  s.captures = 1;   // as if stones had been captured: until then nothing can come back
  const [id] = game.legalMoves(s)[0];
  const after = game.clone(s);
  game.applyMove(after, [id]);
  s.history.push(positionKey(after.cells, WHITE));   // White to move: not the same
  assert.ok(legal(s, id));
  s.history.push(positionKey(after.cells, BLACK));
  assert.ok(!legal(s, id));
});

// The rules again, written out plainly, checked against the game on random play.
test("random games follow the rules", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 60; g++) {
    const s = newGame(game, {});
    s.swapClosed = true;
    const seen = new Set();
    while (!game.outcome(s)) {
      const me = s.turn, N = s.board.neighbours;
      const dead = (cells, p) => {
        const live = new Set(cells.flatMap((v, i) => (v === p && N[i].some((n) => !cells[n]) ? [i] : [])));
        for (const i of live) for (const n of N[i]) if (cells[n] === p) live.add(n);
        return cells.flatMap((v, i) => (v === p && !live.has(i) ? [i] : []));
      };
      const after = (id) => {
        const c = Array.from(s.cells);
        c[id] = me;
        for (const i of dead(c, 3 - me)) c[i] = 0;
        return dead(c, me).length || seen.has(`${3 - me}:${c}`) ? null : c;
      };
      const expected = s.board.cells.map((c) => c.id).filter((id) => !s.cells[id] && after(id));
      const moves = game.legalMoves(s);
      assert.deepEqual(moves.map((m) => m[0]), expected);
      const move = moves[randInt(rng, moves.length)], c = after(move[0]);
      game.applyMove(s, move);
      assert.deepEqual(Array.from(s.cells), c);
      seen.add(`${s.turn}:${c}`);
    }
    const { winner } = game.outcome(s);
    assert.equal(winner, 3 - s.turn);
  }
});

test("a player with no legal move loses", () => {
  // A random game in which Black is left with no cell to play on.
  const moves = ("i2 b8 b4 i1 c7 c6 b7 c4 e8 f4 f6 h1 c8 g4 h5 i3 e2 h4 f3 d9 e9 d4 d3 e7 a7 a9 f2 b5 d6 c5 d5 e6 h2 g6 g5 "
    + "e5 a5 i5 f7 i4 g3 d7 h3 e1 d2 g2 d8 e3 g1 f8 c3 i1 f5 h1 a6 b9 e4 g7 a8").split(" ");
  const s = newGame(game, {});
  for (const name of moves) {
    assert.equal(game.outcome(s), null);
    const { id } = s.board.cells.find((c) => c.tags.name === name);
    assert.ok(legal(s, id));
    game.applyMove(s, [id]);
  }
  assert.ok(s.cells.some((v) => !v));
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.outcomeLines(s), ["Black has no legal move."]);
});

test("swap recolors the opening and hands the move to White", () => {
  const s = newGame(game, {});
  const [move] = game.legalMoves(s);
  game.applyMove(s, move);
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[move[0]], BLACK);
  assert.equal(s.turn, WHITE);
  assert.ok(!game.legalMoves(s).includes(SWAP));
});

test("the AI swaps a central opening and keeps to its color after an even one", () => {
  const opts = { timeMs: 1e6, iterations: 30, rng: seededRng(1) };
  const s = newGame(game, {});
  const center = s.board.at(0, 0);
  const even = game.clone(s);
  game.applyMove(s, [center]);
  assert.equal(game.aiMove(s, opts), SWAP);
  game.applyMove(even, game.aiMove(even, opts));
  assert.notEqual(game.aiMove(even, opts), SWAP);
});

test("the AI makes five, and stops the opponent's", () => {
  const opts = { timeMs: 1e6, iterations: 50, rng: seededRng(1) };
  const rows = ["BWWWW....", "BBB.....", ".......", "......", "....."];
  const s = position(rows, WHITE);
  assert.deepEqual(game.aiMove(s, opts), [s.rowsOf[4][5]]);
  const t = position(rows, BLACK);
  assert.deepEqual(candidates(t, game.legalMoves(t)).map((m) => m[0]), [t.rowsOf[4][5]]);
  assert.deepEqual(game.aiMove(t, opts), [t.rowsOf[4][5]]);
});

test("playouts end, and note who placed first on each cell", () => {
  const rng = seededRng(2);
  for (let i = 0; i < 300; i++) {
    const s = newGame(game, {});
    assert.ok([0, 1, 2].includes(playout(s, rng)));
    assert.equal(s.placed.length, s.board.size);
  }
});
