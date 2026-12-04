import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CELLS, COLUMNS, DECK_SIZE, HOMES, autoplay, canCollect, canLift, canMove, cardName, cardsAt, collect, collectCell,
  collected, dealDeck, fitsOn, hasMoves, homeFor, makeDeck, move, newGame, randomDeal, runStart, safeHome, targets,
} from "../games/shenzhen-solitaire/rules.js";
import { solve } from "../games/shenzhen-solitaire/solver.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/shenzhen-solitaire/game.js";

// A card from text: "5D" (5 of Dots), "3B", "9C", "R1"-"R3" (Dragons), "F".
const c = (t) => (t === "F" ? { suit: "F", n: 1 } : t[0] === "R" ? { suit: "R", n: Number(t[1]) } : { suit: t[1], n: Number(t[0]) });
let nextId = 1000;
const ided = (str) => (str ? str.split(" ").map((t) => ({ id: nextId++, ...c(t) })) : []);
// A game with the given columns and free cells (as text, "R1 R1 R1 R1" for
// collected Dragons) and foundation heights by suit, the Flower in its place
// unless `flower` is false.
function position(columns, cells = [], homes = {}, { flower = true } = {}) {
  const s = newGame(1);
  s.columns = Array.from({ length: COLUMNS }, (_, i) => ided(columns[i] ?? ""));
  s.cells = Array.from({ length: CELLS }, (_, i) => ided(cells[i] ?? ""));
  s.homes = Array.from({ length: HOMES }, () => []);
  Object.entries(homes).forEach(([suit, height], k) => {
    s.homes[k] = Array.from({ length: height }, (_, r) => ({ id: nextId++, suit, n: r + 1 }));
  });
  s.flower = flower ? ided("F") : [];
  s.won = false;
  return s;
}
const col = (i, index) => ({ pile: "col", i, index });
const text = (card) => (card.suit === "F" ? "F" : card.suit === "R" ? `R${card.n}` : `${card.n}${card.suit}`);

// Play the solver's moves through the rules; a move home names no foundation.
function replay(s, moves) {
  for (const m of moves) {
    if (m.collect) collect(s, m.collect);
    else move(s, m.from, m.to.pile === "home" ? { pile: "home", i: homeFor(s, cardsAt(s, m.from)[0]) } : m.to);
  }
  return s;
}

test("the deck: 1-9 of three suits, four Dragons of each color and the Flower", () => {
  const deck = makeDeck();
  assert.equal(deck.length, DECK_SIZE);
  assert.equal(DECK_SIZE, 40);
  assert.equal(new Set(deck.map((x) => x.id)).size, 40);
  const counts = {};
  for (const card of deck) counts[text(card)] = (counts[text(card)] ?? 0) + 1;
  assert.equal(counts.R1, 4);
  assert.equal(counts.R2, 4);
  assert.equal(counts.R3, 4);
  assert.equal(counts.F, 1);
  assert.equal(counts["9C"], 1);
  assert.equal(Object.keys(counts).length, 27 + 3 + 1);
  assert.equal(cardName(c("5D")), "5 of Dots");
  assert.equal(cardName(c("R3")), "White Dragon");
  assert.equal(cardName(c("F")), "Flower");
});

test("a deal: five cards to each column, the same for the same number", () => {
  assert.deepEqual(dealDeck(7).map(text), dealDeck(7).map(text));
  assert.notDeepEqual(dealDeck(7).map(text), dealDeck(8).map(text));
  const deck = [...ided("F 1D"), ...makeDeck().filter((x) => x.suit !== "F" && !(x.suit === "D" && x.n === 1))];
  const s = newGame(3, { deck });
  // Dealt first, the Flower and the 1 of Dots lie deepest, under four cards each.
  assert.deepEqual(s.columns.map((x) => x.length), Array(COLUMNS).fill(5));
  assert.equal(s.flower.length, 0);
  // Dealt last, they go home at once.
  const s2 = newGame(3, { deck: [...deck.slice(2), ...deck.slice(0, 2)] });
  assert.equal(s2.flower.length, 1);
  assert.equal(s2.homes.flat().length, 1);
  assert.equal(s2.columns.flat().length, 38);
});

test("sequences: falling numbers, each of a different suit from the card under it", () => {
  assert.ok(fitsOn(c("4B"), c("5D")));
  assert.ok(!fitsOn(c("4D"), c("5D")));       // the same suit
  assert.ok(!fitsOn(c("3B"), c("5D")));       // a skipped number
  assert.ok(!fitsOn(c("R1"), c("5D")));       // nothing goes on or under a Dragon
  assert.ok(!fitsOn(c("4B"), c("R1")));
  assert.equal(runStart(ided("9C 5D 4B 3D")), 1);   // Dots, Bamboo, Dots may alternate
  assert.equal(runStart(ided("6C 5D 4B 3C")), 0);   // or use all three suits
  assert.equal(runStart(ided("R1 5D")), 1);
  const s = position(["9C 5D 4B 3D"]);
  assert.ok(canLift(s, col(0, 1)));
  assert.ok(!canLift(s, col(0, 0)));
});

test("moves: onto a card, to an empty column, to a free cell, any number of cards", () => {
  const s = position(["7B 6D 5B 4D 3B 2D", "7C", "R1", "1C"], ["2B", "", ""], { B: 1 });
  // A long run moves onto a fitting card regardless of free cells.
  assert.ok(canMove(s, col(0, 1), { pile: "col", i: 1 }));
  assert.ok(canMove(s, col(0, 1), { pile: "col", i: 4 }));   // an empty column
  assert.ok(!canMove(s, col(0, 1), { pile: "col", i: 2 }));  // not onto a Dragon
  assert.ok(!canMove(s, col(2, 0), { pile: "col", i: 1 }));  // a Dragon onto nothing
  assert.ok(canMove(s, col(2, 0), { pile: "col", i: 4 }));
  assert.ok(canMove(s, col(2, 0), { pile: "cell", i: 1 }));
  assert.ok(!canMove(s, col(2, 0), { pile: "cell", i: 0 }));  // a full free cell
  assert.ok(!canMove(s, col(0, 4), { pile: "cell", i: 1 }));  // one card only
  // A free cell's card: home or onto a card.
  assert.ok(canMove(s, { pile: "cell", i: 0 }, { pile: "home", i: 0 }));
  assert.ok(canMove(s, { pile: "cell", i: 0 }, { pile: "col", i: 4 }));
  // A 1 goes to an empty foundation.
  assert.ok(canMove(s, col(3, 0), { pile: "home", i: 1 }));
  assert.ok(!canMove(s, col(3, 0), { pile: "home", i: 0 }));
  move(s, col(0, 1), { pile: "col", i: 1 }, { auto: false });
  assert.deepEqual(s.columns[1].map(text), ["7C", "6D", "5B", "4D", "3B", "2D"]);
  assert.equal(s.moves, 1);
  assert.throws(() => move(s, col(2, 0), { pile: "col", i: 1 }));
});

test("targets: the best place first, then the others", () => {
  const s = position(["5C", "9B 4D", "5B", "", "9C"], ["", "", ""], { D: 3 });
  // The 4 of Dots: home first, then onto either 5, then a free cell, then an empty column.
  assert.deepEqual(targets(s, col(1, 1)), [
    { pile: "home", i: 0 }, { pile: "col", i: 2 }, { pile: "col", i: 0 },
    { pile: "cell", i: 0 }, { pile: "col", i: 3 },
  ]);
  // A whole column does not move to an empty one.
  assert.ok(!targets(s, col(4, 0)).some((t) => t.pile === "col" && t.i === 3));
});

test("Dragons: collected once all four are free, into a free cell holding one or an empty one", () => {
  const s = position(["R1", "R1 5D", "R1", "6C"], ["5B", "R1", ""]);
  assert.ok(!canCollect(s, 1));                  // one lies under the 5 of Dots
  move(s, col(1, 1), { pile: "col", i: 3 }, { auto: false });
  assert.ok(canCollect(s, 1));
  assert.equal(collectCell(s, 1), 1);           // the cell that holds one
  collect(s, 1);
  assert.equal(s.cells[1].length, 4);
  assert.ok(collected(s, 1));
  assert.ok(!canLift(s, { pile: "cell", i: 1 }));
  assert.deepEqual(s.columns.slice(0, 3).map((x) => x.length), [0, 0, 0]);
  // With no free cell to take them, they cannot be collected.
  const full = position(["R2", "R2", "R2", "R2"], ["5B", "6B", "7B"]);
  assert.ok(!canCollect(full, 2));
  assert.throws(() => collect(full, 2));
  full.cells[2] = [];
  assert.equal(collectCell(full, 2), 2);
  assert.ok(canCollect(full, 2));
});

test("autoplay: the Flower, 1s and 2s at once, higher cards once no card can want them", () => {
  // The 3 of Dots waits while the 1 of Bamboo is out: the 2 of Bamboo might want to go on it.
  const s = position(["3D", "1B", "R1"], [], { D: 2, C: 2 });
  assert.ok(!safeHome(s, s.columns[0][0]));
  assert.ok(safeHome(s, s.columns[1][0]));
  // Once the 1 of Bamboo goes home, so does the 3.
  assert.deepEqual(autoplay(s).map(text), ["1B", "3D"]);
  // The Flower always goes to its place, from anywhere it is free.
  const f = position(["F", "4C"], [], {}, { flower: false });
  assert.deepEqual(autoplay(f).map(text), ["F"]);
  assert.equal(f.flower.length, 1);
  // A 2 goes as soon as its 1 is home.
  const two = position(["2C"], [], { C: 1 });
  assert.deepEqual(autoplay(two).map(text), ["2C"]);
});

test("winning: the columns cleared", () => {
  const s = position(["9D"], ["R1 R1 R1 R1", "R2 R2 R2 R2", "R3 R3 R3 R3"], { D: 8, B: 9, C: 9 });
  assert.ok(!s.won);
  autoplay(s);
  assert.ok(s.won);
  assert.ok(!hasMoves(s));
  assert.throws(() => move(s, col(0, 0), { pile: "cell", i: 0 }));
});

// No empty column or free cell, and three free Dragons of each color: only
// the sequence 8C 7B, as a whole, might move.
const DRAGONS_OUT = ["R1", "R1", "R2", "R2", "R3", "R3"];
const BLOCKED_CELLS = ["R1", "R2", "R3"];

test("hasMoves sees a sequence that moves only as a whole", () => {
  assert.ok(hasMoves(position(["8C 7B", "9D", ...DRAGONS_OUT], BLOCKED_CELLS)));
  assert.ok(!hasMoves(position(["8C 7B", "9C", ...DRAGONS_OUT], BLOCKED_CELLS)));
});

test("the solver's moves win the deal under the rules", () => {
  let solved = 0;
  for (let n = 1; n <= 12; n++) {
    const s = newGame(n);
    const moves = solve(s);
    if (!Array.isArray(moves)) continue;
    solved++;
    assert.equal(s.moves, 0, "solve leaves the game unchanged");
    assert.ok(replay(s, moves).won, `deal ${n}`);
  }
  assert.ok(solved >= 9);
});

test("the solver finds a game lost when it is", () => {
  assert.equal(solve(position(["8C 7B", "9C", ...DRAGONS_OUT], BLOCKED_CELLS)), false);
});

test("random deals are ones the solver wins", () => {
  const rng = seededRng(5);
  for (let k = 0; k < 3; k++) {
    const n = randomDeal(rng);
    assert.ok(Array.isArray(solve(newGame(n))));
  }
});

test("the registry module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(typeof registered.newGame, "function");
});
