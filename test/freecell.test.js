import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CELLS, COLUMNS, DECK_SIZE, autoplay, canLift, canMove, dealDeck, hasMoves, maxMove, move, newGame, randomDeal,
  runStart, safeHome, targets,
} from "../games/freecell/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/freecell/game.js";

// A card from text: "QS", "10D", "AH".
const c = (t) => ({ suit: t.slice(-1), rank: { A: 1, J: 11, Q: 12, K: 13 }[t.slice(0, -1)] ?? Number(t.slice(0, -1)) });
const cards = (str) => (str ? str.split(" ").map(c) : []);
let nextId = 1000;
const ided = (str) => cards(str).map((x) => ({ id: nextId++, ...x }));
// A game with the given columns, free cells and foundation heights (S, H, C, D).
function position(columns, cells = [], homes = [0, 0, 0, 0]) {
  const s = newGame(1);
  s.columns = Array.from({ length: COLUMNS }, (_, i) => ided(columns[i] ?? ""));
  s.cells = Array.from({ length: CELLS }, (_, i) => (cells[i] ? ided(cells[i])[0] : null));
  s.homes = ["S", "H", "C", "D"].map((suit, k) =>
    Array.from({ length: homes[k] }, (_, r) => ({ id: nextId++, suit, rank: r + 1 })));
  return s;
}
const col = (i, index) => ({ pile: "col", i, index });
const text = (card) => `${{ 1: "A", 11: "J", 12: "Q", 13: "K" }[card.rank] ?? card.rank}${card.suit}`;

test("Microsoft deal 1", () => {
  const s = newGame(1);
  const rows = Array.from({ length: 7 }, (_, r) => s.columns.map((x) => x[r]).filter(Boolean).map(text).join(" "));
  assert.deepEqual(rows, [
    "JD 2D 9H JC 5D 7H 7C 5H",
    "KD KC 9S 5S AD QC KH 3H",
    "2S KS 9D QD JS AS AH 3C",
    "4C 5C 10S QH 4H AC 4D 7S",
    "3S 10D 4S 10H 8H 2C JH 7D",
    "6D 8S 8D QS 6C 3D 8C 10C",
    "6S 9C 2H 6H",
  ]);
});

test("every deal is all 52 cards, seven to the first four columns", () => {
  for (const n of [1, 617, 11982, 32000]) {
    const deck = dealDeck(n);
    assert.equal(new Set(deck.map((x) => x.id)).size, DECK_SIZE);
    assert.equal(new Set(deck.map(text)).size, DECK_SIZE);
  }
  assert.deepEqual(newGame(5).columns.map((x) => x.length), [7, 7, 7, 7, 6, 6, 6, 6]);
  const rng = seededRng(2);
  for (let k = 0; k < 200; k++) {
    const n = randomDeal(rng);
    assert.ok(n >= 1 && n <= 32000 && n !== 11982);
  }
});

test("sequences: alternating colors in falling rank, from the end of the column", () => {
  assert.equal(runStart(cards("KS 9H 8S 7D")), 1);
  assert.equal(runStart(cards("9H 8D 7S")), 1);     // two reds
  assert.equal(runStart(cards("9S 7H")), 1);        // a skipped rank
  assert.equal(runStart(cards("5C")), 0);
  const s = position(["KS 9H 8S 7D"]);
  assert.ok(canLift(s, col(0, 1)));
  assert.ok(!canLift(s, col(0, 0)));
});

test("moves: onto the other color one rank higher, to a free cell, or to a foundation", () => {
  const s = position(["9H 8S", "9S", "", "10C", "AS"], ["5D"]);
  assert.ok(!canMove(s, col(0, 1), { pile: "col", i: 0 }));
  assert.ok(canMove(s, col(0, 0), { pile: "col", i: 3 }));    // 9H 8S onto 10C
  assert.ok(!canMove(s, col(1, 0), { pile: "col", i: 3 }));   // 9S onto 10C: same color
  assert.ok(canMove(s, col(0, 1), { pile: "cell", i: 1 }));
  assert.ok(!canMove(s, col(0, 1), { pile: "cell", i: 0 }));  // taken
  assert.ok(!canMove(s, col(0, 0), { pile: "cell", i: 1 }));  // two cards
  assert.ok(canMove(s, col(4, 0), { pile: "home", i: 0 }));   // AS
  assert.ok(!canMove(s, col(4, 0), { pile: "home", i: 1 }));  // not its suit
  assert.ok(!canMove(s, { pile: "cell", i: 0 }, { pile: "home", i: 3 }));  // 5D on nothing
});

test("how many cards move together: free cells plus one, doubled for each empty column", () => {
  const s = position(["KS", "KS", "KS", "KS", "KS", "KS", "KS", "KS"], ["2S", "2S", "2S", "2S"]);
  assert.equal(maxMove(s), 1);
  s.cells[0] = s.cells[1] = null;
  assert.equal(maxMove(s), 3);
  s.columns[7] = [];
  assert.equal(maxMove(s), 6);
  assert.equal(maxMove(s, true), 3);
  s.columns[6] = [];
  assert.equal(maxMove(s), 12);

  // Four cards onto the JD: not with one free cell, but with three.
  const t = position(["10S 9H 8C 7D", "JD", "KC", "KC", "KC", "KC", "KC", "KC"], ["2S", "2S", "2S"]);
  assert.ok(!canMove(t, col(0, 0), { pile: "col", i: 1 }));
  t.cells[0] = t.cells[1] = null;
  assert.ok(canMove(t, col(0, 0), { pile: "col", i: 1 }));
});

test("targets: foundation, then onto a card, then a free cell before an empty column", () => {
  const s = position(["5H", "6S", "", "6C"], [], [0, 4, 0, 0]);
  assert.deepEqual(targets(s, col(0, 0)), [
    { pile: "home", i: 1 }, { pile: "col", i: 1 }, { pile: "col", i: 3 }, { pile: "cell", i: 0 },
  ]);
  const t = position(["KS 4H", "", "9D"], ["5C"]);
  assert.deepEqual(targets(t, col(0, 1)), [{ pile: "cell", i: 1 }, { pile: "col", i: 1 }]);
  // A free cell's card never goes to another free cell, and a whole column
  // never to an empty one.
  assert.deepEqual(targets(t, { pile: "cell", i: 0 }), [{ pile: "col", i: 1 }]);
  assert.deepEqual(targets(t, col(2, 0)), [{ pile: "cell", i: 1 }]);
});

test("safe cards go to the foundations by themselves", () => {
  const s = position(["KS 2H", "KS 3S", "KS AH", "KS 3H"], [], [2, 0, 1, 2]);
  assert.ok(!safeHome(s, c("2H")));    // the Ace isn't up yet
  const moved = autoplay(s);
  // AH, 2H, then 3S (both red 2s up) and 3H (black 2s up); 3H needs 2C up.
  assert.deepEqual(moved.map(text), ["AH", "2H", "3S"]);
  assert.equal(s.columns[3].length, 2);
});

test("a move counts once, plays safe cards home and wins with the last", () => {
  const s = position(["KH", "QH", "KC", "KD", "KS"], [], [12, 11, 12, 12]);
  const moved = move(s, col(1, 0), { pile: "cell", i: 0 });
  assert.equal(s.moves, 1);
  assert.equal(moved.length, 5);
  assert.ok(s.won);
  assert.throws(() => move(s, col(0, 0), { pile: "cell", i: 0 }));
});

test("no moves left", () => {
  const s = position(["KS QS", "KS QS", "KS QS", "KS QS", "KS QS", "KS QS", "KS QS", "KS QS"],
    ["2H", "2H", "2H", "2H"]);
  assert.ok(!hasMoves(s));
  s.cells[0] = null;
  assert.ok(hasMoves(s));
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
