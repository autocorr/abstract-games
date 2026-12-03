import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS, DECK_SIZE, autoplay, canDraw, canFinish, canLift, canMove, dealDeck, draw, hasMoves, move, newGame,
  randomDeal, safeHome, targets,
} from "../games/klondike/rules.js";
import * as registered from "../games/klondike/game.js";

// A card from text: "QS", "10D", "AH"; face up unless it starts with "_".
const c = (t) => {
  const up = !t.startsWith("_");
  const x = up ? t : t.slice(1);
  return { suit: x.slice(-1), rank: { A: 1, J: 11, Q: 12, K: 13 }[x.slice(0, -1)] ?? Number(x.slice(0, -1)), up };
};
let nextId = 1000;
const ided = (str, up) => (str ? str.split(" ").map(c) : []).map((x) => ({ id: nextId++, ...x, ...(up === undefined ? {} : { up }) }));
// A game with the given columns, stock (its next card last), waste (its top
// card last) and foundation heights (S, H, C, D).
function position(columns, { stock = "", waste = "", homes = [0, 0, 0, 0], drawN = 1 } = {}) {
  const s = newGame(1, { draw: drawN });
  s.columns = Array.from({ length: COLUMNS }, (_, i) => ided(columns[i] ?? ""));
  s.stock = ided(stock, false);
  s.waste = ided(waste, true);
  s.homes = ["S", "H", "C", "D"].map((suit, k) =>
    Array.from({ length: homes[k] }, (_, r) => ({ id: nextId++, suit, rank: r + 1, up: true })));
  return s;
}
const col = (i, index) => ({ pile: "col", i, index });
const WASTE = { pile: "waste", i: 0 };

test("the deal: 1 to 7 cards in the columns, the last face up, 24 in the stock", () => {
  const s = newGame(7);
  assert.deepEqual(s.columns.map((x) => x.length), [1, 2, 3, 4, 5, 6, 7]);
  for (const x of s.columns) assert.deepEqual(x.map((y) => y.up), x.map((_, i) => i === x.length - 1));
  assert.equal(s.stock.length, 24);
  assert.ok(s.stock.every((x) => !x.up));
  assert.equal(s.waste.length, 0);
  const ids = [...s.columns.flat(), ...s.stock].map((x) => x.id);
  assert.equal(new Set(ids).size, DECK_SIZE);
  assert.deepEqual(dealDeck(7).map((x) => x.id), dealDeck(7).map((x) => x.id));
  assert.notDeepEqual(dealDeck(7).map((x) => x.id), dealDeck(8).map((x) => x.id));
  const n = randomDeal();
  assert.ok(n >= 1 && Number.isInteger(n));
});

test("drawing one or three, then turning the waste over", () => {
  const s = position([], { stock: "2C 3C 4C 5C" , drawN: 3 });
  draw(s);
  assert.deepEqual(s.waste.map((x) => x.rank), [5, 4, 3]);
  assert.ok(s.waste.every((x) => x.up));
  draw(s);
  assert.deepEqual(s.waste.map((x) => x.rank), [5, 4, 3, 2]);
  assert.equal(s.stock.length, 0);
  assert.ok(canDraw(s));
  draw(s);
  assert.equal(s.waste.length, 0);
  assert.deepEqual(s.stock.map((x) => x.rank), [2, 3, 4, 5]);
  assert.ok(s.stock.every((x) => !x.up));
  draw(s);
  assert.deepEqual(s.waste.map((x) => x.rank), [5, 4, 3]);
  assert.equal(s.moves, 4);

  const one = position([], { stock: "2C 3C" });
  draw(one);
  assert.deepEqual(one.waste.map((x) => x.rank), [3]);
  const empty = position([]);
  assert.ok(!canDraw(empty));
  assert.throws(() => draw(empty));
});

test("building down in alternating colors; only a King to an empty column", () => {
  const s = position(["_4S 9S 8H 7C", "10D", "", "9C", "QH"], { waste: "KS", homes: [0, 0, 0, 0] });
  assert.ok(canMove(s, col(0, 1), { pile: "col", i: 1 }));    // 9S 8H 7C onto 10D
  assert.ok(!canMove(s, col(0, 1), { pile: "col", i: 3 }));   // 9S onto 9C
  assert.ok(!canMove(s, col(0, 0), { pile: "col", i: 1 }));   // face down
  assert.ok(!canLift(s, col(0, 0)));
  assert.ok(canLift(s, col(0, 2)));
  assert.ok(canMove(s, col(0, 2), { pile: "col", i: 3 }));    // 8H 7C onto 9C
  assert.ok(!canMove(s, col(1, 0), { pile: "col", i: 2 }));   // 10D to an empty column
  assert.ok(canMove(s, WASTE, { pile: "col", i: 2 }));        // KS to an empty column
  assert.ok(!canMove(s, WASTE, { pile: "col", i: 4 }));       // KS onto QH
  move(s, col(0, 1), { pile: "col", i: 1 });
  assert.deepEqual(s.columns[0].map((x) => x.up), [true]);    // the 4S turned up
  assert.equal(s.columns[1].length, 4);
});

test("foundations: up by suit from the Ace; the top card may come back", () => {
  const s = position(["5H", "6S", "4H"], { homes: [0, 3, 0, 0] });
  assert.ok(canMove(s, col(2, 0), { pile: "home", i: 1 }));
  assert.ok(!canMove(s, col(0, 0), { pile: "home", i: 1 }));
  assert.ok(!canMove(s, { pile: "home", i: 1 }, { pile: "col", i: 1 }));  // 3H onto 6S
  const t = position(["4S"], { homes: [0, 3, 0, 0] });
  assert.ok(canMove(t, { pile: "home", i: 1 }, { pile: "col", i: 0 }));   // 3H onto 4S
  move(t, { pile: "home", i: 1 }, { pile: "col", i: 0 });
  assert.equal(t.homes[1].length, 2);
  assert.equal(t.columns[0].length, 2);                                   // not sent straight back
});

test("targets: foundation first, then onto cards, then an empty column", () => {
  const s = position(["AS", "2H", "", "KD", "_3C KC"], { homes: [0, 0, 0, 0] });
  assert.deepEqual(targets(s, col(0, 0)), [{ pile: "home", i: 0 }, { pile: "col", i: 1 }]);
  assert.deepEqual(targets(s, col(4, 1)), [{ pile: "col", i: 5 }]);   // the next empty column after it
  assert.deepEqual(targets(s, col(3, 0)), []);    // a King heading its column stays
});

test("autoplay sends home only cards nothing can go on, from the waste too", () => {
  const s = position(["2S", "3H", "_9C AC"], { waste: "AH", homes: [1, 0, 0, 0] });
  const moved = autoplay(s);
  assert.deepEqual(moved.map((x) => `${x.rank}${x.suit}`).sort(), ["1C", "1H", "2S"]);
  assert.equal(s.columns[1].length, 1);   // the 3H waits for the black 2s
  assert.ok(s.columns[2][0].up);
  const t = position([], { homes: [2, 2, 1, 2] });
  assert.ok(safeHome(t, { suit: "H", rank: 3 }) === false);
  assert.ok(safeHome(t, { suit: "S", rank: 3 }));
});

test("once every card is face up with the stock and the waste empty, all go home", () => {
  const s = position(["KS QH JS 10H 9S 8H 7S 6H 5S 4H 3S 2H", "KH QS JH 10S 9H 8S 7H 6S 5H 4S 3H 2S",
    "KC QD JC 10D 9C 8D 7C 6D 5C 4D 3C 2D", "KD QC JD 10C 9D 8C 7D 6C 5D 4C 3D 2C"], { homes: [1, 1, 1, 1] });
  assert.ok(canFinish(s));
  autoplay(s);
  assert.ok(s.won);
  assert.ok(s.homes.every((p) => p.length === 13));
  assert.ok(!canFinish(position(["_2S 3H"])));
});

test("hasMoves looks through the stock, and ignores moves that do not help", () => {
  // Only a 7C shuffling between two red 8s, and nothing in the stock.
  const stuck = position(["_5S 8H 7C", "_6S 8D", "_4S QC"]);
  assert.ok(!hasMoves(stuck));
  // A 7S under three cards of the stock goes onto the 8D.
  const live = position(["_5S 8H 7C", "_6S 8D", "_4S QC"], { stock: "7S 2D 2D 2D", drawN: 3 });
  assert.ok(hasMoves(live));
  // Moving the 8C 7H onto the 9D helps only if it lets the 9H go home.
  assert.ok(!hasMoves(position(["_5S 9H 8C 7H", "_6S 9D"])));
  assert.ok(hasMoves(position(["_5S 9H 8C 7H", "_6S 9D"], { homes: [0, 8, 0, 0] })));
});

test("a random game played by always taking the first target ends without errors", () => {
  for (let n = 1; n <= 20; n++) {
    const s = newGame(n, { draw: n % 2 ? 1 : 3 });
    autoplay(s);
    for (let k = 0; k < 400 && !s.won; k++) {
      let moved = false;
      for (let i = 0; i < COLUMNS && !moved; i++) {
        const x = s.columns[i];
        const from = col(i, x.findIndex((y) => y.up));
        if (from.index < 0) continue;
        const to = targets(s, from).find((t) => t.pile === "home" || from.index > 0 && !x[from.index - 1].up);
        if (to) { move(s, from, to); moved = true; }
      }
      if (!moved) {
        const to = targets(s, WASTE)[0];
        if (to) move(s, WASTE, to);
        else if (canDraw(s)) draw(s);
        else break;
      }
    }
    const count = s.columns.flat().length + s.stock.length + s.waste.length + s.homes.flat().length;
    assert.equal(count, DECK_SIZE);
  }
});

test("the registered module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
});
