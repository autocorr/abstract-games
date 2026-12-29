import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/polypods/game.js";
import { REMAINS, canPlace, scores, tiebreak } from "../games/polypods/position.js";
import { newGame } from "../common/engine.js";
import { validateBoard } from "../common/board/graph.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";

const { GREEN, WHITE, fill, lead, allCores } = internals;

const idOf = (s, name) => s.board.cells.findIndex((c) => c.tags.name === name);
const names = (s, ids) => ids.map((id) => s.board.cells[id].tags.name).sort();
const words = (text) => text.trim().split(/\s+/).filter(Boolean);
function position({ green = "", white = "", remains = "", turn = GREEN, size = 8 }) {
  const s = newGame(game, { size });
  for (const [list, value] of [[green, GREEN], [white, WHITE], [remains, REMAINS]]) {
    for (const n of words(list)) {
      assert.ok(idOf(s, n) >= 0, n);
      s.cells[idOf(s, n)] = value;
    }
  }
  s.core = allCores(s.board, s.cells);
  s.turn = turn;
  return s;
}
const cores = (s) => names(s, [...s.cells.keys()].filter((id) => s.core[id]));
const at = (s, value) => names(s, [...s.cells.keys()].filter((id) => s.cells[id] === value));
const legal = (s, name) => game.legalMoves(s).some((m) => m[0] === idOf(s, name));
const play = (s, name) => {
  assert.ok(legal(s, name), `${name} is legal`);
  return game.applyMove(s, [idOf(s, name)]);
};

// The designer's sheet's diagram.
const SHEET = {
  green: "c8 h8 g7 h7 c6 d6 h6 a5 b5 c5 e5 h5 d4 a3 c3 b2 c2 e2 c1 f1",
  white: "b8 d8 e8 f8 g8 a7 e7 f7 a6 e6 f5 a4 g4 e3 f3 g3 f2 g2 h2 d1",
  remains: "b7 c7 g5 b3 d2",
};

test("polypods: boards", () => {
  for (const [size, points] of [[6, 34], [8, 62], [10, 98]]) {
    const { board } = newGame(game, { size });
    assert.deepEqual(validateBoard(board), []);
    assert.equal(board.size, points);
    const degrees = board.neighbours.map((n) => n.length);
    assert.equal(Math.max(...degrees), 5);
    assert.equal(Math.min(...degrees), 3);
    // Euler: points - lines + faces = 1, the faces being triangles and squares.
    const squares = 1 - board.size + board.lines.length - board.triangles.length;
    assert.equal(3 * board.triangles.length + 4 * squares, 2 * board.lines.length - board.rim.length);
  }
  const s = newGame(game, {});
  assert.equal(idOf(s, "a8"), -1);
  assert.equal(idOf(s, "h1"), -1);
});

test("polypods: feet and cores as drawn on the sheet", () => {
  const s = position(SHEET);
  assert.deepEqual(cores(s), words("a7 b5 c2 c3 c5 e7 e8 f3 f8 g2 g3 g4 h6 h7"));
});

test("polypods: the sheet's example, Green at e1", () => {
  // White loses f2, and the polypod with it, and d1, a polypod of its own.
  const s = position(SHEET), out = play(s, "e1");
  assert.ok(s.core[idOf(s, "e1")]);
  assert.deepEqual(names(s, out.eaten), ["d1", "f2"]);
  assert.deepEqual(names(s, out.dead), words("e3 f3 f5 g2 g3 g4 h2"));
  assert.ok(at(s, REMAINS).includes("f2"));
  assert.equal(s.cells[idOf(s, "g3")], 0);
  // With a foot more, at h4 or g1, only the feet beside e1 are lost.
  for (const extra of ["h4", "g1"]) {
    const t = position({ ...SHEET, turn: WHITE });
    play(t, extra);
    const { eaten, dead } = play(t, "e1");
    assert.deepEqual([names(t, eaten), dead], [["d1", "f2"], []]);
  }
});

test("polypods: where a piece may go", () => {
  // Not next to an enemy core, nor on remains or a piece.
  const s = position({ white: "d4 d5 d6", remains: "g7" });
  assert.deepEqual(cores(s), ["d5"]);
  for (const id of s.board.neighbours[idOf(s, "d5")]) assert.equal(canPlace(s.board, s.cells, s.core, id, GREEN), false);
  assert.equal(legal(s, "g7"), false);
  assert.equal(legal(s, "d4"), false);
  assert.equal(legal(s, "g2"), true);
  // Nor where the polypod would have more cores than feet.
  const t = position({ green: "c6 d6 d5 e4" });
  assert.equal(legal(t, "f4"), false);
  // Nor next to an enemy core where the piece would be a core at once.
  const board = s.board;
  let found = 0;
  for (let c = 0; c < board.size; c++) {
    for (const id of board.neighbours[c]) {
      const free = board.neighbours[id].filter((j) => j !== c && !board.adjacent[c * board.size + j]);
      if (free.length < 2 || board.adjacent[free[0] * board.size + free[1]]) continue;
      const u = newGame(game, {});
      u.cells[c] = WHITE;
      u.core[c] = 1;
      u.cells[free[0]] = u.cells[free[1]] = GREEN;
      assert.equal(canPlace(board, u.cells, u.core, id, GREEN), false);
      found++;
    }
  }
  assert.ok(found);
});

test("polypods: a polypod dies, or its cores turn back to feet", () => {
  const pod = "c5 c6 d6 d7 e6 e7";
  const s = position({ green: "b4 c4", white: pod });
  play(s, "d4");
  assert.deepEqual(at(s, WHITE), []);
  assert.deepEqual(at(s, REMAINS), ["c5"]);   // only the foot that was eaten
  const t = position({ green: "d3 e3", white: "c6 d6 d5 e4" });
  assert.ok(t.core[idOf(t, "d5")]);
  play(t, "f3");
  assert.equal(t.core[idOf(t, "d5")], 0);
  assert.equal(t.cells[idOf(t, "d5")], WHITE);
});

test("polypods: passes, scores and the tiebreak", () => {
  const s = newGame(game, {});
  game.applyMove(s, "pass");
  play(s, "d4");   // breaks the run of passes
  game.applyMove(s, "pass");
  assert.equal(game.outcome(s), null);
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(scores(s.cells, s.core), [0, 0]);
  // d4, White's as Green passed first, has five empty points round it.
  assert.deepEqual(tiebreak(s.board, s.cells), [0, 5]);
  assert.equal(game.piecesOf(s).length, 6);
  // Remains are not empty points, and points next to both colors don't count.
  const t = position({ green: "d4", white: "g7", remains: names(s, [s.board.neighbours[idOf(s, "d4")][0]])[0] });
  assert.equal(tiebreak(t.board, t.cells)[0], 4);
  // Cores come first.
  const u = position({ green: "b1 g7 b7", white: "d4 d5 d6" });
  assert.equal(lead(u.board, u.cells, u.core), -1);
  const v = newGame(game, {});
  game.applyMove(v, "pass");
  game.applyMove(v, "pass");
  assert.deepEqual(game.outcome(v), { winner: 0 });
});

test("polypods: invariants over random games", () => {
  for (const size of [6, 8, 10]) {
    for (let g = 0; g < 12; g++) {
      const rng = seededRng(100 * size + g), s = newGame(game, { size }), { board } = s;
      while (!s.over) {
        const moves = game.legalMoves(s), p = s.turn;
        const move = moves.length > 1 ? moves[Math.floor(rng() * (moves.length - 1))] : "pass";
        const own = s.cells.filter((c) => c === p).length, before = scores(s.cells, s.core)[p - 1];
        game.applyMove(s, move);
        if (move === "pass") continue;
        assert.equal(s.cells.filter((c) => c === p).length, own + 1);
        assert.ok(scores(s.cells, s.core)[p - 1] >= before);
        assert.deepEqual(s.core, allCores(board, s.cells));
        // No core has an enemy piece beside it.
        s.core.forEach((c, id) => {
          if (c) for (const j of board.neighbours[id]) assert.ok(s.cells[j] !== 3 - s.cells[id]);
        });
      }
    }
  }
});

test("polypods: the AI's fill ends with no placement left", () => {
  for (let g = 0; g < 20; g++) {
    const s = newGame(game, {}), rng = seededRng(g);
    const diff = fill(s, rng);
    assert.deepEqual(s.core, allCores(s.board, s.cells));
    assert.equal(diff, lead(s.board, s.cells, s.core));
    for (const p of [GREEN, WHITE]) assert.deepEqual(game.legalMoves({ ...s, turn: p }), ["pass"]);
  }
});

test("polypods: the AI ends a won game, and finds a win", () => {
  const won = position({ green: "d4 d5 d6" });
  won.passes = 1;
  assert.equal(mcts(game, won, { iterations: 1 }), "pass");
  const lost = position({ white: "d4 d5 d6" });
  lost.passes = 1;
  assert.notEqual(mcts(game, lost, { iterations: 300, rng: seededRng(1) }), "pass");
  // On the sheet's diagram a1 wins for Green against any play (found by an
  // exhaustive search), and is better hidden than the capture at e1.
  const s = position(SHEET);
  assert.deepEqual(names(s, mcts(game, s, { iterations: 6000, rng: seededRng(2) })), ["a1"]);
});
