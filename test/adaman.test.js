import { test } from "node:test";
import assert from "node:assert/strict";
import { canControl, control, dealPlayable, newGame, pays, score, targets, total, usable } from "../games/adaman/rules.js";
import { DECK, cardById, isPersonality } from "../common/decktet/deck.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/adaman/game.js";

const cards = (str) => (str ? str.split(" ").map(cardById) : []);
const ids = (list) => list.map((c) => c?.id ?? null);
const row = (str) => Object.assign(Array(5).fill(null), cards(str));
// A state in mid-game, from card ids.
const state = ({ deck = "", capital = "", resources = "", palace = "", controlled = "" }) => ({
  deck: cards(deck), capital: row(capital), resources: row(resources), palace: cards(palace),
  controlled: cards(controlled), discard: [], result: null,
});
const play = (s, target, spent) => control(s, cardById(target), cards(spent));

test("the deal: five in the capital, five resources, personalities among them to the palace", () => {
  const s = newGame(null, cards("bard sailor mill cave pact desert author origin castle soldier market forest end"));
  assert.deepEqual(ids(s.capital), ["bard", "sailor", "mill", "cave", "pact"]);
  assert.deepEqual(ids(s.resources), ["desert", "origin", "castle", "market", "forest"]);
  assert.deepEqual(ids(s.palace), ["author", "soldier"]);
  assert.deepEqual(ids(s.deck), ["end"]);
  assert.equal(s.result, null);
});

test("the cost: a shared suit for every discard, and enough rank", () => {
  const sailor = cardById("sailor");                      // 4 of Waves and Leaves
  assert.ok(pays(sailor, cards("mill")));                 // more than needed
  assert.ok(pays(sailor, cards("ace-of-waves journey"))); // exactly 4
  assert.ok(pays(sailor, cards("cave market")));          // no suit in common with each other
  assert.ok(!pays(sailor, cards("origin ace-of-waves"))); // 3
  assert.ok(!pays(sailor, cards("mill castle")));         // the Castle shares no suit
  assert.ok(!pays(sailor, []));
  assert.ok(pays(cardById("ace-of-moons"), cards("journey")));
  assert.ok(!pays(cardById("bard"), cards("pact")));      // a Crown is 10
  assert.ok(pays(cardById("bard"), cards("pact ace-of-suns")));
});

test("a controlled personality is set aside; the capital refills before the resources", () => {
  const s = state({ capital: "bard sailor mill cave pact", resources: "origin desert castle market forest", deck: "soldier diplomat end sea" });
  play(s, "sailor", "origin market");
  assert.deepEqual(ids(s.controlled), ["sailor"]);
  assert.deepEqual(ids(s.discard), ["origin", "market"]);
  assert.deepEqual(ids(s.capital), ["bard", "soldier", "mill", "cave", "pact"]);
  assert.deepEqual(ids(s.palace), ["diplomat"]);
  assert.deepEqual(ids(s.resources), ["end", "desert", "castle", "sea", "forest"]);
});

test("any other controlled card joins the resources", () => {
  const s = state({ capital: "bard sailor mill cave pact", resources: "origin desert castle market forest", deck: "end sea" });
  play(s, "mill", "origin market");
  assert.deepEqual(ids(s.resources), ["mill", "desert", "castle", "sea", "forest"]);
  assert.deepEqual(ids(s.capital), ["bard", "sailor", "end", "cave", "pact"]);
  assert.deepEqual(s.controlled, []);
});

test("illegal plays throw and change nothing", () => {
  const s = state({ capital: "bard sailor mill", resources: "origin desert castle" });
  const before = structuredClone(s);
  assert.throws(() => play(s, "sailor", "origin"));
  assert.throws(() => play(s, "bard", "desert castle origin"));
  assert.throws(() => play(s, "bard", "castle castle"));
  assert.throws(() => play(s, "sailor", "sea"));          // not a resource
  assert.throws(() => play(s, "soldier", "castle"));      // not on the table
  assert.deepEqual(structuredClone(s), before);
});

test("a sixth personality in the palace ends the game with no score", () => {
  const five = "author painter savage soldier lunatic";
  const s = state({ capital: "bard ace-of-waves mill cave pact", palace: five, resources: "origin desert castle market forest", controlled: "diplomat", deck: "end merchant sea" });
  play(s, "ace-of-waves", "origin");
  assert.equal(s.result, null);                           // the Ace filled the gap: nothing dealt to the resources
  s.deck.unshift(cardById("huntress"), cardById("calamity"));
  play(s, "mill", "ace-of-waves market forest");
  assert.equal(s.result, "exposed");
  assert.equal(s.palace.length, 6);
  assert.equal(score(s), 0);
  assert.throws(() => play(s, "author", "castle"));
});

test("without a legal move you lose, scoring the personalities you control", () => {
  const s = state({ capital: "huntress sailor", resources: "origin ace-of-leaves ace-of-suns", palace: "author", controlled: "bard" });
  s.resources[3] = cardById("ace-of-knots");
  s.resources[4] = cardById("ace-of-waves");
  play(s, "sailor", "origin ace-of-leaves ace-of-waves");
  assert.equal(s.result, "stuck");
  assert.equal(score(s), 14);
});

test("controlling the eleventh personality wins at once, and resources add to the score", () => {
  const rest = DECK.filter((c) => isPersonality(c) && c.id !== "sailor").map((c) => c.id).join(" ");
  const s = state({ capital: "sailor", resources: "mill castle ace-of-suns", controlled: rest, deck: "end" });
  assert.equal(play(s, "sailor", "mill"), 0);
  assert.equal(s.result, "win");
  assert.equal(score(s), 66 + 7 + 1);
});

test("clearing the table is no win while a personality is in the deck", () => {
  const s = state({ capital: "sailor mill pact cave desert", resources: "castle sea origin forest market", controlled: "author", deck: "end calamity bard" });
  play(s, "sailor", "sea");
  assert.equal(s.result, null);
});

test("random games keep all 36 cards and end", () => {
  const rng = seededRng(7);
  for (let g = 0; g < 200; g++) {
    const s = dealPlayable(rng);
    assert.equal(s.result, null);
    let plays = 0;
    while (!s.result) {
      const can = targets(s).filter((t) => canControl(s, t));
      const t = can[Math.floor(rng() * can.length)];
      control(s, t, usable(s, t));
      const all = [...s.deck, ...s.capital, ...s.resources, ...s.palace, ...s.controlled, ...s.discard].filter(Boolean);
      assert.equal(new Set(all).size, 36);
      assert.equal(all.length, 36);
      assert.ok(++plays <= 36);
    }
    assert.ok(score(s) >= 0 && score(s) <= 66 + total(s.resources.filter(Boolean)));
  }
});

test("the registered module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
