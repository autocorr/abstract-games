import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECKS, TABLE_SIZE, feature, features, isGroup, completes, findGroups, hasGroup, newGame, isOver, pick, dealMore,
} from "../games/groups/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/groups/game.js";
import { SCHEMES } from "../games/groups/cards.js";

const card = (count, shape, fill, color) => (count - 1) + 3 * shape + 9 * fill + 27 * color;

test("cards encode four features of three kinds", () => {
  assert.deepEqual(features(card(3, 1, 2, 0)), { count: 3, shape: 1, fill: 2, color: 0 });
  assert.equal(DECKS.full.cards().length, 81);
  const easy = DECKS.easy.cards();
  assert.equal(easy.length, 27);
  assert.ok(easy.every((c) => feature(c, 2) === 0));
});

test("a group is all the same or all different in every feature", () => {
  // Same color, numbers, shapes and fills all different.
  assert.ok(isGroup(card(1, 0, 0, 2), card(2, 1, 1, 2), card(3, 2, 2, 2)));
  // Two share a fill and the third differs.
  assert.ok(!isGroup(card(1, 0, 0, 2), card(2, 1, 0, 2), card(3, 2, 2, 2)));
  // The same card three times is not a group.
  assert.ok(!isGroup(5, 5, 5));
});

test("any two cards are completed by exactly one card", () => {
  for (let a = 0; a < 81; a++) {
    for (let b = a + 1; b < 81; b++) {
      const c = completes(a, b);
      assert.ok(isGroup(a, b, c));
      assert.equal([...Array(81).keys()].filter((x) => isGroup(a, b, x)).length, 1);
    }
  }
});

test("findGroups lists every group on the table once", () => {
  const table = [0, 1, 2, 3, 4, 5, null];
  const brute = [];
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) for (let k = j + 1; k < 6; k++) {
    if (isGroup(table[i], table[j], table[k])) brute.push([i, j, k]);
  }
  assert.deepEqual(findGroups(table), brute);
  assert.deepEqual(findGroups(table), [[0, 1, 2], [3, 4, 5]]);
});

test("a deal starts with twelve cards, more only when they hold no group", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = newGame("full", seededRng(seed));
    assert.ok(hasGroup(s.table));
    assert.equal(s.table.length, TABLE_SIZE + s.extra);
    assert.equal(s.table.length + s.deck.length, 81);
  }
});

test("a wrong pick is counted and changes nothing else", () => {
  const s = newGame("full", seededRng(3));
  const groups = findGroups(s.table).map((g) => g.join());
  let slots = null;
  for (let i = 0; i < s.table.length && !slots; i++) for (let j = i + 1; j < s.table.length && !slots; j++) {
    for (let k = j + 1; k < s.table.length && !slots; k++) if (!groups.includes([i, j, k].join())) slots = [i, j, k];
  }
  const table = s.table.slice();
  assert.deepEqual(pick(s, slots), { ok: false, extra: 0 });
  assert.equal(s.wrong, 1);
  assert.deepEqual(s.table, table);
  assert.throws(() => pick(s, [0, 0, 1]));
});

test("a group on twelve cards is replaced in place", () => {
  const s = newGame("full", seededRng(5));
  assert.equal(s.table.length, 12);
  const slots = findGroups(s.table)[0];
  const before = s.table.slice();
  const next = s.deck.slice(-3).reverse();
  pick(s, slots);
  assert.equal(s.found.length, 1);
  const kept = before.map((c, i) => (slots.includes(i) ? null : c));
  kept.forEach((c, i) => { if (c !== null) assert.equal(s.table[i], c); });
  assert.deepEqual(slots.map((i) => s.table[i]), next);
});

test("whole games end with the deck empty and no group, the other cards kept in place", () => {
  for (const deck of ["full", "easy"]) {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const s = newGame(deck, rng);
      const total = s.table.length + s.deck.length;
      let maxTable = s.table.length;
      while (!isOver(s)) {
        const groups = findGroups(s.table);
        const slots = groups[Math.floor(rng() * groups.length)];
        const before = s.table.slice();
        assert.ok(pick(s, slots).ok);
        // Cards not taken stay where they were, or fill a gap.
        const taken = slots.map((i) => before[i]);
        for (const [i, c] of before.entries()) {
          if (taken.includes(c) || i >= s.table.length) continue;
          assert.equal(s.table[i], c);
        }
        assert.ok(hasGroup(s.table) || !s.deck.length);
        maxTable = Math.max(maxTable, s.table.length);
      }
      assert.equal(s.deck.length, 0);
      assert.ok(!hasGroup(s.table));
      assert.equal(s.found.length * 3 + s.table.length, total);
      assert.ok(maxTable <= 21);
      assert.ok(s.table.every((c) => c !== null && c !== undefined));
      assert.equal(new Set(s.found.flat().concat(s.table)).size, total);
    }
  }
});

test("the registry module has the rules and a thumbnail; schemes have three colors", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(registered.isGroup, isGroup);
  for (const scheme of Object.values(SCHEMES)) {
    assert.equal(new Set(scheme.colors).size, 3);
    assert.equal(scheme.colorNames.length, 3);
  }
});

test("without auto-deal, dealing three more is a claim that there is no group", () => {
  for (const deck of ["full", "easy"]) {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const s = newGame(deck, rng, { autoDeal: false });
      assert.equal(s.table.length, 12);
      const total = s.table.length + s.deck.length;
      let claims = 0;
      while (!isOver(s)) {
        if (hasGroup(s.table)) {
          // A wrong claim now and then: counted, nothing dealt.
          if (s.deck.length && rng() < 0.1) {
            const table = s.table.slice();
            assert.deepEqual(dealMore(s), { ok: false, extra: 0 });
            assert.deepEqual(s.table, table);
            claims++;
          }
          const groups = findGroups(s.table);
          const n = s.table.length;
          const deckEmpty = !s.deck.length;
          assert.deepEqual(pick(s, groups[Math.floor(rng() * groups.length)]), { ok: true, extra: 0 });
          // Cards are never added after a pick; a large table shrinks.
          assert.equal(s.table.length, n > 12 || deckEmpty ? n - 3 : n);
        } else {
          const n = s.table.length;
          assert.deepEqual(dealMore(s), { ok: true, extra: 3 });
          assert.equal(s.table.length, n + 3);
        }
        assert.ok(s.table.length <= 21);
      }
      assert.equal(s.wrong, claims);
      assert.equal(s.found.length * 3 + s.table.length, total);
      assert.throws(() => dealMore(s));
    }
  }
});
