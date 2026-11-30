import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LAYOUTS, SETS, TILE_COUNT, freeAmong, fullSet, halfSet, isFree, isStuck, isWon, matchKey, matches, newGame, openPairs, remove,
  shuffleTiles, tilesLeft,
} from "../games/mahjong-solitaire/rules.js";
import { seededRng } from "../common/rng.js";
import * as registered from "../games/mahjong-solitaire/game.js";

const pos = (x, y, z = 0) => ({ x, y, z });
const key = (p) => `${p.x},${p.y},${p.z}`;

test("the set: 144 tiles, four of each match", () => {
  const set = fullSet();
  assert.equal(set.length, TILE_COUNT);
  assert.equal(new Set(set.map((t) => t.id)).size, TILE_COUNT);
  const counts = new Map();
  for (const t of set) counts.set(matchKey(t), (counts.get(matchKey(t)) ?? 0) + 1);
  assert.equal(counts.size, 36);
  assert.ok([...counts.values()].every((n) => n === 4));
});

test("the half set: 72 tiles of Dots and Bamboo, four of each", () => {
  const set = halfSet();
  assert.equal(set.length, TILE_COUNT / 2);
  assert.ok(set.every((t) => t.suit === "D" || t.suit === "B"));
  assert.equal(new Set(set.map(matchKey)).size, 18);
});

test("matching: alike tiles, and any two Flowers or any two Seasons", () => {
  const t = (suit, n, id) => ({ suit, n, id });
  assert.ok(matches(t("D", 5, 1), t("D", 5, 2)));
  assert.ok(!matches(t("D", 5, 1), t("B", 5, 2)));
  assert.ok(!matches(t("W", 1, 1), t("W", 2, 2)));
  assert.ok(matches(t("F", 1, 1), t("F", 3, 2)));
  assert.ok(matches(t("S", 2, 1), t("S", 4, 2)));
  assert.ok(!matches(t("F", 1, 1), t("S", 1, 2)));
  assert.ok(!matches(t("D", 5, 1), t("D", 5, 1)));   // a tile with itself
});

test("layouts: a place for each tile of their set, none overlapping on a level, each upper tile resting on tiles", () => {
  for (const [name, { positions, set }] of Object.entries(LAYOUTS)) {
    const count = SETS[set]().length;
    assert.equal(positions.length, count, name);
    assert.equal(new Set(positions.map(key)).size, count, name);
    for (const a of positions) {
      for (const b of positions) {
        if (a !== b && a.z === b.z) assert.ok(Math.abs(a.x - b.x) >= 2 || Math.abs(a.y - b.y) >= 2, `${name} ${key(a)} ${key(b)}`);
      }
      if (a.z > 0) assert.ok(positions.some((b) => b.z === a.z - 1 && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2), `${name} ${key(a)}`);
    }
  }
});

test("free: nothing on top, even in part, and the left or right side open", () => {
  const row = [pos(0, 0), pos(2, 0), pos(4, 0)];
  assert.ok(freeAmong(row, row[0]));
  assert.ok(!freeAmong(row, row[1]));
  assert.ok(freeAmong(row, row[2]));
  // A neighbor half a row up or down still closes a side.
  assert.ok(!freeAmong([pos(0, 1), pos(2, 0), pos(4, 1)], pos(2, 0)));
  // A whole row apart does not.
  const apart = [pos(0, 2), pos(2, 0), pos(4, 0)];
  assert.ok(freeAmong(apart, apart[1]));
  // A tile on top, even half over, blocks; a tile above but not over does not.
  const base = pos(0, 0);
  assert.ok(!freeAmong([base, pos(1, 1, 1)], base));
  assert.ok(freeAmong([base, pos(2, 0, 1)], base));
  // Tiles above or below do not close a side.
  const mid = pos(2, 0, 1);
  assert.ok(freeAmong([pos(0, 0, 0), mid, pos(4, 0, 0)], mid));
});

test("the Turtle's opening: the top tile, and the ends of rows not closed by the side tiles", () => {
  const s = newGame(seededRng(1), { layout: "turtle" });
  assert.equal(s.tiles.filter((_, i) => isFree(s, i)).length, 35);
});

test("every new deal can be cleared by its solution", () => {
  for (const layout of Object.keys(LAYOUTS)) {
    for (let seed = 1; seed <= 6; seed++) {
      const s = newGame(seededRng(seed), { layout });
      const count = LAYOUTS[layout].positions.length;
      assert.equal(tilesLeft(s).length, count);
      assert.equal(s.solution.length, count / 2);
      for (const [i, j] of s.solution) remove(s, i, j);
      assert.ok(isWon(s));
      assert.ok(!isStuck(s));
    }
  }
});

test("remove: only matching free tiles", () => {
  const s = newGame(seededRng(7));
  const [i, j] = openPairs(s)[0];
  const blocked = s.tiles.findIndex((t, k) => !isFree(s, k) && s.tiles.some((u, m) => m !== k && matches(t, u) && isFree(s, m)));
  const partner = s.tiles.findIndex((u, m) => m !== blocked && matches(s.tiles[blocked], u) && isFree(s, m));
  assert.throws(() => remove(s, blocked, partner), /not free/);
  const other = s.tiles.findIndex((u, m) => isFree(s, m) && !matches(s.tiles[i], u) && m !== i);
  assert.throws(() => remove(s, i, other), /do not match/);
  remove(s, i, j);
  assert.equal(s.tiles[i], null);
  assert.equal(tilesLeft(s).length, TILE_COUNT - 2);
});

test("shuffle keeps the tiles and their places, and counts", () => {
  const s = newGame(seededRng(9));
  for (const [i, j] of s.solution.slice(0, 20)) remove(s, i, j);
  const before = tilesLeft(s).map((t) => t.id).sort((a, b) => a - b);
  const places = s.tiles.map((t) => (t ? key(t) : null));
  shuffleTiles(s, seededRng(2));
  assert.deepEqual(tilesLeft(s).map((t) => t.id).sort((a, b) => a - b), before);
  assert.deepEqual(s.tiles.map((t) => (t ? key(t) : null)), places);
  assert.equal(s.shuffles, 1);
  assert.ok(openPairs(s).length > 0);
});

test("stuck: tiles left but no open pair", () => {
  const s = newGame(seededRng(4));
  const keep = new Set(s.solution[0]);
  s.tiles = s.tiles.map((t, i) => (keep.has(i) ? t : null));
  assert.ok(!isStuck(s));
  // Two unlike tiles side by side: both free, no pair.
  s.tiles[s.solution[0][1]] = { ...s.tiles[s.solution[0][1]], suit: "R", n: 9 };
  assert.ok(isStuck(s));
});

test("the registry module has the rules and a thumbnail", () => {
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(typeof registered.newGame, "function");
});

test("tile styles each give every color the drawings use", async () => {
  const { TILE_STYLES } = await import("../games/mahjong-solitaire/tiles.js");
  const keys = Object.keys(TILE_STYLES.ivory).sort();
  for (const [name, style] of Object.entries(TILE_STYLES)) {
    assert.deepEqual(Object.keys(style).sort(), keys, name);
    assert.equal(style.levels.length, 5, name);
  }
});
