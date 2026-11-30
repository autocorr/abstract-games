import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECK_SIZE, MAX_COLUMNS, canPlace, discard, endTurn, fullDeck, levelFor, newGame, placeBogey, play, tableCount,
  targets,
} from "../games/bogey/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/bogey/game.js";

// A card from text: "QS", "10D", "AH".
const c = (t) => ({ suit: t.slice(-1), rank: { A: 1, J: 11, Q: 12, K: 13 }[t.slice(0, -1)] ?? Number(t.slice(0, -1)) });
const cards = (str) => str.split(" ").map(c);
const handIndex = (s, t) => s.hand.findIndex((x) => x.suit === c(t).suit && x.rank === c(t).rank);
const playCard = (s, t, col) => play(s, handIndex(s, t), col);

test("the deck: 52 different cards", () => {
  const deck = fullDeck();
  assert.equal(deck.length, DECK_SIZE);
  assert.equal(new Set(deck.map((x) => x.suit + x.rank)).size, 52);
});

test("a new game deals a hand of five, or four in the variant", () => {
  assert.equal(newGame(seededRng(1)).hand.length, 5);
  const s = newGame(seededRng(1), { handSize: 4 });
  assert.equal(s.hand.length, 4);
  assert.equal(s.deck.length, 48);
});

test("columns: one suit, falling rank, skips allowed", () => {
  const columns = [cards("KS 9S"), cards("5H")];
  assert.ok(canPlace(columns, c("8S"), 0));
  assert.ok(canPlace(columns, c("AS"), 0));
  assert.ok(!canPlace(columns, c("10S"), 0));   // higher than the 9
  assert.ok(!canPlace(columns, c("9S"), 0));    // equal is not lower
  assert.ok(!canPlace(columns, c("8C"), 0));    // wrong suit
  assert.ok(canPlace(columns, c("8C"), 2));     // a new column
  assert.deepEqual(targets(columns, c("4H")), [1, 2]);
});

test("at most twelve columns", () => {
  const columns = Array.from({ length: MAX_COLUMNS }, () => cards("2D"));
  assert.ok(!canPlace(columns, c("KS"), MAX_COLUMNS));
  assert.deepEqual(targets(columns, c("KS")), []);
  assert.deepEqual(targets(columns, c("AD")), [...Array(12).keys()]);
});

test("a turn: play, discard and hold, then the bogey plays and you draw back up", () => {
  const s = newGame(null, { deck: cards("KS QS 3H 7D 2C 9S 8H 4C 5C") });
  playCard(s, "KS", 0);
  playCard(s, "QS", 0);
  discard(s, handIndex(s, "3H"));
  assert.deepEqual(s.columns, [cards("KS QS")]);
  assert.deepEqual(s.hand, cards("7D 2C"));
  assert.equal(endTurn(s), "place");
  assert.deepEqual(s.bogey, c("9S"));
  assert.deepEqual(targets(s.columns, s.bogey), [0, 1]);
  placeBogey(s, 0);
  assert.deepEqual(s.columns[0], cards("KS QS 9S"));
  assert.equal(s.phase, "play");
  assert.deepEqual(s.hand, cards("7D 2C 8H 4C 5C"));
  assert.deepEqual(s.discard, cards("3H"));
});

test("the bogey's card with nowhere to go loses the game", () => {
  const s = newGame(null, { deck: cards("2D 3D 4D 5D 6D KS") });
  s.columns = Array.from({ length: MAX_COLUMNS }, () => cards("AC"));
  while (s.hand.length) discard(s, 0);
  assert.equal(endTurn(s), "lost");
  assert.deepEqual(s.bogey, c("KS"));
  assert.equal(s.phase, "over");
  assert.ok(!s.won);
});

test("an empty deck is refilled from the shuffled discards", () => {
  const s = newGame(seededRng(3), { deck: cards("2S 3S 4S 5S 6S 7S"), handSize: 5 });
  for (let i = 0; i < 5; i++) discard(s, 0);
  assert.equal(endTurn(s), "place");
  assert.deepEqual(s.bogey, c("7S"));
  placeBogey(s, 0);
  // The deck ran out: your draw shuffles the five discards back in.
  assert.equal(s.reshuffles, 1);
  assert.equal(s.hand.length, 5);
  assert.equal(s.discard.length, 0);
  assert.deepEqual(s.hand.map((x) => x.rank).sort((a, b) => a - b), [2, 3, 4, 5, 6]);
});

test("with no cards to turn up, the bogey skips its turn", () => {
  const s = newGame(null, { deck: cards("KS 5H") });
  playCard(s, "KS", 0);
  assert.equal(endTurn(s), "skip");
  assert.equal(s.phase, "play");
  assert.deepEqual(s.hand, cards("5H"));
});

test("playing your last card wins at once", () => {
  const s = newGame(null, { deck: cards("KS QS 5H") });
  playCard(s, "KS", 0);
  playCard(s, "5H", 1);
  playCard(s, "QS", 0);
  assert.ok(s.won);
  assert.equal(s.phase, "over");
  assert.throws(() => endTurn(s));
});

test("the bogey placing the last card wins", () => {
  const s = newGame(null, { deck: cards("KS QS 5H 4H 3H JS") });
  for (const t of ["KS", "QS", "5H", "4H", "3H"]) playCard(s, t, t.endsWith("S") ? 0 : 1);
  assert.equal(endTurn(s), "place");
  placeBogey(s, 0);
  assert.ok(s.won);
  assert.equal(s.phase, "over");
  assert.equal(tableCount(s), 6);
});

test("levels by columns", () => {
  assert.equal(levelFor(5).name, "Epic");
  assert.equal(levelFor(8).name, "Epic");
  assert.equal(levelFor(9).name, "Legendary");
  assert.equal(levelFor(10).name, "Advanced");
  assert.equal(levelFor(11).name, "Normal");
  assert.equal(levelFor(12).name, "Novice");
});

test("random games run to the end with every card accounted for", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const rng = seededRng(seed);
    const s = newGame(rng, { handSize: seed % 2 ? 5 : 4 });
    let guard = 0;
    while (s.phase !== "over" && guard++ < 2000) {
      if (s.phase === "play") {
        // Play what fits under a column, discard low cards with no column now.
        for (let i = s.hand.length - 1; i >= 0 && s.phase === "play"; i--) {
          const t = targets(s.columns, s.hand[i]).filter((col) => col < s.columns.length);
          if (t.length) play(s, i, t[0]);
          else if (s.hand[i].rank >= 12 && s.columns.length < 12) play(s, i, s.columns.length);
          else if (rng() < 0.3) discard(s, i);
        }
        if (s.phase === "play") endTurn(s, rng);
      } else if (s.phase === "bogey") {
        const t = targets(s.columns, s.bogey);
        placeBogey(s, t[0], rng);
      }
      const total = s.deck.length + s.discard.length + s.hand.length + tableCount(s) + (s.bogey ? 1 : 0);
      assert.equal(total, DECK_SIZE);
      assert.ok(s.columns.length <= MAX_COLUMNS);
    }
    assert.equal(s.phase, "over");
  }
});

test("the registry module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(typeof registered.newGame, "function");
});
