import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/pods/game.js";
import { migrations, migrationPath, placements, territories } from "../games/pods/position.js";
import { hexHexBoard } from "../common/board/hex.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";

const { BLACK, WHITE, usefulMoves, searchMoves } = internals;

// A position from rows of B, W and anything else for empty.
function parse(side, rows) {
  const board = hexHexBoard(side), marks = rows.trim().split(/\s+/);
  assert.equal(marks.length, board.size);
  return { board, marks, cells: Uint8Array.from(marks, (m) => (m === "B" ? BLACK : m === "W" ? WHITE : 0)) };
}
// A state with these stones ([q, r]), p to move.
function position(size, black, white, p) {
  const s = newGame(game, { size });
  for (const c of black) s.cells[s.board.at(...c)] = BLACK;
  for (const c of white) s.cells[s.board.at(...c)] = WHITE;
  s.stones = black.length + white.length;
  s.turn = p;
  return s;
}
// The same from a string of the cells, one digit each.
function digits(size, cells, p) {
  const s = newGame(game, { size });
  assert.equal(cells.length, s.board.size);
  s.cells = Uint8Array.from(cells, Number);
  s.stones = s.cells.filter(Boolean).length;
  s.turn = p;
  return s;
}
const has = (s, ...coords) => {
  const key = coords.map((c) => s.board.at(...c)).join("-");
  return game.legalMoves(s).some((m) => m.join("-") === key);
};

// The two territory diagrams of the designer's rules sheet: b and w are the
// dots, spaces of Black's and White's territory.
const SHEET = {
  basic: `
        . W w w w
       B . . W w w
      b B . . w w w
     b b B B W w w W
    b b B b B . W B b
     b B B B . . . B
      B . . . . . W
       . W W W W w
        . w w w w`,
  tricky: `
        b b b . .
       b B B B W .
      W b B b W w .
     w w B b W w W .
    w W W B W B . B b
     w w w W . b b B
      w w w W B B b
       w w w . . .
        w w W . .`,
};
for (const [name, rows] of Object.entries(SHEET)) {
  test(`the sheet's ${name} territories`, () => {
    const { board, marks, cells } = parse(5, rows);
    const land = territories(board.neighbours, cells);
    const drawn = cells.reduce((out, c, id) => {
      const black = land[BLACK][id], white = land[WHITE][id];
      return out + (c ? marks[id] : black && white ? "?" : black ? "b" : white ? "w" : ".");
    }, "");
    assert.equal(drawn, marks.join(""));
    assert.deepEqual(land.counts, [/[Bb]/g, /[Ww]/g].map((re) => drawn.match(re).length));
  });
}

test("the sheet's long migration, and the four stones that would stop it", () => {
  // M: the stone that moves. x: where a black stone stops it. T: the last
  // space reached before the drawing's final dive, which breaks the rules.
  const { board, marks, cells } = parse(6, `
          . . . . . .
         . . . W . . .
        . . . W . M W .
       . . . . . B . . .
      . . B . . . W . B B
     . . D . . . W . . W .
      B T B x . . . . . W
       W . . x . . . . .
        . . . B . W . B
         W B W B x B x
          . . . . . .`);
  const at = (m) => marks.indexOf(m), from = at("M"), to = at("T");
  cells[from] = WHITE;
  const before = cells.slice();
  const path = migrationPath(board.neighbours, cells, from, to);
  assert.equal(path[0], from);
  assert.equal(path.at(-1), to);
  for (let i = 1; i < path.length; i++) assert.ok(board.neighbours[path[i - 1]].includes(path[i]));
  assert.ok(!migrations(board.neighbours, cells, from).has(at("D")));
  assert.deepEqual(cells, before);
  marks.forEach((m, id) => {
    if (m !== "x") return;
    cells[id] = BLACK;
    assert.equal(migrationPath(board.neighbours, cells, from, to), null);
    cells[id] = 0;
  });
});

test("the first stones go anywhere but the center", () => {
  const s = newGame(game, { size: 5 });
  assert.equal(game.legalMoves(s).length, 60);
  assert.ok(!has(s, [0, 0]));
  game.applyMove(s, [0]);
  assert.equal(game.toMove(s), WHITE);
  assert.equal(game.legalMoves(s).length, 59);
  assert.ok(!has(s, [0, 0]));
});

test("placing needs a majority", () => {
  const s = position(5, [[1, 0]], [[-1, 0]], BLACK);
  assert.ok(!has(s, [0, 0]));     // one each
  assert.ok(has(s, [2, 0]));
  assert.ok(!has(s, [-2, 0]));
  assert.ok(!has(s, [0, 3]));     // nobody near
  s.cells[s.board.at(0, -1)] = BLACK;
  assert.ok(has(s, [0, 0]));      // two to one
});

test("dives need a shared neighbor and no enemy majority", () => {
  // Alone but for a distant stone, a stone cannot move.
  let s = position(5, [[0, 0]], [[3, 0]], BLACK);
  assert.ok(game.legalMoves(s).every((m) => m.length === 1));
  // Around one enemy, level counting the diver: all the way round.
  s = position(5, [[0, 0]], [[1, 0]], BLACK);
  assert.ok(has(s, [0, 0], [2, 0]));
  assert.ok(!has(s, [0, 0], [-1, 0]));
  // Beside two enemies alone: outnumbered.
  s = position(5, [[0, 0]], [[1, 0], [1, 1]], BLACK);
  assert.ok(!has(s, [0, 0], [0, 1]));
  // A friend there makes it level again.
  s = position(5, [[0, 0], [-1, 1]], [[1, 0], [1, 1]], BLACK);
  assert.ok(has(s, [0, 0], [0, 1]));
});

test("a player with no move has already lost", () => {
  // Nearly full boards, mostly black, where White is often stuck.
  let found = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const board = hexHexBoard(5), rng = seededRng(seed);
    const cells = Uint8Array.from(board.cells, () => (rng() < 0.1 ? 0 : rng() < 0.75 ? BLACK : WHITE));
    for (const p of [BLACK, WHITE]) {
      const stuck = !placements(board.neighbours, cells, p).length
        && cells.every((c, id) => c !== p || !migrations(board.neighbours, cells, id).size);
      if (!stuck) continue;
      found++;
      const own = cells.filter((c) => c === p).length;
      assert.equal(territories(board.neighbours, cells).counts[2 - p], board.size - own);
    }
  }
  assert.ok(found > 10, `${found} stuck positions`);
});

test("territory never lies where the opponent can move", () => {
  const rng = seededRng(3), s = newGame(game, { size: 5 });
  while (!game.outcome(s)) {
    const moves = game.legalMoves(s);
    if (s.stones >= 2) {
      const land = territories(s.board.neighbours, s.cells)[3 - s.turn];
      for (const m of moves) assert.equal(land[m.at(-1)], 0);
    }
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  assert.ok(territories(s.board.neighbours, s.cells).counts[s.winner - 1] >= 31);
});

test("a position's third occurrence is a draw", () => {
  const s = position(5, [[0, 0], [1, 0]], [[-3, 0], [-3, 1]], BLACK);
  const id = (q, r) => s.board.at(q, r);
  const cycle = [
    [id(0, 0), id(1, -1)], [id(-3, 0), id(-2, 0)],
    [id(1, -1), id(0, 0)], [id(-2, 0), id(-3, 0)],
  ];
  let plies = 0;
  while (!game.outcome(s)) {
    const m = cycle[plies++ % 4];
    assert.ok(game.legalMoves(s).some((l) => l.join() === m.join()));
    game.applyMove(s, m);
  }
  // The position after the first move comes back at plies 5 and 9.
  assert.equal(plies, 9);
  assert.equal(game.outcome(s).winner, 0);
});

test("the AI beats random play", () => {
  const rng = seededRng(5), s = newGame(game, { size: 5 });
  while (!game.outcome(s)) {
    const moves = game.legalMoves(s);
    game.applyMove(s, s.turn === WHITE ? mcts(game, s, { iterations: 200, timeMs: 1e6, rng }) : moves[Math.floor(rng() * moves.length)]);
  }
  assert.equal(game.outcome(s).winner, WHITE);
});

test("a move can hand the opponent the win", () => {
  const s = digits(5, "0021200000000222100200000102221110002201220210111110011022002", BLACK);
  assert.ok(game.legalMoves(s).some((m) => m.join() === "3,9"));
  game.applyMove(s, [3, 9]);
  assert.equal(game.outcome(s).winner, WHITE);
});

test("the AI takes a win at once, even with almost no search", () => {
  const s = digits(8, "2001200210220000120100122020021201110100002200000100000210210000000002001000100000002021010000000002020100000022001110100000000200100000000001000002000100000220000000000", WHITE);
  const move = game.aiMove(s, { timeMs: 0, iterations: 1, rng: seededRng(1) });
  game.applyMove(s, move);
  assert.equal(game.outcome(s)?.winner, WHITE);
});

test("the AI's shorter move lists", () => {
  const rng = seededRng(11), s = newGame(game, { size: 5 });
  while (!game.outcome(s)) {
    const all = game.legalMoves(s), useful = usefulMoves(s), few = searchMoves(s);
    const keys = new Set(all.map(String));
    assert.ok(few.length > 0);
    for (const m of [...useful, ...few]) assert.ok(keys.has(String(m)));
    // Every placement, and one migration to each space worth migrating to.
    const ends = (moves) => [...new Set(moves.map((m) => m.at(-1)))].sort((a, b) => a - b);
    assert.deepEqual(ends(few), ends(useful));
    assert.equal(few.length, ends(few).length);
    assert.equal(few.filter((m) => m.length === 1).length, all.filter((m) => m.length === 1).length);
    game.applyMove(s, all[Math.floor(rng() * all.length)]);
  }
});

test("a placement clears the positions seen, and clones keep their own", () => {
  const s = position(5, [[0, 0], [1, 0]], [[-3, 0], [-3, 1]], BLACK), at = (q, r) => s.board.at(q, r);
  game.applyMove(s, [at(0, 0), at(1, -1)]);
  const copy = game.clone(s);
  game.applyMove(copy, [at(-3, 0), at(-2, 0)]);
  assert.equal(s.seen.length, 1);
  assert.equal(copy.seen.length, 2);
  game.applyMove(copy, [at(2, 0)]);
  assert.equal(copy.seen.length, 1);   // the new position alone
});

test("what the page shows: a migration's path, territory and score", () => {
  const s = position(5, [[0, 0]], [[1, 0]], BLACK), at = (q, r) => s.board.at(q, r);
  const move = [at(0, 0), at(2, 0)];
  game.applyMove(s, move);
  const before = s.cells.slice();
  const [path, ring] = game.markers(s, move);
  assert.equal(path.kind, "path");
  assert.equal(path.ids[0], move[0]);
  assert.equal(path.ids.at(-1), move[1]);
  assert.deepEqual(ring, { id: move[1], kind: "ring" });
  assert.deepEqual(s.cells, before);

  const { board, marks, cells } = parse(5, SHEET.basic);
  const t = { ...newGame(game, { size: 5 }), board, cells, stones: 27 };
  const dots = marks.flatMap((m, id) => (m === "b" || m === "w" ? [id] : []));
  assert.deepEqual(game.aidMarkers(t, null).map((m) => m.id), dots);
  assert.equal(game.scoreSummary(t, BLACK).main, 20);
  assert.equal(game.scoreSummary(t, WHITE).sub, "of 31");
});

test("the swap rule: off by default, else offered to White once", () => {
  const off = newGame(game, { size: 5 });
  game.applyMove(off, [10]);
  assert.ok(!game.legalMoves(off).includes("swap"));

  const s = newGame(game, { size: 5, swap: "on" });
  assert.ok(!game.legalMoves(s).includes("swap"));
  game.applyMove(s, [10]);
  assert.ok(game.legalMoves(s).includes("swap"));
  const kept = game.clone(s);
  game.applyMove(kept, [20]);
  assert.ok(!game.legalMoves(kept).includes("swap"));

  game.applyMove(s, "swap");
  assert.equal(s.cells[10], WHITE);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(game.markers(s, "swap"), [{ id: 10, kind: "ring" }]);
  const moves = game.legalMoves(s);   // Black's first stone, by the same rule
  assert.ok(!moves.includes("swap"));
  assert.equal(moves.length, 59);
  game.applyMove(s, [20]);
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!game.legalMoves(s).includes("swap"));
});
