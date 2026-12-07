import { test } from "node:test";
import assert from "node:assert/strict";
import game, { links, longestChain, longestOf, chainOf } from "../games/hamiltonian-chess/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, ownerOf, typeOf, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const name = (board, id) => board.cells[id].tags.name;
const toMove = (s, m) => m.split("-").map((n) => sq(s.board, n));
const play = (s, ...ms) => { for (const m of ms) game.applyMove(s, toMove(s, m)); };

// A position after placing: { e1: "wK", e8: "bR", ... }, `turn` to move.
function position(pieces, { turn = WHITE } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.hand.fill(0);
  for (const [at, code] of Object.entries(pieces)) {
    if (!code) continue;
    s.cells[sq(s.board, at)] = pieceCode(s.board.chess.byKey[code.slice(1)], code[0] === "w" ? WHITE : BLACK);
  }
  s.turn = turn;
  return game.refresh(s);
}

// The position in the original rules: White has a circuit, Black a path.
const DIAGRAM = {
  e2: "wK", d1: "wQ", b3: "wR", f6: "wR", b8: "wB", a6: "wB", g3: "wN", e4: "wN",
  h6: "bK", d5: "bQ", h7: "bR", a5: "bR", e3: "bB", b1: "bB", e7: "bN", a3: "bN",
};
const chainNames = (s, p) => chainOf(s, p).squares.map((id) => name(s.board, id));

test("players place each other's pieces, White first, then White moves", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), WHITE);
  const moves = game.legalMoves(s);
  assert.equal(moves.length, 5 * 64);
  // White's placements are of Black's pieces.
  game.applyMove(s, moves[0]);
  assert.equal(ownerOf(s.cells[moves[0][1]]), BLACK);
  assert.equal(game.toMove(s), BLACK);
  for (let i = 1; i < 16; i++) {
    const m = game.legalMoves(s)[0];
    const placer = game.toMove(s);
    game.applyMove(s, m);
    assert.equal(ownerOf(s.cells[m[1]]), 3 - placer);
    if (game.outcome(s)) return;   // a chain at the last placement
  }
  assert.equal(game.toMove(s), WHITE);
  assert.equal(s.cells.filter((x) => x).length, 16);
  assert.deepEqual(game.hands(s), []);
  assert.ok(game.legalMoves(s).every((m) => m[0] < s.board.size));
});

test("chains follow attacks, in the direction of the attacker", () => {
  const s = position(DIAGRAM);
  const white = chainOf(s, WHITE), black = chainOf(s, BLACK);
  assert.equal(white.circuit, true);
  assert.equal(white.squares.length, 8);
  assert.equal(black.circuit, false);
  assert.deepEqual(chainNames(s, BLACK), ["e3", "h6", "h7", "e7", "d5", "a5", "a3", "b1"]);
  // Only from a Bishop to a King, not back: b1 attacks nothing of Black's.
  const { squares, out } = links(s, BLACK);
  assert.equal(out[squares.indexOf(sq(s.board, "b1"))], 0);
  assert.equal(longestChain(out), 8);
});

test("a move that makes a chain wins; both chains draw", () => {
  // The diagram, but with Black's Rook on a4 and White's on f5: no chains.
  const s = position({ ...DIAGRAM, a5: undefined, a4: "bR", f6: undefined, f5: "wR" });
  assert.equal(chainOf(s, BLACK), null);
  assert.equal(chainOf(s, WHITE), null);
  assert.equal(game.outcome(s), null);
  // Black's Rook back to a5 restores Black's path.
  s.turn = BLACK;
  game.refresh(s);
  play(s, "a4-a5");
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(s.reason, "chain");
  assert.ok(game.outcomeLines(s, game.outcome(s), null)[0].startsWith("Black's path: e3–h6"));

  // White's Rook back to f6 completes White's circuit, with Black's path there.
  const d = position({ ...DIAGRAM, f6: undefined, f5: "wR" });
  assert.equal(chainOf(d, WHITE), null);
  play(d, "f5-f6");
  assert.deepEqual(game.outcome(d), { winner: 0 });
  // Both chains are outlined.
  assert.equal(game.markers(d).filter((m) => m.kind === "square").length, 16);
});

test("the King is an ordinary piece, and one piece left wins", () => {
  const s = position({ a1: "wR", h2: "wN", a8: "bK", h8: "bN", c2: "bB" });
  play(s, "a1-a8");   // captures the King: the game goes on
  assert.equal(game.outcome(s), null);
  // Capturing the Bishop leaves Black one piece, a chain: Black wins.
  const t = position({ a1: "wR", h2: "wN", e4: "wB", c2: "bB", h8: "bN" });
  play(t, "e4-c2");
  assert.deepEqual(game.outcome(t), { winner: BLACK });
  assert.deepEqual(game.outcomeLines(t, game.outcome(t), null), ["Black has one piece left."]);
});

test("the Links aid shows each side's longest chain", () => {
  // White's Rook on f5 is left out of White's longest chain (7 of 8).
  const s = position({ ...DIAGRAM, a5: null, a4: "bR", f6: null, f5: "wR" });
  const f5 = sq(s.board, "f5");
  assert.equal(game.piecesOf(s, "off").find((p) => p.id === f5).opacity, undefined);
  assert.ok(game.piecesOf(s, "fade").find((p) => p.id === f5).opacity < 1);
  assert.equal(game.piecesOf(s, "fade").filter((p) => p.opacity).length, 1 + 3);   // Black's chain is 5 of 8
  const tints = game.markers(s, null, null, "tints").filter((m) => m.kind === "tint");
  assert.equal(tints.length, 16);
  const paths = game.markers(s, null, null, "lines").filter((m) => m.kind === "path");
  assert.deepEqual(paths.map((m) => m.ids.length), [7, 5]);
  assert.deepEqual(game.markers(s, null, null, "off"), []);
});

// Brute force over every order of the pieces: the longest run of distinct
// pieces each attacking the next, and whether all of them close a circuit.
function bruteForce(out) {
  const n = out.length;
  let best = n ? 1 : 0, circuit = false;
  const order = [];
  const walk = () => {
    best = Math.max(best, order.length);
    if (order.length === n && n > 1 && (out[order[n - 1]] & (1 << order[0]))) circuit = true;
    for (let u = 0; u < n; u++) {
      if (order.includes(u)) continue;
      if (order.length && !(out[order[order.length - 1]] & (1 << u))) continue;
      order.push(u);
      walk();
      order.pop();
    }
  };
  walk();
  return { best, circuit: circuit || n === 1 };
}

test("chains visit each piece once, matching a brute-force search", () => {
  const rng = seededRng(7), types = ["K", "Q", "R", "R", "B", "B", "N", "N"];
  for (let trial = 0; trial < 2000; trial++) {
    // Half the trials crowd the pieces into a 4x4 corner, where they link
    // often enough for long paths and circuits.
    const crowd = trial % 2 === 1;
    const pieces = {}, free = [...Array(64).keys()].filter((i) => !crowd || (i % 8 < 4 && i < 32));
    for (const side of ["w", "b"]) {
      const count = 1 + Math.floor(rng() * (crowd ? 7 : 8));
      for (const t of types.slice(0, count)) {
        const at = free.splice(Math.floor(rng() * free.length), 1)[0];
        pieces["abcdefgh"[at % 8] + (1 + Math.floor(at / 8))] = side + t;
      }
    }
    const s = position(pieces);
    for (const p of [WHITE, BLACK]) {
      const { squares, out } = links(s, p);
      const brute = bruteForce(out);
      assert.equal(longestChain(out), brute.best);
      const chain = longestOf(s, p);
      // No piece twice; each attacks the next; the circuit closes for real.
      assert.equal(new Set(chain.squares).size, chain.squares.length);
      assert.equal(chain.squares.length, brute.best);
      const at = chain.squares.map((q) => squares.indexOf(q));
      for (let i = 1; i < at.length; i++) assert.ok(out[at[i - 1]] & (1 << at[i]));
      if (chain.circuit && at.length > 1) assert.ok(out[at[at.length - 1]] & (1 << at[0]));
      const complete = brute.best === squares.length;
      assert.equal(!!chainOf(s, p), complete);
      if (complete) assert.equal(chain.circuit, brute.circuit);
    }
  }
});
