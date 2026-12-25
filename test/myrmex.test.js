import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS, DEALS, DECK_SIZE, RUNS, canDeal, canLift, canMove, cardName, deal, deals, endRun, fullDeck, isStuck, move,
  newGame, runStart, targets,
} from "../games/myrmex/rules.js";
import { SUITS, cardById } from "../common/decktet/deck.js";
import { randInt, seededRng } from "../common/rng.js";
import * as registered from "../games/myrmex/game.js";

// Cards from text: ids in the Decktet, face up unless they start with "_".
let nextId = 1000;
const col = (str) => str.split(" ").filter(Boolean).map((t) => {
  const key = t.replace("_", "");
  const { rank, suits } = cardById(key);
  return { id: nextId++, key, rank, suits: [...suits], up: !t.startsWith("_") };
});
// A game with the given columns (the rest hold a Crown) and stock (its next
// card last).
function position(columns, stock = "") {
  const s = newGame(seededRng(1));
  s.columns = Array.from({ length: COLUMNS }, (_, i) => col(columns[i] ?? "sea"));
  s.stock = col(stock).map((c) => ({ ...c, up: false }));
  return s;
}
const SUNS = "bard pact diplomat castle penitent discovery mountain painter desert";

test("the deck: one of each Ace and Crown, two of each other card, enough for a run in every suit", () => {
  const deck = fullDeck();
  assert.equal(deck.length, DECK_SIZE);
  assert.equal(new Set(deck.map((c) => c.id)).size, DECK_SIZE);
  for (let rank = 1; rank <= 10; rank++) {
    const cards = deck.filter((c) => c.rank === rank);
    assert.equal(cards.length, 6);
    const each = rank === 1 || rank === 10 ? 1 : 2;
    for (const suit of SUITS) assert.equal(cards.filter((c) => c.suits.includes(suit)).length, each);
  }
});

test("a new game: eight columns of four, the last card of each face up, or all of them", () => {
  const s = newGame(seededRng(3));
  assert.deepEqual(s.columns.map((c) => c.length), Array(8).fill(4));
  for (const c of s.columns) assert.deepEqual(c.map((x) => x.up), [false, false, false, true]);
  assert.equal(s.stock.length, 28);
  assert.equal(deals(s), DEALS);
  assert.ok(s.stock.every((c) => !c.up));
  assert.ok(newGame(seededRng(3), { open: true }).columns.flat().every((c) => c.up));
});

test("runs: falling rank with one suit on every card", () => {
  // The rulebook's example, a 7-6-5 of Suns.
  assert.deepEqual(endRun(col("castle penitent discovery")), { start: 0, suits: ["suns"] });
  // Each neighbor shares a suit (Knots, Leaves, Waves), but no suit is on all.
  assert.equal(runStart(col("castle market forest")), 1);
  assert.equal(runStart(col("diplomat castle market")), 1);
  assert.equal(runStart(col("castle discovery")), 1);          // a skipped rank
  assert.equal(runStart(col("_castle penitent")), 1);          // face down
  assert.deepEqual(endRun(col("betrayal betrayal")).start, 1); // two copies
  const s = position(["castle market forest"]);
  assert.ok(!canLift(s, 0, 0));
  assert.ok(canLift(s, 0, 1));
  assert.ok(canLift(s, 0, 2));
});

test("moves: onto one rank higher in any suit, or to an empty column", () => {
  const s = position(["_sea castle penitent discovery", "mill", "", "cave", "market"]);
  assert.ok(canMove(s, 0, 1, 1));    // a run of Suns onto the 8 of Waves and Leaves
  assert.ok(canMove(s, 0, 2, 3));    // part of it
  assert.ok(canMove(s, 0, 3, 4));
  assert.ok(canMove(s, 0, 1, 2));    // to the empty column
  assert.ok(!canMove(s, 0, 1, 3));   // a 7 onto a 7
  assert.ok(!canMove(s, 1, 0, 3));   // an 8 onto a 7
  assert.ok(!canMove(s, 0, 0, 2));   // face down
  assert.throws(() => move(s, 1, 0, 3));
});

test("targets: where the longest run forms first, empty columns last", () => {
  const s = position(["_sea castle", "mill", "", "diplomat", "pact diplomat"]);
  assert.deepEqual(targets(s, 0, 1), [4, 3, 1, 2]);
  const t = position(["castle", "", "mill"]);
  assert.deepEqual(targets(t, 0, 0), [2]);
});

test("moving turns up the card left at the end", () => {
  const s = position(["_sea _desert castle", "mill"]);
  assert.equal(move(s, 0, 2, 1), false);
  assert.deepEqual(s.columns[0].map((c) => c.up), [false, true]);
  assert.deepEqual(s.columns[1].map((c) => c.key), ["mill", "castle"]);
  assert.equal(s.moves, 1);
});

test("a run from Crown to Ace is taken off, and the sixth wins", () => {
  const s = position([`_desert ${SUNS}`, "ace-of-suns"]);
  assert.equal(move(s, 1, 0, 0), true);
  assert.deepEqual(s.done, ["suns"]);
  assert.deepEqual(s.columns[0].map((c) => [c.key, c.up]), [["desert", true]]);
  assert.ok(!s.won);
  const t = position([SUNS, "ace-of-suns"]);
  t.done = Array(RUNS - 1).fill("moons");
  move(t, 1, 0, 0);
  assert.ok(t.won);
  assert.ok(!canDeal(t));
  // The Ace of another suit does not complete it.
  const u = position([SUNS, "ace-of-wyrms"]);
  assert.equal(move(u, 1, 0, 0), false);
  assert.equal(u.columns[0].length, 10);
});

test("dealing: a card to each column, empty ones too, and the last four to the first four", () => {
  const s = newGame(seededRng(5));
  s.columns[7] = [];
  for (const left of [20, 12, 4]) {
    deal(s);
    assert.equal(s.stock.length, left);
  }
  assert.equal(deals(s), 1);
  assert.equal(s.columns[7].length, 3);
  const before = s.columns.map((c) => c.length);
  deal(s);
  assert.deepEqual(s.columns.map((c, i) => c.length - before[i]), [1, 1, 1, 1, 0, 0, 0, 0]);
  assert.ok(s.columns.every((c) => c.at(-1).up));
  assert.ok(!canDeal(s));
  assert.throws(() => deal(s));
});

test("a deal that completes a run takes it off", () => {
  const s = position([SUNS], "sea sea sea ace-of-suns");
  assert.deepEqual(deal(s), [0]);
  assert.deepEqual(s.done, ["suns"]);
  assert.equal(s.columns[0].length, 0);
});

test("the game is stuck with no stock and no move", () => {
  assert.ok(isStuck(position([])));
  assert.ok(!isStuck(position([], "sea")));
  assert.ok(!isStuck(position(["pact"])));             // onto a Crown
  assert.ok(!isStuck(position(["sea pact", ""])));     // to the empty column
  assert.ok(isStuck(position(["sea", ""])));           // nothing a move would change
});

test("random play keeps every card, and turns up the end of every column", () => {
  const rng = seededRng(11);
  for (let g = 0; g < 20; g++) {
    const s = newGame(rng, { open: g % 2 === 1 });
    for (let n = 0; n < 200 && !s.won && !isStuck(s); n++) {
      const moves = s.columns.flatMap((c, from) => c.flatMap((_, i) => targets(s, from, i).map((to) => [from, i, to])));
      if (canDeal(s) && (!moves.length || rng() < 0.05)) deal(s);
      else move(s, ...moves[randInt(rng, moves.length)]);
      assert.equal(s.columns.flat().length + s.stock.length + 10 * s.done.length, DECK_SIZE);
      assert.ok(s.columns.every((c) => !c.length || c.at(-1).up));
    }
  }
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(cardName(col("sailor")[0]), "Sailor, 4 of Waves and Leaves");
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
