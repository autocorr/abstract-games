import { test } from "node:test";
import assert from "node:assert/strict";
import game, { pushed } from "../games/bogey-hex/game.js";
import { newGame, CHANCE } from "../common/engine.js";
import { SWAP } from "../common/swap.js";
import { connectsSides } from "../common/board/graph.js";
import { seededRng } from "../common/rng.js";

const opts = { size: 7 };

test("die faces point up the diamond and then clockwise", () => {
  const s = newGame(game, opts);
  const { board } = s;
  const c = board.cells[board.at(3, 3)];
  for (let k = 0; k < 6; k++) {
    const o = board.cells[board.push[6 * c.id + k]];
    const angle = (Math.atan2(o.x - c.x, c.y - o.y) * 180) / Math.PI;
    assert.ok(Math.abs(((angle - 60 * k + 540) % 360) - 180) < 1e-6, `face ${k + 1}`);
  }
  // Up is straight up: the same x, a smaller y.
  const up = board.cells[board.push[6 * c.id]];
  assert.ok(Math.abs(up.x - c.x) < 1e-9 && up.y < c.y);
});

test("a turn is a placement and then the bogey's roll, which pushes the stone if it can", () => {
  const s = newGame(game, opts);
  const id = s.board.at(3, 3);
  game.applyMove(s, [id]);
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(game.legalMoves(s), ["roll:1", "roll:2", "roll:3", "roll:4", "roll:5", "roll:6"]);
  const to = s.board.push[6 * id + 3];   // roll 4: down
  const info = game.applyMove(s, "roll:4");
  assert.deepEqual(info, { from: id, to, roll: 4 });
  assert.equal(s.cells[id], 0);
  assert.equal(s.cells[to], 1);
  assert.equal(game.toMove(s), 2);
});

test("the stone stays when the next cell is occupied or off the board", () => {
  const s = newGame(game, opts);
  const { board } = s;
  const id = board.at(3, 3), up = board.push[6 * id];
  s.cells[up] = 2;
  s.cells[id] = 1;
  assert.equal(pushed(board, s.cells, id, 1), id);
  // A corner cell has directions off the board.
  const corner = board.at(0, 0);
  const off = [1, 2, 3, 4, 5, 6].filter((r) => board.push[6 * corner + r - 1] < 0);
  assert.ok(off.length > 0);
  s.cells[corner] = 1;
  for (const r of off) assert.equal(pushed(board, s.cells, corner, r), corner);
});

// Black's stones on column q = 3 except row `gap`, White to have moved.
function column(gap) {
  const s = newGame(game, opts);
  for (let r = 0; r < 7; r++) if (r !== gap) s.cells[s.board.at(3, r)] = 1;
  s.swapClosed = true;
  return s;
}

test("the connection counts after the push: a push can make it or break it", () => {
  const { board } = newGame(game, opts);
  const gap = board.at(3, 3);
  // Placed in the gap, and pushed against one of Black's own stones.
  let s = column(3);
  const blocked = [0, 1, 2, 3, 4, 5].find((k) => s.cells[board.push[6 * gap + k]] === 1);
  game.applyMove(s, [gap]);
  game.applyMove(s, `roll:${blocked + 1}`);
  assert.equal(s.cells[gap], 1);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  // Placed beside the gap and pushed into it.
  s = column(3);
  const k = [0, 1, 2, 3, 4, 5].find((k) => {
    const from = board.push[6 * gap + ((k + 3) % 6)];
    return from >= 0 && !s.cells[from];
  });
  const from = board.push[6 * gap + ((k + 3) % 6)];
  game.applyMove(s, [from]);
  game.applyMove(s, `roll:${k + 1}`);
  assert.equal(s.cells[gap], 1);
  assert.deepEqual(game.outcome(s), { winner: 1 });
  // Placed in the gap and pushed out of it: no win.
  s = column(3);
  const away = [0, 1, 2, 3, 4, 5].find((k) => board.push[6 * gap + k] >= 0 && !s.cells[board.push[6 * gap + k]]);
  game.applyMove(s, [gap]);
  game.applyMove(s, `roll:${away + 1}`);
  assert.equal(s.cells[gap], 0);
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), 2);
});

test("swapping mirrors Black's stone, where the bogey left it, into a white one", () => {
  const s = newGame(game, opts);
  const { board } = s;
  game.applyMove(s, [board.at(1, 4)]);
  game.applyMove(s, "roll:1");
  const at = s.cells.findIndex((v) => v === 1);
  const { q, r } = board.cells[at].coord;
  assert.ok(game.legalMoves(s).includes(SWAP));
  game.applyMove(s, SWAP);
  assert.equal(s.cells[board.at(r, q)], 2);
  assert.equal(game.toMove(s), 1);
});

test("playouts follow the rules and name the player who connects", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = newGame(game, opts);
    game.applyMove(s, [s.board.at(3, 3)]);
    const winner = game.playout(s, seededRng(seed));
    assert.equal(s.winner, winner);
    const joins = (p) => s.cells.some((v, id) => v === p && connectsSides(s.board, s.cells, id, s.board.goal[p]));
    assert.equal(joins(winner), true);
    assert.equal(joins(3 - winner), false);
    // Stones alternate: the winner moved last, so has as many or one more.
    const count = (p) => s.cells.filter((v) => v === p).length;
    assert.ok(count(winner) - count(3 - winner) === (winner === 1 ? 1 : 0));
  }
});
