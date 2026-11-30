import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_HEALTH, avoid, canAvoid, canUseWeapon, fullDeck, kind, newGame, roomCards, score, take, toTake, won,
} from "../games/scoundrel/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/scoundrel/game.js";

// A card from text: "QS", "10D", "AH".
const c = (t) => ({ suit: t.slice(-1), rank: { J: 11, Q: 12, K: 13, A: 14 }[t.slice(0, -1)] ?? Number(t.slice(0, -1)) });
const cards = (str) => str.split(" ").map(c);
const slotOf = (s, t) => s.room.findIndex((x) => x && x.suit === c(t).suit && x.rank === c(t).rank);
const takeCard = (s, t, opts) => take(s, slotOf(s, t), opts);

test("the deck: 26 monsters, 9 weapons and 9 potions", () => {
  const deck = fullDeck();
  assert.equal(deck.length, 44);
  const count = (k) => deck.filter((x) => kind(x) === k).length;
  assert.equal(count("monster"), 26);
  assert.equal(count("weapon"), 9);
  assert.equal(count("potion"), 9);
  assert.ok(deck.filter((x) => kind(x) !== "monster").every((x) => x.rank <= 10));
  assert.equal(new Set(deck.map((x) => x.suit + x.rank)).size, 44);
});

test("a new game deals a room of four and starts at full health", () => {
  const s = newGame(seededRng(1));
  assert.equal(roomCards(s).length, 4);
  assert.equal(s.dungeon.length, 40);
  assert.equal(s.health, MAX_HEALTH);
  assert.equal(toTake(s), 3);
});

test("three cards face a room; the fourth stays and three are dealt", () => {
  const s = newGame(null, cards("2H 3H 4D 5S 6S 7S 8S 9S"));
  takeCard(s, "2H");
  takeCard(s, "4D");
  takeCard(s, "5S", { withWeapon: true });
  assert.deepEqual(s.room, cards("6S 3H 7S 8S"));   // 3H stays in its slot
  assert.equal(s.taken, 0);
  assert.deepEqual(s.dungeon, cards("9S"));
});

test("avoiding a room puts it under the dungeon, but not twice in a row", () => {
  const s = newGame(null, cards("2S 3S 4S 5S 6H 7H 8H 9H 10S"));
  assert.ok(canAvoid(s));
  avoid(s);
  assert.deepEqual(s.room, cards("6H 7H 8H 9H"));
  assert.deepEqual(s.dungeon, cards("10S 2S 3S 4S 5S"));
  assert.ok(!canAvoid(s));
  takeCard(s, "6H");
  assert.ok(!canAvoid(s));   // not once a card is taken
  takeCard(s, "7H");
  takeCard(s, "8H");
  assert.ok(canAvoid(s));    // a faced room allows avoiding again
});

test("no avoiding once the dungeon is empty", () => {
  const s = newGame(null, cards("2S 3S 4S 5S"));
  assert.ok(!canAvoid(s));
});

test("one potion per turn, and health never above 20", () => {
  const s = newGame(null, cards("10S 8H 5H 2S 3S 4S 6S"));
  takeCard(s, "10S");
  assert.equal(s.health, 10);
  const first = takeCard(s, "8H");
  assert.equal(first.heal, 8);
  const second = takeCard(s, "5H");
  assert.ok(second.wasted);
  assert.equal(s.health, 18);
  // A new turn: a potion works again, capped at 20.
  const s2 = newGame(null, cards("2S 9H 3S 4S 5S 6S 7S"));
  takeCard(s2, "2S");
  assert.equal(takeCard(s2, "9H").heal, 2);
  assert.equal(s2.health, 20);
});

test("weapons: damage is reduced, and only weaker monsters after a kill", () => {
  const s = newGame(null, cards("5D QS 6C QC 2S 3S 4S 7S"));
  takeCard(s, "5D");
  assert.ok(canUseWeapon(s, c("QS")));
  const hit = takeCard(s, "QS", { withWeapon: true });
  assert.equal(hit.damage, 7);
  assert.equal(s.health, 13);
  // The weapon slew a Queen: a 6 is fine, then a Queen is too strong.
  takeCard(s, "6C", { withWeapon: true });
  assert.equal(s.health, 12);
  assert.ok(!canUseWeapon(s, c("QC")));
  assert.throws(() => takeCard(s, "QC", { withWeapon: true }));
  const bare = takeCard(s, "QC");
  assert.equal(bare.damage, 12);
  assert.equal(s.health, 0);
  assert.ok(s.over && !won(s));
  // A monster equal to the last kill may be fought.
  const t = newGame(null, cards("3D 6S 6C 2S 2C"));
  takeCard(t, "3D");
  takeCard(t, "6S", { withWeapon: true });
  assert.ok(canUseWeapon(t, c("6C")));
});

test("a new weapon discards the old one and its monsters", () => {
  const s = newGame(null, cards("5D 3S 9D 2S 4S 6S 7S"));
  takeCard(s, "5D");
  takeCard(s, "3S", { withWeapon: true });
  const info = takeCard(s, "9D");
  assert.deepEqual(info.replaced, c("5D"));
  assert.deepEqual(s.weapon, c("9D"));
  assert.deepEqual(s.slain, []);
  assert.deepEqual(s.discard, cards("5D 3S"));
  assert.ok(canUseWeapon(s, c("AS")));
});

test("the last cards: every card is faced, and the game is won", () => {
  // 4 + 3 = 7 cards: the second room holds four, faced three then one.
  const s = newGame(null, cards("2S 3S 2H 5S 2C 7H 3C"));
  takeCard(s, "2S");
  takeCard(s, "3S");
  takeCard(s, "2H");
  assert.equal(s.health, 17);
  assert.equal(s.dungeon.length, 0);
  assert.equal(roomCards(s).length, 4);
  assert.ok(!canAvoid(s));
  takeCard(s, "5S");
  takeCard(s, "2C");
  takeCard(s, "3C");
  assert.ok(!s.over);
  assert.equal(toTake(s), 1);
  assert.ok(!s.potionUsed);   // a new turn for the last card
  takeCard(s, "7H");
  assert.ok(won(s));
  assert.equal(s.health, 14);
  assert.equal(score(s), 14);
});

test("scores: health when through, potion bonus at full health, monsters left when dead", () => {
  const s = newGame(null, cards("2H 3H 4H"));
  takeCard(s, "2H");
  takeCard(s, "3H");   // wasted
  takeCard(s, "4H");   // wasted
  assert.ok(won(s));
  assert.equal(score(s), 24);
  const d = newGame(null, cards("AS KS 2H 3H 9C 10C QD"));
  takeCard(d, "AS");
  takeCard(d, "KS");
  assert.ok(d.over && !won(d));
  // Health -7, less the 9 and 10 left in the dungeon.
  assert.equal(score(d), -7 - 19);
});

test("random games run to the end with every card accounted for", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const rng = seededRng(seed);
    const s = newGame(rng);
    let guard = 0;
    while (!s.over && guard++ < 500) {
      if (canAvoid(s) && rng() < 0.2) { avoid(s); continue; }
      const slots = s.room.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      const slot = slots[Math.floor(rng() * slots.length)];
      const card = s.room[slot];
      take(s, slot, { withWeapon: kind(card) === "monster" && canUseWeapon(s, card) });
      const total = s.dungeon.length + roomCards(s).length + s.discard.length + s.slain.length + (s.weapon ? 1 : 0);
      assert.equal(total, 44);
      assert.ok(s.health <= MAX_HEALTH);
    }
    assert.ok(s.over);
  }
});

test("the registry module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(typeof registered.newGame, "function");
});
