import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DECK, SUITS, cardById, cardName, isPersonality, shareSuit } from "../common/decktet/deck.js";
import { illustrationUrl, suitUrl } from "../common/decktet/faces.js";

test("36 cards: each suit has one card of every rank", () => {
  assert.equal(DECK.length, 36);
  assert.equal(new Set(DECK.map((c) => c.id)).size, 36);
  for (const suit of SUITS) {
    const ranks = DECK.filter((c) => c.suits.includes(suit)).map((c) => c.rank).sort((a, b) => a - b);
    assert.deepEqual(ranks, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
  for (const c of DECK) assert.equal(c.suits.length, c.rank === 1 || c.rank === 10 ? 1 : 2, c.id);
});

test("eleven personalities, their ranks adding up to 66", () => {
  const people = DECK.filter(isPersonality);
  assert.equal(people.length, 11);
  assert.equal(people.reduce((t, c) => t + c.rank, 0), 66);
});

test("names and shared suits", () => {
  assert.equal(cardName(cardById("sailor")), "Sailor, 4 of Waves and Leaves");
  assert.equal(cardName(cardById("bard")), "Bard, Crown of Suns");
  assert.equal(cardName(cardById("ace-of-moons")), "Ace of Moons");
  assert.ok(shareSuit(cardById("sailor"), cardById("sea")));
  assert.ok(!shareSuit(cardById("sailor"), cardById("bard")));
  assert.throws(() => cardById("badger"));
});

test("every picture a card needs is there, and no others", () => {
  const urls = [...SUITS.map(suitUrl), ...DECK.map(illustrationUrl).filter(Boolean)];
  const files = fs.readdirSync(new URL("../common/decktet/art/", import.meta.url));
  assert.deepEqual(urls.map((u) => u.split("/").pop()).sort(), files.sort());
});
