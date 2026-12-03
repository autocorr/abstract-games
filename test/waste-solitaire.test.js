import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECK_SIZE, canDraw, canPlay, cardsLeft, dealDeck, draw, fits, isFree, isOver, isWon, newGame, play, playable,
} from "../common/cards/waste.js";

// A card from text: "QS", "10D", "AH".
const c = (t) => ({ suit: t.slice(-1), rank: { A: 1, J: 11, Q: 12, K: 13 }[t.slice(0, -1)] ?? Number(t.slice(0, -1)) });
const deck = (str) => str.split(" ").map(c);

// A small layout: slot 0 covered by slots 1 and 2, slot 1 by 3.
const slots = [
  { x: 0.5, y: 0, coveredBy: [1, 2] },
  { x: 0, y: 0.5, coveredBy: [3] },
  { x: 1, y: 0.5, coveredBy: [] },
  { x: 0, y: 1, coveredBy: [] },
];
const golfish = { slots, kings: "block", hidden: false };
const peaksish = { slots, kings: "wrap", hidden: true };

test("a deal: 52 different cards, the same for the same number", () => {
  const d = dealDeck(7);
  assert.equal(d.length, DECK_SIZE);
  assert.equal(new Set(d.map((x) => `${x.rank}${x.suit}`)).size, DECK_SIZE);
  assert.deepEqual(dealDeck(7), d);
  assert.notDeepEqual(dealDeck(8), d);
});

test("dealing: the layout, then the waste, then the stock with its next card last", () => {
  const s = newGame(golfish, 1, { deck: deck("2S 3S 4S 5S 6S 7S 8S") });
  assert.deepEqual(s.layout.map((x) => x.rank), [2, 3, 4, 5]);
  assert.deepEqual(s.waste.map((x) => x.rank), [6]);
  assert.deepEqual(s.stock.map((x) => x.rank), [8, 7]);
  assert.ok(s.up.every(Boolean));
  const full = newGame(golfish, 3);
  assert.equal(full.layout.length + full.waste.length + full.stock.length, DECK_SIZE);
});

test("hidden layouts deal covered cards face down", () => {
  const s = newGame(peaksish, 1, { deck: deck("2S 3S 4S 5S 6S") });
  assert.deepEqual(s.up, [false, false, true, true]);
});

test("ranks fit one apart; wrap joins King and Ace; a King may block", () => {
  assert.ok(fits(golfish, 5, 4) && fits(golfish, 5, 6));
  assert.ok(!fits(golfish, 5, 5) && !fits(golfish, 5, 7));
  assert.ok(!fits(golfish, 1, 13) && !fits(golfish, 13, 1));
  assert.ok(!fits(golfish, 13, 12), "nothing goes on a King in Golf");
  assert.ok(fits(golfish, 12, 13) && fits(golfish, 1, 2) && fits(golfish, 2, 1));
  assert.ok(fits(peaksish, 13, 1) && fits(peaksish, 1, 13) && fits(peaksish, 13, 12));
  const queen = { ...golfish, kings: "queen" };
  assert.ok(fits(queen, 13, 12) && !fits(queen, 13, 1) && !fits(queen, 1, 13));
});

test("only uncovered cards are free", () => {
  const s = newGame(golfish, 1, { deck: deck("2S 3S 4S 5S 6S") });
  assert.deepEqual([0, 1, 2, 3].map((i) => isFree(golfish, s, i)), [false, false, true, true]);
  assert.deepEqual(playable(golfish, s), [3]);   // 5 on 6; 4 is free but two apart
});

test("playing uncovers cards and turns them face up", () => {
  // Layout 7 8 6 5 over a waste of 4: play the 5, then the 6.
  const s = newGame(peaksish, 1, { deck: deck("7S 8S 6S 5S 4S 9S") });
  play(peaksish, s, 3);
  assert.ok(s.up[1], "the 8 is uncovered");
  assert.ok(!s.up[0]);
  play(peaksish, s, 2);
  assert.ok(isFree(peaksish, s, 1) && !isFree(peaksish, s, 0));
  assert.ok(!canPlay(peaksish, s, 1), "8 is two from 6");
  assert.throws(() => play(peaksish, s, 1));
  assert.equal(cardsLeft(s), 2);
});

test("drawing turns the next stock card onto the waste; the game ends when stuck", () => {
  const s = newGame(golfish, 1, { deck: deck("KS QS 10S 9S 5S 8S") });
  assert.ok(!isOver(golfish, s));
  assert.ok(canDraw(golfish, s));
  draw(golfish, s);
  assert.equal(s.waste.at(-1).rank, 8);
  assert.ok(!canDraw(golfish, s));
  play(golfish, s, 3);   // 9 on 8
  play(golfish, s, 2);   // 10 on 9
  assert.ok(isFree(golfish, s, 1) && !canPlay(golfish, s, 1), "a Queen is two from a 10");
  assert.ok(isOver(golfish, s) && !isWon(s));
  assert.equal(cardsLeft(s), 2);
});

test("the game is won once the layout is clear, stock or no stock", () => {
  const s = newGame(golfish, 1, { deck: deck("AS 3S 2S 4S 5S 9S") });
  for (const i of [3, 1, 2, 0]) play(golfish, s, i);
  assert.ok(isWon(s) && isOver(golfish, s));
  assert.ok(!canDraw(golfish, s), "no drawing after a win");
});
