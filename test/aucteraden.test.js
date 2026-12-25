import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buy, canBuy, canPlace, chainOf, copyState, discardMarket, newGame, payable, preview, price, score, spots,
} from "../games/aucteraden/rules.js";
import { DECK, SUITS, cardById } from "../common/decktet/deck.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/aucteraden/game.js";

const cards = (str) => (str ? str.split(" ").map(cardById) : []);
const ids = (list) => list.map((c) => c?.id ?? null);
// A tableau from rows of card ids, "." for an empty space.
const lay = (...rows) => rows.flatMap((r, y) => r.split(/\s+/).map((id, x) => (id === "." ? null : { card: cardById(id), x, y }))).filter(Boolean);
const state = ({ deck = "", market = "", tableau = [], chips = {} }) => {
  const s = newGame(null, cards(deck));
  s.deck = cards(deck);
  s.market = market.split(" ").map((id) => (id === "." ? null : cardById(id)));
  s.tableau = tableau;
  Object.assign(s.chips, chips);
  return s;
};
const places = (s, id) => spots(s, cardById(id)).map((p) => `${p.x},${p.y}`).sort();

test("the deal: three cards to the market, four chips of each suit", () => {
  const s = newGame(seededRng(1));
  assert.equal(s.market.length, 3);
  assert.equal(s.deck.length, 33);
  assert.deepEqual(s.chips, { moons: 4, suns: 4, waves: 4, leaves: 4, wyrms: 4, knots: 4 });
  assert.deepEqual([0, 1, 2].map(price), [2, 1, 0]);
});

test("a price is paid in chips of one of the card's suits", () => {
  const s = state({ market: "author mill cave", chips: { moons: 1, knots: 2, waves: 0 } });
  assert.deepEqual(payable(s, 0), ["knots"]);             // two chips of one suit
  assert.deepEqual(payable(s, 1), ["leaves"]);
  assert.deepEqual(payable(s, 2), []);                    // free
  assert.ok(canBuy(s, 2));
  s.chips.knots = 1;                                      // one Moon and one Knot do not add up
  assert.ok(!canBuy(s, 0));
  assert.throws(() => buy(s, 0, "knots", 0, 0));
  assert.throws(() => buy(s, 1, "moons", 0, 0));
  assert.throws(() => buy(s, 2, "waves", 0, 0));
  buy(s, 1, "leaves", 0, 0);
  assert.equal(s.chips.leaves, 3);
});

test("cards go beside others, within four rows and four columns", () => {
  const s = state({ market: "author mill cave", tableau: lay("sailor pact castle") });
  assert.deepEqual(places(s, "mill"), ["-1,0", "0,-1", "0,1", "1,-1", "1,1", "2,-1", "2,1", "3,0"].sort());
  s.tableau = lay("sailor pact castle market");
  assert.ok(!places(s, "mill").includes("-1,0"));
  assert.ok(!places(s, "mill").includes("4,0"));
  assert.throws(() => buy(s, 2, null, 4, 0));
  assert.throws(() => buy(s, 2, null, 0, 2));             // beside nothing
});

test("Aces and Crowns may touch only diagonally", () => {
  const s = state({ market: "author mill cave", tableau: lay("bard pact") });
  assert.deepEqual(places(s, "sea"), ["1,-1", "1,1", "2,0"]);
  assert.deepEqual(places(s, "ace-of-waves"), ["1,-1", "1,1", "2,0"]);
  assert.equal(places(s, "mill").length, 6);
  s.tableau = lay("bard");
  s.market = cards("sea end ace-of-suns");
  assert.ok(!canPlace(s));
});

// The rules' own example: a market left with a card free of Wyrms and Leaves
// and one of Waves and Wyrms.
test("the refill: the first card dealt sweeps out cards that share a suit", () => {
  const market = "author darkness castle";                // the Author is bought
  const start = (deck) => state({ market, deck });
  let s = start("ace-of-leaves sea");
  assert.deepEqual(buy(s, 0, "moons", 0, 0).swept, []);
  assert.deepEqual(ids(s.market), ["ace-of-leaves", "darkness", "castle"]);
  s = start("battle sea end pact");                       // Wyrms and Knots: both go
  assert.deepEqual(ids(buy(s, 0, "moons", 0, 0).swept), ["darkness", "castle"]);
  assert.deepEqual(ids(s.market), ["end", "sea", "battle"]);
  s = start("savage mountain pact");                      // Leaves and Wyrms; the Mountain sweeps nothing
  const r = buy(s, 0, "moons", 0, 0);
  assert.deepEqual([ids(r.swept), r.dealt], [["darkness"], 2]);
  assert.deepEqual(ids(s.market), ["mountain", "savage", "castle"]);
  assert.deepEqual(ids(s.removed), ["darkness"]);
});

test("the market slides to its free end once the deck is empty, and the game ends when it is empty", () => {
  const s = state({ market: "author darkness castle" });
  buy(s, 2, null, 0, 0);
  assert.deepEqual(ids(s.market), [null, "author", "darkness"]);
  buy(s, 1, "knots", 1, 0);
  assert.deepEqual(ids(s.market), [null, null, "darkness"]);
  assert.ok(!s.over);
  buy(s, 2, null, 2, 0);
  assert.ok(s.over);
  assert.throws(() => discardMarket(s));
});

test("discarding the market costs 3 and deals a new one", () => {
  const s = state({ market: "author darkness castle", deck: "sea end pact bard" });
  const before = score(s).total;
  assert.deepEqual(discardMarket(s).swept, []);
  assert.deepEqual(ids(s.market), ["pact", "end", "sea"]);
  assert.equal(score(s).total, before - 3);
  discardMarket(s);
  assert.deepEqual(ids(s.market), [null, null, "bard"]);
  discardMarket(s);
  assert.ok(s.over);
  assert.equal(score(s).discards, -9);
});

test("a chain runs through neighbors of its suit in rising rank", () => {
  const t = lay(
    "ace-of-suns desert discovery",
    "castle painter penitent",
    "diplomat bard pact",
  );
  // A-2-5-6-9-Crown, turning corners; the Castle and Diplomat are off it.
  assert.deepEqual(ids(chainOf(t, "suns").map((e) => e.card)), ["ace-of-suns", "desert", "discovery", "penitent", "pact", "bard"]);
  assert.deepEqual(chainOf(t, "leaves"), []);
  // Diagonals do not connect.
  assert.equal(chainOf(lay("origin .", ". mill"), "waves").length, 1);
});

test("the points for a chain, its bonuses and its chips", () => {
  const suit = (tableau, id, chips = {}) => {
    const { points, chips: penalty } = score(state({ market: "author", tableau, chips })).suits.find((r) => r.suit === id);
    return [points, penalty];
  };
  assert.deepEqual(suit([], "suns"), [-5, -5]);
  assert.deepEqual(suit(lay("pact"), "suns", { suns: 3 }), [-5, 0]);
  assert.deepEqual(suit(lay("mountain pact"), "suns", { suns: 1 }), [2, 0]);
  assert.deepEqual(suit(lay("mountain pact"), "suns", { suns: 0 }), [2, -5]);
  assert.deepEqual(suit(lay("ace-of-suns pact"), "suns"), [3, -5]);
  assert.deepEqual(suit(lay("pact bard"), "suns"), [4, -5]);
  assert.deepEqual(suit(lay("ace-of-suns pact bard"), "suns"), [9, -5]);   // both ends: 4 in all
  assert.deepEqual(suit(lay("ace-of-suns desert painter mountain", "pact diplomat castle penitent"), "suns"), [31, -5]);
});

test("the running score counts empty spaces, and a preview does not change the game", () => {
  const s = state({ market: "author darkness castle" });
  assert.equal(score(s).total, -30 - 30 - 80);
  const before = structuredClone(s);
  assert.equal(score(preview(s, 1, "waves", 0, 0)).total, -30 - 25 - 75);
  assert.deepEqual(structuredClone(s), before);
});

test("random games keep all 36 cards within four by four, and end", () => {
  const rng = seededRng(5);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  let full = 0;
  for (let g = 0; g < 200; g++) {
    const s = newGame(rng);
    let turns = 0;
    while (!s.over) {
      const can = [0, 1, 2].filter((i) => canBuy(s, i));
      if (!can.length || rng() < 0.05) discardMarket(s);
      else {
        const i = pick(can);
        const p = pick(spots(s, s.market[i]));
        buy(s, i, pick(payable(s, i)) ?? null, p.x, p.y);
      }
      const all = [...s.deck, ...s.market, ...s.removed, ...s.tableau.map((t) => t.card)].filter(Boolean);
      assert.equal(all.length, 36);
      assert.equal(new Set(all).size, 36);
      assert.ok(SUITS.every((c) => s.chips[c] >= 0));
      assert.ok(++turns <= 36);
    }
    const xs = s.tableau.map((t) => t.x);
    const ys = s.tableau.map((t) => t.y);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 4 && Math.max(...ys) - Math.min(...ys) < 4);
    if (s.tableau.length === 16) full++;
  }
  assert.ok(full > 0);
});

test("a copied state plays on by itself", () => {
  const s = newGame(null, DECK);
  const before = structuredClone(s);
  const copy = copyState(s);
  buy(copy, 2, null, 0, 0);
  assert.deepEqual(structuredClone(s), before);
});

test("the registered module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
