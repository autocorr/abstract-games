import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS, DECK_SIZE, RUNS, canDeal, canLift, canMove, deal, deals, fullDeck, move, newGame, runStart, targets,
} from "../games/spider/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/spider/game.js";

// A card from text: "QS", "10D", "AH"; face up unless it starts with "_".
const c = (t) => {
  const up = !t.startsWith("_");
  const x = up ? t : t.slice(1);
  return { suit: x.slice(-1), rank: { A: 1, J: 11, Q: 12, K: 13 }[x.slice(0, -1)] ?? Number(x.slice(0, -1)), up };
};
const col = (str) => (str ? str.split(" ").map(c) : []);
let nextId = 1000;
// A game with the given columns (ten strings) and stock (its next card last).
function position(columns, stock = "") {
  const s = newGame(seededRng(1));
  s.columns = columns.map((str) => col(str).map((x) => ({ id: nextId++, ...x })));
  s.stock = col(stock).map((x) => ({ id: nextId++, ...x, up: false }));
  return s;
}
const pad = (...cols) => [...cols, ...Array(COLUMNS - cols.length).fill("KC")];

test("the deck: 104 cards, eight runs in one, two or four suits", () => {
  for (const suits of [1, 2, 4]) {
    const deck = fullDeck(suits);
    assert.equal(deck.length, DECK_SIZE);
    assert.equal(new Set(deck.map((x) => x.suit)).size, suits);
    assert.equal(new Set(deck.map((x) => x.id)).size, DECK_SIZE);
    for (let rank = 1; rank <= 13; rank++) assert.equal(deck.filter((x) => x.rank === rank).length, RUNS);
  }
});

test("a new game deals 54 cards, six to the first four columns, the last of each face up", () => {
  const s = newGame(seededRng(3), { suits: 4 });
  assert.deepEqual(s.columns.map((x) => x.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
  for (const x of s.columns) assert.deepEqual(x.map((y) => y.up), x.map((_, i) => i === x.length - 1));
  assert.equal(s.stock.length, 50);
  assert.equal(deals(s), 5);
  assert.ok(s.stock.every((x) => !x.up));
});

test("runs: one suit in falling rank, face up, from the end of the column", () => {
  assert.equal(runStart(col("_KS 9S 8S 7S")), 1);
  assert.equal(runStart(col("_8S 7S 6H 5H")), 2);    // mixed suits
  assert.equal(runStart(col("9S 7S")), 1);           // a skipped rank
  assert.equal(runStart(col("_6S 5S")), 1);          // face down
  const s = position(pad("_KS 9S 8S 7S"));
  assert.ok(canLift(s, 0, 1));
  assert.ok(canLift(s, 0, 3));
  assert.ok(!canLift(s, 0, 0));
});

test("moves: onto one rank higher in any suit, or to an empty column", () => {
  const s = position(pad("_KS 9S 8S", "10H", "", "9H", "8D"));
  assert.ok(canMove(s, 0, 1, 1));    // 9S 8S onto 10H
  assert.ok(canMove(s, 0, 2, 3));    // 8S onto 9H
  assert.ok(!canMove(s, 0, 1, 3));   // 9S onto 9H
  assert.ok(canMove(s, 0, 1, 2));    // to the empty column
  assert.ok(!canMove(s, 3, 0, 4));   // 9H onto 8D: down, not up
  assert.ok(!canMove(s, 0, 0, 1));   // face down
});

test("targets: same suit first, then any suit, then empty columns", () => {
  const s = position(pad("_KS 8S", "9H", "", "9S", "QD"));
  assert.deepEqual(targets(s, 0, 1), [3, 1, 2]);
  // A whole column never moves to an empty one.
  const t = position(pad("8S", "", "9H"));
  assert.deepEqual(targets(t, 0, 0), [2]);
});

test("moving turns up the card left at the end", () => {
  const s = position(pad("_KS _4D 8S", "9H"));
  assert.equal(move(s, 0, 2, 1), false);
  assert.deepEqual(s.columns[0].map((x) => x.up), [false, true]);
  assert.deepEqual(s.columns[1].map((x) => x.rank), [9, 8]);
  assert.equal(s.moves, 1);
  assert.throws(() => move(s, 1, 0, 0));   // 9H onto 4D
});

test("a whole run from King to Ace is taken off and the game is won with the eighth", () => {
  const run = "KS QS JS 10S 9S 8S 7S 6S 5S 4S 3S 2S";
  const s = position(pad(`_5D ${run}`, "AS"));
  s.done = ["S", "S", "S", "S", "S", "S"];
  assert.equal(move(s, 1, 0, 0), true);
  assert.equal(s.done.length, 7);
  assert.deepEqual(s.columns[0].map((x) => [x.rank, x.up]), [[5, true]]);
  assert.ok(!s.won);
  const t = position(pad(run, "AS"));
  t.done = Array(7).fill("S");
  move(t, 1, 0, 0);
  assert.ok(t.won);
});

test("a run of mixed suits is not taken off", () => {
  const s = position(pad("KS QS JS 10S 9S 8S 7S 6S 5S 4S 3S 2H", "AH"));
  assert.equal(move(s, 1, 0, 0), false);
  assert.equal(s.columns[0].length, 13);
});

test("dealing: one card face up onto each column, never onto an empty column", () => {
  const s = newGame(seededRng(5));
  const before = s.columns.map((x) => x.length);
  assert.ok(canDeal(s));
  deal(s);
  assert.deepEqual(s.columns.map((x) => x.length), before.map((n) => n + 1));
  assert.ok(s.columns.every((x) => x[x.length - 1].up));
  assert.equal(s.stock.length, 40);
  const t = position(pad("", "5S"), "1S 2S 3S 4S 5S 6S 7S 8S 9S 10S");
  assert.ok(!canDeal(t));
  assert.throws(() => deal(t));
  const u = position(pad("5S"));
  assert.ok(!canDeal(u));    // the stock is empty
});

test("a deal that completes a run takes it off", () => {
  const cols = pad("KS QS JS 10S 9S 8S 7S 6S 5S 4S 3S 2S");
  const s = position(cols, "5C 5C 5C 5C 5C 5C 5C 5C 5C AS");
  assert.deepEqual(deal(s), [0]);
  assert.equal(s.columns[0].length, 0);
  assert.deepEqual(s.done, ["S"]);
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
