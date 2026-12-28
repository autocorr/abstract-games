import { test } from "node:test";
import assert from "node:assert/strict";
import game, { figurineOf } from "../games/morph-chess/game.js";
import { positionKeys, searchTurn, turns } from "../games/morph-chess/ai.js";
import { BLANK } from "../games/morph-chess/piece.js";
import { pieceImage } from "../common/chess/game.js";
import { newGame } from "../common/engine.js";
import { mcts } from "../common/ai/mcts.js";
import { seededRng } from "../common/rng.js";
import { pieceCode, typeOf, WHITE, BLACK } from "../common/chess/rules.js";

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const name = (s, id) => s.board.cells[id].tags.name;
const mv = (s, m) => m.split("-").map((n) => sq(s, n));
const targets = (s, from) => game.legalMoves(s).filter((m) => m[0] === sq(s, from)).map((m) => name(s, m[1])).sort();
const looks = (s) => Object.fromEntries([WHITE, BLACK].map((p) => [p, new Set(game.piecesOf(s).filter((x) => x.player === p && isHybrid(s, x.id)).map((x) => x.image))]));
const isHybrid = (s, id) => typeOf(s.cells[id]) === s.board.chess.byKey.H;

// A custom position with `turn` to take one of the figurines `left`.
function position(pieces, { turn = WHITE, left = "RNB" } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.royal = [-1, -1, -1];
  for (const [at, code] of Object.entries(pieces)) {
    const player = code[0] === "w" ? WHITE : BLACK, key = code[1];
    s.cells[sq(s, at)] = pieceCode(s.board.chess.byKey[key], player);
    if (key === "K") s.royal[player] = sq(s, at);
  }
  s.bag = {
    counts: Object.fromEntries([..."RNB"].map((c) => [c, left.includes(c) ? 1 : 0])),
    drawn: [..."RNB"].filter((c) => !left.includes(c)),
  };
  s.turn = turn;
  return game.refresh(s);
}

test("a turn is the mover's choice of figurine, then a move", () => {
  const s = newGame(game, {});
  assert.equal(game.toMove(s), WHITE);   // not chance
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:N", "take:B"]);
  assert.equal(game.moveLabel(s, "take:N"), "Knight");
  const count = (take) => {
    const t = newGame(game, {});
    game.applyMove(t, take);
    assert.equal(game.toMove(t), WHITE);
    return game.legalMoves(t).length;
  };
  assert.equal(count("take:R"), 16);        // Pawns only
  assert.equal(count("take:B"), 16);
  assert.equal(count("take:N"), 16 + 12);   // and the back rank's Knight jumps
});

test("the figurine sets how Hybrids move; Pawns and Kings are unaffected", () => {
  const at = { a1: "wK", h7: "bK", d4: "wH", g2: "wP" };
  const after = (take) => {
    const s = position(at);
    game.applyMove(s, take);
    assert.deepEqual(targets(s, "a1"), ["a2", "b1", "b2"]);
    assert.deepEqual(targets(s, "g2"), ["g3", "g4"]);
    return targets(s, "d4");
  };
  assert.equal(after("take:R").length, 14);
  assert.deepEqual(after("take:N"), ["b3", "b5", "c2", "c6", "e2", "e6", "f3", "f5"]);
  assert.equal(after("take:B").length, 12);   // not a1, its own King's square
  assert.deepEqual([figurineOf(0, 3), figurineOf(-1, 2), figurineOf(2, -2)], ["R", "N", "B"]);
});

test("taken figurines stay out; the last is taken without a choice, then the bag refills", () => {
  const s = newGame(game, {});
  game.applyMove(s, "take:R");
  game.applyMove(s, mv(s, "e2-e4"));
  assert.deepEqual(game.legalMoves(s), ["take:N", "take:B"]);
  game.applyMove(s, "take:B");
  game.applyMove(s, mv(s, "e7-e6"));
  assert.equal(s.phase, "move");   // White has the Knight already
  assert.equal(s.figurines[WHITE], "N");
  assert.equal(game.moveText(s, mv(s, "g1-f3")), "took knight · Hf3");
  game.applyMove(s, mv(s, "g1-f3"));
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:N", "take:B"]);
  game.applyMove(s, "take:N");
  game.applyMove(s, mv(s, "b8-c6"));
  assert.deepEqual(game.legalMoves(s), ["take:R", "take:B"]);
});

test("each side's Hybrids keep their last figurine until that side takes another", () => {
  const s = newGame(game, {});
  const start = looks(s);
  const shown = (player, figurine) => assert.deepEqual([...looks(s)[player]], [figurine ? pieceImage(player, figurine) : BLANK[player]]);
  assert.equal(start[WHITE].size, 1);
  shown(WHITE, null);
  game.applyMove(s, "take:R");
  shown(WHITE, "R");
  shown(BLACK, null);
  game.applyMove(s, mv(s, "e2-e4"));
  shown(WHITE, "R");
  game.applyMove(s, "take:B");
  shown(WHITE, "R");
  shown(BLACK, "B");
  game.applyMove(s, mv(s, "e7-e6"));
  shown(WHITE, "N");   // the last figurine, taken for White
  shown(BLACK, "B");
});

test("the King may be left attacked, and capturing it wins", () => {
  const s = position({ e1: "wK", a2: "wP", h8: "bK", e5: "bH" });
  game.applyMove(s, "take:B");
  assert.ok(targets(s, "e1").includes("e2"));
  assert.deepEqual(targets(s, "a2"), ["a3", "a4"]);
  assert.ok(!game.markers(s).some((m) => m.kind === "check"));
  game.applyMove(s, mv(s, "a2-a3"));
  assert.equal(s.winner, null);
  game.applyMove(s, "take:R");
  assert.equal(game.moveText(s, mv(s, "e5-e1")), "Hxe1");
  game.applyMove(s, mv(s, "e5-e1"));
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.deepEqual(game.outcomeLines(s), ["White's King was captured."]);
});

test("there is no castling", () => {
  for (const take of ["take:R", "take:N", "take:B"]) {
    const s = position({ e1: "wK", h1: "wH", a1: "wH", a8: "bK" });
    game.applyMove(s, take);
    assert.deepEqual(targets(s, "e1"), ["d1", "d2", "e2", "f1", "f2"]);
  }
  assert.equal(newGame(game, {}).castling, 0);
});

test("a Pawn promotes to a Hybrid as part of its move", () => {
  const s = position({ e1: "wK", h7: "bK", b7: "wP" });
  game.applyMove(s, "take:R");
  const move = mv(s, "b7-b8");
  assert.match(game.moveText(s, move), /^b8=H/);
  game.applyMove(s, move);
  assert.equal(typeOf(s.cells[sq(s, "b8")]), s.board.chess.byKey.H);
  assert.equal(game.currentPlayer(s), BLACK);
});

test("a player with no legal move under any figurine left loses", () => {
  const s = position({ a8: "wK", a7: "wP", b7: "wP", b8: "wP", h1: "bK" });
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.deepEqual(game.outcomeLines(s), ["White has no legal move."]);
  // A figurine that allows no move is not offered; one that does saves you.
  const t = position({ a8: "wK", a7: "wP", b7: "wP", b8: "wH", c8: "wP", h1: "bK" });
  assert.deepEqual(game.legalMoves(t), ["take:N", "take:B"]);
});

test("a third repetition with the same figurines in the bag is a draw", () => {
  const s = position({ a1: "wK", h8: "bK", a2: "wP", h7: "bP" });
  let turns = 0;
  while (s.winner === null) {
    if (s.phase === "draw") game.applyMove(s, game.legalMoves(s)[0]);
    const k = s.royal[s.turn];
    game.applyMove(s, s.turn === WHITE ? mv(s, name(s, k) === "a1" ? "a1-b1" : "b1-a1") : mv(s, name(s, k) === "h8" ? "h8-g8" : "g8-h8"));
    turns++;
  }
  assert.equal(s.reason, "repetition");
  assert.equal(turns, 24);   // the Kings repeat every 4 turns, the bag every 3
});

test("the AI takes the figurine that captures the King", () => {
  const s = position({ e1: "wK", a2: "wP", h8: "bK", e5: "bH", c3: "bH" }, { turn: BLACK, left: "RN" });
  const search = () => mcts(game, s, { iterations: 300, timeMs: Infinity, rng: seededRng(1) });
  assert.equal(search(), "take:R");
  game.applyMove(s, "take:R");
  game.applyMove(s, search());
  assert.equal(s.reason, "royal");
});

// Could the player to move capture the King, with any figurine they may take?
function canCaptureKing(s) {
  const king = s.royal[3 - s.turn];
  const hits = (t) => game.legalMoves(t).some((m) => m[1] === king);
  if (s.phase === "move") return hits(s);
  return game.legalMoves(s).some((take) => {
    const t = game.clone(s);
    game.applyMove(t, take);
    return hits(t);
  });
}

test("the AI's own move generator agrees with the rules", () => {
  const rng = seededRng(5);
  for (let n = 0; n < 12; n++) {
    const s = newGame(game, {});
    while (s.winner === null) {
      const want = [];
      const add = (t) => { for (const m of game.legalMoves(t)) want.push([t.figurines[t.turn], ...m].join()); };
      if (s.phase === "move") add(s);
      else {
        for (const take of game.legalMoves(s)) {
          const t = game.clone(s);
          game.applyMove(t, take);
          add(t);
        }
      }
      assert.deepEqual(turns(s).map(String).sort(), want.sort());
      const legal = game.legalMoves(s);
      game.applyMove(s, legal[Math.floor(rng() * legal.length)]);
    }
  }
});

test("the two halves of the AI's position keys are independent", () => {
  // What a Hybrid on each square adds to the 64 bits of a key. If one half
  // followed from the other, these would span only 32 dimensions.
  const key = (pieces) => { const [a, b] = positionKeys(position({ a1: "wK", h8: "bK", ...pieces })); return BigInt.asUintN(32, BigInt(a)) << 32n | BigInt.asUintN(32, BigInt(b)); };
  const none = key({}), basis = [];
  for (const { tags } of newGame(game, {}).board.cells) for (const piece of ["wH", "bH"]) {
    if (["a1", "h8"].includes(tags.name)) continue;
    let v = key({ [tags.name]: piece }) ^ none;
    for (const b of basis) if ((v ^ b) < v) v ^= b;
    if (v) basis.push(v);
  }
  assert.equal(basis.length, 64);
});

test("the AI never leaves its King to be captured when it need not", () => {
  const rng = seededRng(9);
  let left = 0;
  for (let n = 0; n < 12; n++) {
    const s = newGame(game, {});
    while (s.winner === null) {
      if (s.turn === WHITE) {   // random play against it
        const legal = game.legalMoves(s);
        game.applyMove(s, legal[Math.floor(rng() * legal.length)]);
        continue;
      }
      const before = game.clone(s);
      while (s.winner === null && s.turn === BLACK) game.applyMove(s, mcts(game, s, { iterations: 1, timeMs: Infinity, rng }));
      if (s.winner !== null || !canCaptureKing(s)) continue;
      left++;
      for (const [figurine, ...move] of turns(before)) {
        const t = game.clone(before);
        if (t.phase === "draw") game.applyMove(t, "take:" + figurine);
        game.applyMove(t, move);
        assert.ok(canCaptureKing(t), "a safe turn was passed over");
      }
    }
    assert.notEqual(s.winner, WHITE);
  }
  assert.equal(left, 0);
});

test("the AI answers a threat by taking the figurine it needs", () => {
  // The Rook line to e1 is open, and Black could take the Rook next.
  const s = position({ e1: "wK", d1: "wP", f1: "wP", d2: "wP", f2: "wP", a2: "wP", h8: "bK", e5: "bH" }, { left: "RN" });
  const { figurine } = searchTurn(s, { maxNodes: 2000, timeMs: Infinity, rng: seededRng(1) });
  assert.equal(figurine, "R");
});

test("the AI sees a King it cannot save, and makes such threats", () => {
  // White is hemmed in on h1; a Rook on the first rank cannot be answered,
  // as the Knight is all White has left to take and then all three go back.
  const s = position({ h1: "wK", g2: "wP", h2: "wP", g8: "bK", a5: "bH", b7: "bP" }, { turn: BLACK, left: "RN" });
  const best = searchTurn(s, { maxNodes: 2000, timeMs: Infinity, rng: seededRng(1) });
  assert.deepEqual([best.figurine, best.from, best.to], ["R", ...mv(s, "a5-a1")]);
  assert.ok(best.score > 900000);
});
