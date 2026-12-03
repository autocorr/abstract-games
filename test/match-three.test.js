import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SIZE, CELLS, KIND_COUNTS, MODES, newGame, findRuns, findMoves, hasMove, canSwap, swap, endGame,
} from "../games/match-three/rules.js";
import * as registered from "../games/match-three/game.js";

// A state with a board given as rows of kind digits (a letter after a
// digit marks a special: r row, c col, b bomb; "o" alone is an orb).
function fromRows(rows, opts = {}) {
  const s = newGame({ seed: 1, ...opts });
  let id = 1000;
  s.board = rows.flatMap((row) => row.trim().split(/\s+/).map((t) => {
    if (t === "o") return { id: id++, kind: -1, special: "orb" };
    const special = { r: "row", c: "col", b: "bomb" }[t[1]] ?? null;
    return { id: id++, kind: Number(t[0]), special };
  }));
  assert.equal(s.board.length, CELLS);
  return s;
}

const at = (r, c) => r * SIZE + c;

// A board with no lines and kinds 0-4 in a pattern that makes no line of
// three anywhere: rows shifted by two.
const quiet = () => Array.from({ length: SIZE }, (_, r) =>
  Array.from({ length: SIZE }, (_, c) => (c + 2 * r) % 5).join(" "));

test("new boards have no lines and at least one move", () => {
  for (const kinds of KIND_COUNTS) {
    for (let seed = 1; seed <= 100; seed++) {
      const s = newGame({ kinds, seed });
      assert.equal(s.board.length, CELLS);
      assert.ok(s.board.every((p) => p.kind >= 0 && p.kind < kinds && !p.special));
      assert.deepEqual(findRuns(s.board), []);
      assert.ok(hasMove(s));
      assert.equal(new Set(s.board.map((p) => p.id)).size, CELLS);
    }
  }
});

test("a game is reproducible from its seed", () => {
  const a = newGame({ seed: 42 });
  const b = newGame({ seed: 42 });
  assert.deepEqual(a, b);
  const [m] = findMoves(a);
  swap(a, ...m);
  swap(b, ...m);
  assert.deepEqual(a, b);
});

test("the quiet test board has no lines", () => {
  assert.deepEqual(findRuns(fromRows(quiet()).board), []);
});

test("a swap must line up three of a kind", () => {
  const rows = quiet();
  // Row 0 is 0 1 2 3 4 0 1 2; put a 0 below cell (0,1) and (0,2)... make
  // the line by hand instead: row 0 starts 0 0 _ 0 with a swap to finish.
  rows[0] = "0 0 1 0 3 4 1 2";
  const s = fromRows(rows);
  assert.ok(canSwap(s, at(0, 2), at(0, 3)));
  assert.ok(!canSwap(s, at(0, 0), at(0, 1)));     // same kind: nothing lines up
  assert.ok(!canSwap(s, at(0, 2), at(1, 3)));     // not neighbors
  const before = JSON.stringify(s);
  assert.equal(swap(s, at(0, 4), at(0, 5)), null);
  assert.equal(JSON.stringify(s), before, "a refused swap changes nothing");
});

test("a match of three clears, scores, and pieces fall", () => {
  const rows = quiet();
  rows[3] = "0 0 1 0 3 4 1 2";
  const s = fromRows(rows);
  const above = s.board[at(2, 0)].id;
  const r = swap(s, at(3, 2), at(3, 3));
  assert.ok(r);
  const [first] = r.steps;
  assert.equal(first.chain, 1);
  assert.deepEqual(first.clear.sort((a, b) => a - b), [at(3, 0), at(3, 1), at(3, 2)]);
  assert.deepEqual(first.made, []);
  assert.equal(first.points, 30);
  assert.equal(s.board[at(3, 0)].id, above, "the piece above falls one row");
  assert.equal(s.moves, 1);
  assert.ok(s.score >= 30);
  assert.ok(s.board.every(Boolean));
});

test("four in a row leaves a row piece on the swapped cell", () => {
  const rows = quiet();
  rows[5] = "0 0 0 1 0 3 4 2";
  const s = fromRows(rows);
  const r = swap(s, at(5, 3), at(5, 4));
  const made = r.steps[0].made;
  assert.equal(made.length, 1);
  assert.equal(made[0].cell, at(5, 3));
  assert.deepEqual({ kind: made[0].piece.kind, special: made[0].piece.special }, { kind: 0, special: "row" });
  assert.equal(r.steps[0].clear.length, 4);
});

test("four in a column leaves a column piece", () => {
  const rows = quiet().map((r) => r.split(" "));
  for (const rr of [1, 2, 4]) rows[rr][6] = "9";
  rows[3][7] = "9";
  const s = fromRows(rows.map((r) => r.join(" ").replace(/9/g, "4")), {});
  // Kind 4 at (1,6), (2,6), (4,6) and (3,7): swap (3,6) and (3,7).
  const runsBefore = findRuns(s.board);
  assert.deepEqual(runsBefore, []);
  const r = swap(s, at(3, 6), at(3, 7));
  const made = r.steps[0].made;
  assert.equal(made.length, 1);
  assert.equal(made[0].piece.special, "col");
  assert.equal(made[0].cell, at(3, 6));
});

test("an L leaves a bomb, and five in a line an orb", () => {
  const L = quiet().map((r) => r.split(" "));
  // Kind 4 at (0,0), (1,0), and (2,1), (2,2); swapping (2,0)<->(3,0) makes
  // the corner at (2,0) when (3,0) holds a 4.
  L[0][0] = "4"; L[1][0] = "4"; L[2][1] = "4"; L[2][2] = "4"; L[3][0] = "4"; L[2][0] = "1";
  L[0][1] = "2"; L[1][1] = "3"; L[3][1] = "0"; L[0][2] = "3"; L[1][2] = "0"; L[3][2] = "2"; L[2][3] = "1";
  const s = fromRows(L.map((r) => r.join(" ")));
  assert.deepEqual(findRuns(s.board), []);
  const r = swap(s, at(2, 0), at(3, 0));
  assert.equal(r.steps[0].made[0].piece.special, "bomb");
  assert.equal(r.steps[0].made[0].cell, at(2, 0));
  assert.equal(r.steps[0].clear.length, 5);

  const five = quiet();
  five[7] = "2 2 0 2 2 1 3 4";
  five[6] = "1 3 2 4 0 3 1 0";
  const t = fromRows(five);
  assert.deepEqual(findRuns(t.board), []);
  const r2 = swap(t, at(6, 2), at(7, 2));
  assert.equal(r2.steps[0].made[0].piece.special, "orb");
  assert.equal(r2.steps[0].made[0].piece.kind, 2);
});

test("a row piece clears its row when cleared", () => {
  const rows = quiet();
  rows[4] = "0 0r 1 0 3 4 1 2";
  const s = fromRows(rows);
  const r = swap(s, at(4, 2), at(4, 3));
  const clear = new Set(r.steps[0].clear);
  for (let c = 0; c < SIZE; c++) assert.ok(clear.has(at(4, c)));
  assert.deepEqual(r.steps[0].fired, [at(4, 1)]);
  assert.equal(r.steps[0].points, SIZE * 10);
});

test("a bomb clears the 3x3 around it", () => {
  const rows = quiet();
  rows[4] = "3 1 0b 0 2 0 1 2";
  const s = fromRows(rows);
  assert.deepEqual(findRuns(s.board), []);
  const r = swap(s, at(4, 4), at(4, 5));
  const clear = new Set(r.steps[0].clear);
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) assert.ok(clear.has(at(4 + dr, 2 + dc)));
});

test("an orb swapped with a piece clears every piece of its kind", () => {
  const s = fromRows(quiet());
  s.board[at(0, 0)] = { id: 999, kind: -1, special: "orb" };
  const kind = s.board[at(0, 1)].kind;
  const targets = s.board.map((p, i) => (p.kind === kind && !p.special ? i : -1)).filter((i) => i >= 0);
  assert.ok(canSwap(s, at(0, 0), at(0, 1)));
  const r = swap(s, at(0, 0), at(0, 1));
  const clear = new Set(r.steps[0].clear);
  for (const i of targets) assert.ok(clear.has(i), `cell ${i}`);
  assert.equal(clear.size, targets.length + 1);
  assert.ok(r.steps[0].fired.length >= 1);
});

test("two orbs swapped clear the whole board", () => {
  const s = fromRows(quiet());
  s.board[at(0, 0)] = { id: 998, kind: -1, special: "orb" };
  s.board[at(0, 1)] = { id: 999, kind: -1, special: "orb" };
  const r = swap(s, at(0, 0), at(0, 1));
  assert.equal(r.steps[0].clear.length, CELLS);
});

test("cascades score more at each level", () => {
  let seen = false;
  for (let seed = 1; seed <= 300 && !seen; seed++) {
    const s = newGame({ seed });
    for (let k = 0; k < 20 && !s.over; k++) {
      const [m] = findMoves(s);
      const r = swap(s, ...m);
      r.steps.forEach((st, i) => assert.equal(st.chain, i + 1));
      const second = r.steps.find((st) => st.chain === 2);
      if (second) {
        assert.equal(second.points, second.clear.length * 10 * 2);
        seen = true;
        break;
      }
    }
  }
  assert.ok(seen, "some cascade happens");
});

test("after every swap the board is full, has no lines and ids are unique", () => {
  for (const mode of Object.keys(MODES)) {
    for (let seed = 1; seed <= 20; seed++) {
      const s = newGame({ seed, mode, kinds: 7 });
      let pick = seed;
      for (let k = 0; k < 40 && !s.over; k++) {
        const moves = findMoves(s);
        assert.ok(moves.length > 0);
        const r = swap(s, ...moves[pick++ % moves.length]);
        assert.ok(r);
        assert.ok(s.board.every(Boolean));
        assert.deepEqual(findRuns(s.board), []);
        assert.equal(new Set(s.board.map((p) => p.id)).size, CELLS);
        if (!s.over && mode !== "classic") assert.ok(hasMove(s));
      }
    }
  }
});

test("Classic ends when no move is left; Timed and Moves reshuffle", () => {
  // Kinds that cannot line up: a 5-kind diagonal pattern with one move.
  const rows = quiet();
  rows[0] = "0 0 1 0 3 4 1 2";
  const classic = fromRows(rows);
  // Make the rest of the board move-less by checking the result directly.
  const r = swap(classic, at(0, 2), at(0, 3));
  assert.equal(classic.over, !hasMove({ ...classic, over: false }));
  assert.equal(r.shuffled, null);

  let reshuffled = false;
  for (let seed = 1; seed <= 400 && !reshuffled; seed++) {
    const s = newGame({ seed, mode: "timed", kinds: 7 });
    for (let k = 0; k < 60; k++) {
      const [m] = findMoves(s);
      const res = swap(s, ...m);
      if (res.shuffled) {
        reshuffled = true;
        assert.ok(hasMove(s));
        assert.deepEqual(findRuns(s.board), []);
        break;
      }
    }
  }
  assert.ok(reshuffled, "some timed game reshuffles");
});

test("Moves mode ends when the moves run out", () => {
  const s = newGame({ seed: 5, mode: "moves" });
  assert.equal(s.movesLeft, MODES.moves.moves);
  let n = 0;
  while (!s.over) {
    const [m] = findMoves(s);
    swap(s, ...m);
    n++;
  }
  assert.equal(n, MODES.moves.moves);
  assert.equal(s.movesLeft, 0);
  assert.equal(swap(s, 0, 1), null);
});

test("a timed game ends when told", () => {
  const s = newGame({ seed: 3, mode: "timed" });
  endGame(s);
  assert.ok(s.over);
  assert.deepEqual(findMoves(s), []);
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(registered.newGame, newGame);
});
