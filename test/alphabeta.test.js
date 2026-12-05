import { test } from "node:test";
import assert from "node:assert/strict";
import grounded from "../games/grounded-chess/game.js";
import aperture from "../games/aperture/game.js";
import { alphaBeta } from "../common/ai/alphabeta.js";
import { mcts } from "../common/ai/mcts.js";
import { newGame, replay } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, findRoyals, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const named = (s, move) => move.map((id) => s.board.cells[id].tags.name).join("-");

// A custom position: { e1: "wK", e8: "bR", ... }, `turn` to move.
function position(game, pieces, { turn = WHITE, opts = {} } = {}) {
  const s = newGame(game, opts);
  s.cells.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.royal = findRoyals(s.board, s.cells);
  s.turn = turn;
  s.castling = 0;
  return game.refresh(s);
}

const search = (game, s, nodes = 20000) => alphaBeta(game, s, { timeMs: 60000, maxNodes: nodes, rng: seededRng(1) });

test("alpha-beta mates in one", () => {
  // Back-rank mate: Ra8#. (Grounded: the Rook lands light, the King stays dark.)
  const s = position(grounded, { g1: "wK", a1: "wR", g8: "bK", f7: "bP", g7: "bP", h7: "bP", b5: "bN" });
  assert.equal(named(s, search(grounded, s)), "a1-a8");
});

test("alpha-beta takes a hanging Queen and keeps its own", () => {
  const s = position(grounded, { e1: "wK", d1: "wR", h1: "wN", e8: "bK", d5: "bQ", a8: "bR", h8: "bN" });
  assert.equal(named(s, search(grounded, s)), "d1-d5");
  // Black's Queen is attacked by a Rook it can't take safely: it moves away.
  const t = position(grounded, { e1: "wK", d1: "wR", c1: "wN", e8: "bK", d5: "bQ", a8: "bR", h8: "bN" }, { turn: BLACK });
  const m = search(grounded, t);
  assert.equal(m[0], sq(t.board, "d5"));
});

test("alpha-beta mates through a portal", () => {
  // The Rook can't reach the back rank directly (its own Pawn on c4), but
  // sliding east onto the blue portal on f3 it comes out of c8 onto d8.
  const s = position(aperture, { a1: "wK", c3: "wR", c4: "wP", h8: "bK", g7: "bP", h7: "bP" });
  s.portals = [-1, sq(s.board, "f3"), sq(s.board, "c8")];
  aperture.refresh(s);
  const after = aperture.clone(s);
  aperture.applyMove(after, search(aperture, s));
  assert.equal(after.reason, "checkmate");
});

test("alpha-beta leaves the state alone and returns null when the game is over", () => {
  const { state } = replay(grounded, {}, []);
  const before = grounded.clone(state);
  const move = search(grounded, state, 2000);
  assert.ok(grounded.legalMoves(state).some((m) => m[0] === move[0] && m[1] === move[1]));
  assert.deepEqual(state.cells, before.cells);
  assert.equal(state.turn, before.turn);
  const over = position(grounded, { h1: "wK", g2: "bQ", g3: "bK" }, { turn: WHITE });
  assert.ok(grounded.outcome(over));
  assert.equal(search(grounded, over), null);
});

test("the AI option picks MCTS or alpha-beta", () => {
  const ab = newGame(grounded, {});
  assert.equal(ab.ai, "alphabeta");
  assert.ok(grounded.alphaBeta.enabled(ab));
  assert.ok(!grounded.alphaBeta.enabled(newGame(grounded, { ai: "mcts" })));
  // mcts() hands alpha-beta positions over, within its budget.
  const s = position(grounded, { g1: "wK", a1: "wR", g8: "bK", f7: "bP", g7: "bP", h7: "bP", b5: "bN" });
  assert.equal(named(s, mcts(grounded, s, { timeMs: 60000, iterations: 200, rng: seededRng(1) })), "a1-a8");
});
