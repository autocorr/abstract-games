import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/slither/game.js";
import { squareBoard } from "../common/board/square.js";
import { attachTables, broken, brokenAt, placements, stoneMoves } from "../games/slither/rules.js";
import { goalMasks, connectsSides } from "../common/board/graph.js";
import { newGame, replay } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const N = 9;
const at = (col, row) => row * N + col;

// A position with the given stones ([col, row] pairs) and `turn` to move.
function position(black, white, { turn = 1, advanced = 0 } = {}) {
  const s = newGame(game, { size: N, advanced });
  for (const [c, r] of black) s.cells[at(c, r)] = 1;
  for (const [c, r] of white) s.cells[at(c, r)] = 2;
  s.turn = turn;
  s.swapClosed = true;
  return s;
}
const legal = (s, move) => game.legalMoves(s).some((m) => String(m) === String(move));

test("Advanced is off by default", () => {
  assert.equal(game.options.advanced.default, 0);
  assert.equal(newGame(game).advanced, false);
});

test("a stone may not be placed diagonally next to one of yours unless a stone links them", () => {
  const s = position([[4, 4]], [[1, 1]]);
  for (const [c, r] of [[3, 3], [5, 5], [3, 5], [5, 3]]) assert.ok(!legal(s, [at(c, r)]));
  for (const [c, r] of [[4, 5], [6, 4], [2, 2], [0, 0]]) assert.ok(legal(s, [at(c, r)]), "orthogonal, distant, or next to White's");
  const t = position([[4, 4], [4, 5]], []);
  assert.ok(legal(t, [at(5, 5)]), "e6 links e5 and f6");
  assert.ok(!legal(t, [at(5, 6)]), "f7 and e6 have no link");
});

test("a move goes a king's step to an empty point, and the same player then places", () => {
  const s = position([[4, 4]], [[4, 5]]);
  const moves = game.legalMoves(s).filter((m) => m.length === 2);
  assert.equal(moves.length, 7);
  game.applyMove(s, [at(4, 4), at(5, 5)]);
  assert.equal(game.toMove(s), 1);
  assert.ok(game.legalMoves(s).every((m) => m.length === 1), "one move a turn, then a placement");
  game.applyMove(s, [at(0, 0)]);
  assert.equal(game.toMove(s), 2);
});

test("a move may break the diagonal rule if the placement mends it", () => {
  // Black e5 and g6; e5-f5 leaves f5 and g6 diagonal: f6 or g5 links them.
  const s = position([[4, 4], [6, 5]], []);
  assert.ok(legal(s, [at(4, 4), at(5, 4)]));
  game.applyMove(s, [at(4, 4), at(5, 4)]);
  assert.deepEqual(game.legalMoves(s).map(([id]) => id).sort((a, b) => a - b), [at(6, 4), at(5, 5)]);
  // With White on both links the move cannot be completed.
  assert.ok(!legal(position([[4, 4], [6, 5]], [[6, 4], [5, 5]]), [at(4, 4), at(5, 4)]));
  // Moving a link away breaks the pair it joined.
  const t = position([[4, 4], [4, 5], [5, 5]], [[5, 4]]);
  game.applyMove(t, [at(4, 5), at(3, 5)]);
  assert.deepEqual(game.legalMoves(t), [[at(4, 5)]], "only the point left mends it");
});

test("Advanced: only stones in a group of both colors may move", () => {
  // c3-c4 touches White c5; g7 stands alone; White's a1 touches nothing.
  const stones = [[[2, 2], [2, 3], [6, 6], [6, 7]], [[2, 4], [0, 0]]];
  const movers = (s) => [...new Set(game.legalMoves(s).filter((m) => m.length === 2).map((m) => m[0]))].sort((a, b) => a - b);
  assert.deepEqual(movers(position(...stones)), [at(2, 2), at(2, 3), at(6, 6), at(6, 7)]);
  assert.deepEqual(movers(position(...stones, { advanced: 1 })), [at(2, 2), at(2, 3)], "g7-g8 touch each other, but no white stone");
  assert.deepEqual(movers(position(...stones, { advanced: 1, turn: 2 })), [at(2, 4)]);
});

test("Black wins N to S, White W to E, once the turn is complete", () => {
  for (const p of [1, 2]) {
    const line = Array.from({ length: N }, (_, i) => (p === 1 ? [4, i] : [i, 4]));
    const near = p === 1 ? [3, 8] : [8, 3];
    // The last stone of the line comes from beside its end.
    const own = [...line.slice(0, 8), near];
    const s = p === 1 ? position(own, []) : position([], own, { turn: 2 });
    game.applyMove(s, [at(...near), at(...line[8])]);
    assert.equal(game.outcome(s), null, "still to place");
    game.applyMove(s, [at(...(p === 1 ? [0, 0] : [0, 0]))]);
    assert.deepEqual(game.outcome(s), { winner: p });
    assert.deepEqual(game.legalMoves(s), []);
  }
});

test("White may swap on their first turn only: the stone is mirrored and recolored", () => {
  const s = replay(game, { size: N }, [[at(1, 4)], "swap"]).state;
  assert.equal(s.cells[at(4, 1)], 2);
  assert.equal(s.cells.filter(Boolean).length, 1);
  assert.equal(game.toMove(s), 1);
  assert.ok(!legal(s, "swap"));
});

test("on 2 x 2 and 3 x 3 boards someone has won or both players have a turn", () => {
  for (const n of [2, 3]) {
    const board = attachTables(squareBoard({ cols: n, style: "points" }));
    const goal = goalMasks(board, game.players);
    const cells = new Uint8Array(n * n);
    let checked = 0;
    const go = (i) => {
      if (i < n * n) {
        for (let v = 0; v < 3; v++) { cells[i] = v; go(i + 1); }
        cells[i] = 0;
        return;
      }
      for (let b = 0; b < board.blockCells.length / 4; b++) if (broken(board, cells, 1, b) || broken(board, cells, 2, b)) return;
      if (cells.some((p, id) => p && connectsSides(board, cells, id, goal[p]))) return;
      checked++;
      for (const p of [1, 2]) {
        for (const advanced of [false, true]) {
          assert.ok(placements(board, cells, p, [], true).length || stoneMoves(board, cells, p, advanced).length, cells.join(""));
        }
      }
    };
    go(0);
    assert.equal(checked, { 2: 33, 3: 6087 }[n]);
  }
});

test("random turns match a plain check of the rules on the whole board", () => {
  const rng = seededRng(5);
  const n = N, on = (x, y) => x >= 0 && y >= 0 && x < n && y < n;
  const sound = (cells, p) => {
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n; x++) for (const d of [-1, 1]) {
      if (!on(x + d, y + 1) || cells[at(x, y)] !== p || cells[at(x + d, y + 1)] !== p) continue;
      if (cells[at(x + d, y)] !== p && cells[at(x, y + 1)] !== p) return false;
    }
    return true;
  };
  const placedOk = (cells, p) => [...cells.keys()].filter((id) => {
    if (cells[id]) return false;
    const c = cells.slice();
    c[id] = p;
    return sound(c, p);
  });
  const s = newGame(game, { size: n });
  s.swapClosed = true;
  for (let ply = 0; ply < 60 && !game.outcome(s); ply++) {
    const p = s.turn, moves = game.legalMoves(s);
    const expected = placedOk(s.cells, p).map(String);
    if (!s.moved) {
      for (const from of s.cells.keys()) {
        if (s.cells[from] !== p) continue;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = (from % n) + dx, y = Math.floor(from / n) + dy;
          if (!on(x, y) || s.cells[at(x, y)]) continue;
          const c = s.cells.slice();
          c[from] = 0;
          c[at(x, y)] = p;
          if (placedOk(c, p).length) expected.push(`${from},${at(x, y)}`);
        }
      }
    }
    assert.deepEqual(moves.map(String).sort(), expected.sort());
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
});

test("the AI wins at once when it can, with a stone move if it takes one", () => {
  const line = Array.from({ length: 7 }, (_, i) => [4, i]);
  // Missing e8 and e9, with a stone on f9: f9-e9, then e8.
  const s = position([...line, [5, 8]], [[0, 0], [2, 7]]);
  for (let ply = 0; ply < 2 && !game.outcome(s); ply++) game.applyMove(s, game.aiMove(s, { timeMs: 200, rng: seededRng(1) }));
  assert.deepEqual(game.outcome(s), { winner: 1 });
  assert.equal(brokenAt(s.board, s.cells, 1, [...s.cells.keys()]).length, 0);
});

test("the AI plays legal moves in both modes, and swaps a central opening", () => {
  for (const advanced of [0, 1]) {
    const s = newGame(game, { size: N, advanced });
    for (let ply = 0; ply < 40 && !game.outcome(s); ply++) {
      const move = game.aiMove(s, { timeMs: 10, rng: seededRng(ply) });
      assert.ok(legal(s, move), String(move));
      game.applyMove(s, move);
    }
  }
  assert.equal(game.aiMove(replay(game, { size: N }, [[at(4, 4)]]).state, { timeMs: 10 }), "swap");
  assert.notEqual(game.aiMove(replay(game, { size: N }, [[at(0, 0)]]).state, { timeMs: 10 }), "swap");
});
