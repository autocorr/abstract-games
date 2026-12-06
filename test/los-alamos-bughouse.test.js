import { test } from "node:test";
import assert from "node:assert/strict";
import game, { LEFT, RIGHT } from "../games/los-alamos-bughouse/game.js";
import { newGame } from "../common/engine.js";
import { pieceCode, dropSlot, handCount, WHITE, BLACK } from "../common/chess/rules.js";
import { describeMove } from "../common/log.js";

const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const type = (s, key) => s.board.chess.byKey[key];
const text = (s, move) => describeMove(game, game.clone(s), move, null);
const names = (s) => game.legalMoves(s).map((m) => text(s, m)).sort();
const byText = (s, t) => {
  const m = game.legalMoves(s).find((x) => text(s, x) === t);
  assert.ok(m, `${t} is legal`);
  return m;
};
const play = (s, ...ts) => { for (const t of ts) game.applyMove(s, byText(s, t)); };

// A custom position: pieces by square name ("wRK" a White King on the
// right board's types), hands as { [player]: { RN: 1 } }.
function position(pieces, { turn = WHITE, hands = {} } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  s.kings = [[-1, -1, -1], [-1, -1, -1]];
  for (const [at, code] of Object.entries(pieces)) {
    const player = code[0] === "w" ? WHITE : BLACK, key = code.slice(1);
    const id = sq(s.board, at);
    s.cells[id] = pieceCode(type(s, key), player);
    if (key.endsWith("K")) s.kings[key[0] === "L" ? LEFT : RIGHT][player] = id;
  }
  for (const [player, hand] of Object.entries(hands)) {
    for (const [key, n] of Object.entries(hand)) s.hand[(player - 1) * s.board.chess.types.length + type(s, key)] = n;
  }
  s.turn = turn;
  return game.refresh(s);
}

test("the boards are mirror images, White at the bottom of both", () => {
  const s = newGame(game, {});
  const at = (n) => {
    const x = s.cells[sq(s.board, n)];
    return x ? s.board.chess.types[x >> 1].key + (x & 1 ? "b" : "w") : null;
  };
  assert.equal(at("d1"), "RKw");
  assert.equal(at("c1"), "RQw");
  assert.equal(at("D1"), "LKw");
  assert.equal(at("C1"), "LQw");
  assert.equal(at("D6"), "LKb");
  // The left board's D1 is third from the left; the right's d1 fourth.
  const x = (n) => s.board.cells[sq(s.board, n)].x;
  assert.ok(x("F1") < x("D1") && x("D1") < x("A1") && x("A1") < x("a1"));
  // No double steps; both boards open to White.
  assert.deepEqual(names(s).filter((m) => !m.startsWith("N")), ["A3", "B3", "C3", "D3", "E3", "F3", "a3", "b3", "c3", "d3", "e3", "f3"]);
});

test("no move crosses the gap between the boards", () => {
  const s = position({ A3: "wLR", D1: "wLK", d6: "bRK", d1: "wRK", D6: "bLK", B4: "wLN", A5: "wLQ" });
  for (const [from, to] of game.legalMoves(s)) assert.equal(s.board.side[from], s.board.side[to]);
});

test("a capture goes to the capturer's hand for the other board", () => {
  const s = newGame(game, {});
  play(s, "e3", "d4", "exd4");
  assert.equal(handCount(s, WHITE, type(s, "LP")), 1);
  assert.equal(handCount(s, WHITE, type(s, "RP")), 0);
  play(s, "D4");
  const drops = names(s).filter((m) => m.includes("@"));
  assert.ok(drops.length > 0 && drops.every((m) => /^P@[A-F][2-5]$/.test(m)), drops.join(" "));
});

test("a promoted piece goes back to hand as a Pawn", () => {
  const s = position({ e5: "wRP", f6: "bRN", a1: "wRK", a6: "bRK", F1: "wLK", F6: "bLK" });
  play(s, "exf6");
  game.applyMove(s, "promote:RPQ");
  assert.equal(handCount(s, WHITE, type(s, "LN")), 1);
  // Black captures the new Queen.
  const t = position({ f6: "wRPQ", e6: "bRK", a1: "wRK", F1: "wLK", F6: "bLK" }, { turn: BLACK });
  play(t, "Kxf6");
  assert.equal(handCount(t, BLACK, type(t, "LP")), 1);
  assert.equal(handCount(t, BLACK, type(t, "LQ")), 0);
});

test("in check on one board, you must answer it there", () => {
  const s = position({ a1: "wRK", a6: "bRR", f6: "bRK", F1: "wLK", F6: "bLK", B2: "wLR" });
  const moves = game.legalMoves(s);
  assert.ok(moves.length > 0);
  assert.ok(moves.every((m) => s.board.side[m[0]] === RIGHT));
  assert.match(game.turnHint(s, null), /Check!/);
});

test("a drop may checkmate, and checkmating either King wins", () => {
  // Black's King on the left board is boxed in by its own Knights.
  const s = position({
    a1: "wRK", c6: "bRK", A1: "wLK", F6: "bLK", E6: "bLN", E5: "bLN", F5: "bLN",
  }, { hands: { [WHITE]: { LN: 1 } } });
  // N@E4 checks F6, and nothing can take it.
  play(s, "N@E4#");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "checkmate");
});

test("Pawns are not dropped on the first or last rank", () => {
  const s = position({ a1: "wRK", f6: "bRK", F1: "wLK", F6: "bLK" }, { hands: { [WHITE]: { RP: 1 } } });
  const drops = names(s).filter((m) => m.startsWith("P@"));
  assert.equal(drops.length, 4 * 6);
  assert.ok(drops.every((m) => /^P@[a-f][2-5][+#]?$/.test(m)), drops.join(" "));
});

test("the AI answers with a legal move", async () => {
  const { mcts } = await import("../common/ai/mcts.js");
  const s = newGame(game, {});
  play(s, "e3", "d4", "exd4");
  const move = mcts(game, s, { timeMs: 300 });
  assert.ok(game.legalMoves(s).some((m) => String(m) === String(move)));
});

test("drops are played from a pocket cell beside the board", () => {
  const s = newGame(game, {});
  play(s, "e3", "d4", "exd4", "D4");
  const drop = byText(s, "P@C4");
  const tags = s.board.cells[drop[0]].tags;
  assert.ok(drop[0] < s.board.size && tags.pocket);
  assert.deepEqual(tags.pocket, { side: LEFT, player: WHITE, key: "P" });
  game.applyMove(s, drop);
  assert.equal(handCount(s, WHITE, type(s, "LP")), 0);
  // The pocket shows the piece faded when empty.
  const pocket = game.piecesOf(s).find((p) => p.id === drop[0]);
  assert.equal(pocket.opacity, 0.25);
});

test("50 moves each without a capture or Pawn move on either board draw", () => {
  const s = position({ a1: "wRK", f6: "bRK", A1: "wLK", F6: "bLK" });
  s.clock = 98;
  play(s, "Kb1");
  assert.equal(game.outcome(s), null);
  // A Pawn move on the other board would have reset it; a King move doesn't.
  play(s, "KE6");
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "fifty");
  const t = position({ a1: "wRK", f6: "bRK", A1: "wLK", F6: "bLK", B2: "wLP" });
  t.clock = 98;
  play(t, "B3");
  assert.equal(t.clock, 0);
});

test("threefold repetition draws", () => {
  const s = position({ a1: "wRK", f6: "bRK", A1: "wLK", F6: "bLK" });
  const dance = ["Kb1", "Kf5", "Ka1", "Kf6"];
  for (let i = 0; i < 7; i++) play(s, dance[i % 4]);
  assert.equal(game.outcome(s), null);
  play(s, dance[3]);
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.equal(s.reason, "repetition");
});

test("the stacked layout arranges the same cells, boards one above the other", () => {
  const board = game.createBoard({});
  const [wide, tall] = game.layouts(board);
  assert.equal(wide, board);
  const at = (b, n) => b.cells[sq(board, n)];
  assert.ok(at(wide, "a1").x > at(wide, "A1").x && at(wide, "a1").y === at(wide, "A1").y);
  assert.ok(at(tall, "a1").y > at(tall, "A1").y + 5 && at(tall, "a1").x === at(tall, "F1").x);
  assert.equal(tall.parts.length, 6);   // two boards, four hands
});
