import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/fano330-r-morris/game.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, CIRCLE, TRIANGLE, LINES, NEIGHBOURS, code, slotOf, sameLine, positionKey } = internals;
const WC = code(WHITE, CIRCLE), WT = code(WHITE, TRIANGLE), BC = code(BLACK, CIRCLE), BT = code(BLACK, TRIANGLE);
const sp = (n) => n - 1;   // a published space number as an id

// A movement-phase position: stacks by published number, [lower, upper?].
function position(stacks, turn = WHITE) {
  const s = newGame(game, {});
  s.hand.fill(0);
  for (const [n, [lower, upper = 0]] of Object.entries(stacks)) {
    s.lower[sp(+n)] = lower;
    s.upper[sp(+n)] = upper;
  }
  s.turn = turn;
  return s;
}

test("the Fano plane: seven lines of three, three lines through each space, two lines meet once", () => {
  assert.equal(LINES.length, 7);
  for (let id = 0; id < 7; id++) assert.equal(LINES.filter((l) => l.includes(id)).length, 3);
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    assert.equal(LINES.filter((l) => l.includes(a) && l.includes(b)).length, 1);
  }
});

test("adjacency: next along a straight line, all three round the circle", () => {
  const nb = (n) => NEIGHBOURS[sp(n)].map((id) => id + 1);
  assert.deepEqual(nb(7), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(nb(5), [1, 2, 7], "a corner: two midpoints and the centre");
  assert.deepEqual(nb(2), [1, 3, 4, 5, 7], "a midpoint: both corners, the centre, the circle");
  assert.ok(!nb(5).includes(3), "the ends of a side are not adjacent");
});

test("placement: any space, stacking on a different piece, never on a same one", () => {
  const s = newGame(game, {});
  assert.equal(game.legalMoves(s).length, 14, "two shapes on seven spaces");
  game.applyMove(s, [slotOf(WC), sp(7)]);
  game.applyMove(s, [slotOf(BC), sp(7)]);   // black circle on the white circle
  assert.equal(s.lower[sp(7)], WC);
  assert.equal(s.upper[sp(7)], BC);
  // A full stack takes no more pieces.
  assert.ok(!game.legalMoves(s).some(([, to]) => to === sp(7)));
  game.applyMove(s, [slotOf(WC), sp(1)]);
  // Black may put its other circle on a white circle.
  assert.ok(game.legalMoves(s).some(([slot, to]) => slot === slotOf(BC) && to === sp(1)));
  game.applyMove(s, [slotOf(BT), sp(2)]);
  // White's circles are both placed; its triangle may go on 1 (a white circle).
  const moves = game.legalMoves(s);
  assert.ok(moves.every(([slot]) => slot === slotOf(WT)));
  assert.ok(moves.some(([, to]) => to === sp(1)));
});

test("two identical pieces never stack", () => {
  const s = newGame(game, {});
  game.applyMove(s, [slotOf(WC), sp(3)]);
  game.applyMove(s, [slotOf(BT), sp(6)]);
  assert.ok(!game.legalMoves(s).some(([slot, to]) => slot === slotOf(WC) && to === sp(3)));
  assert.ok(game.legalMoves(s).some(([slot, to]) => slot === slotOf(WT) && to === sp(3)));
});

test("you lose by finishing three of a color or of a shape on a line", () => {
  // White completes the circle 1-2-4 in white.
  const s = position({ 1: [WC], 2: [WT, WC], 3: [BT, BC], 6: [BC], 7: [BT] }, WHITE);
  assert.equal(sameLine(s), -1);
  s.hand[WT] = 1;
  game.applyMove(s, [slotOf(WT), sp(4)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
  assert.equal(sameLine(s), 0);
  assert.match(game.outcomeLines(s)[0], /White left three white pieces on the circle/);
});

test("only the top piece counts, and moving it uncovers the one below", () => {
  const s = position({ 1: [WT], 2: [BC], 4: [BC, BT], 5: [WC], 6: [BT], 7: [WT, WC] }, BLACK);
  assert.equal(sameLine(s), -1);
  // Black moves the triangle off 4 onto 2, uncovering a circle: 4-7-5 is
  // now all circles.
  game.applyMove(s, [sp(4), sp(2)]);
  assert.equal(s.lower[sp(4)], BC);
  assert.equal(s.upper[sp(2)], BT);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(LINES[s.line].map((id) => id + 1), [4, 7, 5]);
});

test("you lose if you cannot move", () => {
  // White covers the last black piece on top.
  const s = position({ 3: [BC, WT], 4: [WC], 5: [BT, WT], 6: [BC, WC], 7: [BT] }, WHITE);
  game.applyMove(s, [sp(4), sp(7)]);
  assert.equal(sameLine(s), -1);
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.match(game.outcomeLines(s)[0], /Black cannot move/);
});

test("the rulebook's figure 2: placement can leave White with no move", () => {
  // Black's last piece covers White's last uncovered one: White starts the
  // movement phase with no piece on top.
  const s = position({ 6: [WC, BC], 4: [WT, BC], 1: [WT, BT], 7: [WC] }, BLACK);
  s.hand[BT] = 1;
  assert.equal(sameLine(s), -1);
  game.applyMove(s, [slotOf(BT), sp(7)]);
  assert.equal(sameLine(s), -1);
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("a position occurring a third time is a draw", () => {
  const s = position({ 1: [WT], 2: [BT], 3: [WT, WC], 4: [WC, BC], 5: [BC], 6: [BT] }, BLACK);
  s.seen.set(positionKey(s), 1);
  const cycle = [[5, 2], [1, 6], [2, 5], [6, 1]];
  // Back to the start once: the second time, play goes on.
  for (const [a, b] of [...cycle, ...cycle.slice(0, 3)]) {
    game.applyMove(s, [sp(a), sp(b)]);
    assert.equal(game.outcome(s), null);
  }
  game.applyMove(s, [sp(6), sp(1)]);
  assert.deepEqual(game.outcome(s), { winner: 0 });
  assert.match(game.outcomeLines(s)[0], /three times/);
});

test("log text", () => {
  const s = newGame(game, {});
  assert.equal(describeMove(game, s, [slotOf(WT), sp(7)]), "△7");
  const t = position({ 1: [WC], 2: [BT], 3: [WT], 5: [BC], 6: [WC, BT], 7: [BC, WT] }, WHITE);
  assert.equal(describeMove(game, t, [sp(7), sp(4)]), "△7–4");
});
