import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/starweb/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, PASS, scores, playout } = internals;

const id = (s, name) => s.board.cells.findIndex((c) => c.tags.name === name);
const put = (s, p, names) => { for (const n of names) s.cells[id(s, n)] = p; };
const play = (s, ...names) => { for (const n of names) game.applyMove(s, n === PASS ? PASS : [id(s, n)]); };

test("the board: 217 cells, 18 corners, six-fold symmetric", () => {
  const s = newGame(game, {});
  const { board } = s;
  assert.equal(board.size, 217);
  assert.equal(board.corners.length, 18);
  const keys = new Set(board.cells.map((c) => `${c.coord.q},${c.coord.r}`));
  const turn = ({ q, r }) => ({ q: -r, r: q + r });   // 60 degrees
  for (const c of board.cells) {
    const t = turn(c.coord);
    assert.ok(keys.has(`${t.q},${t.r}`));
    assert.equal(board.cells[board.at(t.q, t.r)].tags.corner, c.tags.corner);
  }
  // Rim corners have three neighbors; notch corners five.
  const counts = [...board.corners].map((c) => board.neighbours[c].length).sort();
  assert.deepEqual(counts, [...Array(12).fill(3), ...Array(6).fill(5)]);
  // Names as on the original board: the corners by the labels C and 1, 3 and 4.
  for (const n of ["d1", "a4", "s16", "p19", "m4", "g1"]) assert.ok(board.cells[id(s, n)].tags.corner, n);
  assert.equal(board.labels.length, 38);
});

test("groups score the triangular number of their corners", () => {
  const s = newGame(game, {});
  assert.deepEqual(scores(s.board, s.cells).slice(1), [0, 0]);
  put(s, BLACK, ["d1"]);
  assert.equal(scores(s.board, s.cells)[BLACK], 1);
  put(s, BLACK, ["g1"]);
  assert.equal(scores(s.board, s.cells)[BLACK], 2, "two separate one-corner groups");
  // Join them along the edge of the lower-left hexagon: d1 e1 f1 g1.
  put(s, BLACK, ["e1", "f1"]);
  assert.equal(scores(s.board, s.cells)[BLACK], 3, "one group with two corners");
  put(s, BLACK, ["h2", "i3"]);
  put(s, BLACK, ["j4"]);
  assert.equal(scores(s.board, s.cells)[BLACK], 6, "three corners");
  put(s, WHITE, ["a4"]);
  assert.deepEqual(scores(s.board, s.cells).slice(1), [6, 1]);
});

test("passing comes after the second stone, and two passes end the game", () => {
  const s = newGame(game, {});
  assert.ok(!game.legalMoves(s).includes(PASS));
  play(s, "j10");
  assert.ok(!game.legalMoves(s).includes(PASS));
  assert.ok(game.legalMoves(s).includes("swap"));
  play(s, "k10");
  assert.equal(s.second, WHITE);
  assert.ok(game.legalMoves(s).includes(PASS));
  play(s, PASS);
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), WHITE);
  play(s, "d1", PASS);
  assert.equal(game.outcome(s), null, "a stone between passes resets them");
  play(s, PASS);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("a tie goes to the player who placed the second stone", () => {
  let s = newGame(game, {});
  play(s, "j10", "k10", PASS, PASS);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  // After a swap, Black places the second stone.
  s = newGame(game, {});
  play(s, "j10");
  game.applyMove(s, "swap");
  assert.equal(s.cells[id(s, "j10")], WHITE);
  assert.equal(game.toMove(s), BLACK);
  play(s, "k10", PASS, PASS);
  assert.equal(s.second, BLACK);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("a full board ends the game", () => {
  const s = newGame(game, {});
  const rng = seededRng(5);
  while (!game.outcome(s)) {
    const moves = game.legalMoves(s).filter((m) => m !== PASS);
    game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  assert.equal(s.placed, 217);
  assert.ok(s.cells.every((c) => c));
});

test("playouts fill the board and agree with the scores", () => {
  const rng = seededRng(9);
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, {});
    play(s, "j10");
    const t = game.clone(s);
    const winner = playout(t, rng);
    assert.ok(t.cells.every((c) => c));
    const sc = scores(t.board, t.cells);
    const second = WHITE;   // White places the second stone
    assert.equal(winner, sc[BLACK] > sc[WHITE] ? BLACK : sc[WHITE] > sc[BLACK] ? WHITE : second);
  }
});

test("the AI passes to end a game it leads once the opponent passes, and never otherwise", () => {
  const s = newGame(game, {});
  put(s, WHITE, ["d1"]);
  play(s, "j10", "k10");
  assert.notEqual(game.aiMove(s, { iterations: 50, rng: seededRng(1) }), PASS, "no pass while no one has passed");
  play(s, PASS);
  assert.equal(game.aiMove(s, { iterations: 50, rng: seededRng(1) }), PASS, "White leads 1-0");
  const t = newGame(game, {});
  put(t, BLACK, ["d1"]);
  play(t, "j10", "k10", PASS);
  assert.notEqual(game.aiMove(t, { iterations: 50, rng: seededRng(1) }), PASS, "White trails");
});
