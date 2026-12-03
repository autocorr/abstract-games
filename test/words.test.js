import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { WORDS_URL, COMMON_URL, fromBytes, hasWord, allWords, walk, rootOf, edgeFor, childOf, isWordEnd } from "../common/words/dawg.js";
import { buildDawg } from "../.tools/scripts/build_words.mjs";

const read = (url) => fromBytes(new Uint8Array(zlib.gunzipSync(fs.readFileSync(fileURLToPath(url)))));
const words = read(WORDS_URL);
const common = read(COMMON_URL);

test("a built DAWG holds exactly its words", () => {
  const list = ["ant", "ants", "bat", "bats", "cat", "cats", "tab", "tabs"];
  const d = buildDawg(list);
  assert.deepEqual(allWords(d), list);
  for (const w of ["an", "antsy", "ca", "batss", "x", ""]) assert.equal(hasWord(d, w), false, w);
  // Equal endings share nodes: "-s" after every word is one edge list.
  assert.ok(d.length < 20);
});

test("walking letter by letter matches lookups", () => {
  let at = rootOf(words);
  let e = 0;
  for (const ch of "lute") { e = edgeFor(words, at, ch); at = childOf(e); }
  assert.ok(isWordEnd(e));
  assert.equal(walk(words, "lut"), edgeFor(words, childOf(walk(words, "lu")), "t"));
  assert.equal(walk(words, "qqq"), 0);
});

test("the shipped lists hold ordinary words and leave out rude ones", () => {
  for (const w of ["lute", "faint", "saint", "quiz", "queen", "zebra", "bookworm", "letters", "hexagon"]) assert.ok(hasWord(words, w), w);
  for (const w of ["fuck", "shit", "cunt", "nigger", "penis", "damn", "crap"]) assert.equal(hasWord(words, w), false);
  for (const w of ["butter", "spices", "scatter", "rapier", "farthing", "rapeseed", "cocky"]) assert.ok(hasWord(words, w), w);
  // No proper nouns, abbreviations or short words.
  for (const w of ["paris", "usa", "an", "a"]) assert.equal(hasWord(words, w), false, w);
});

test("the common list is a smaller subset of the full list", () => {
  const all = allWords(words);
  const familiar = allWords(common);
  assert.ok(all.length > 100000);
  assert.ok(familiar.length > 30000 && familiar.length < all.length / 2);
  assert.ok(familiar.every((w) => hasWord(words, w)));
  assert.ok(all.every((w) => /^[a-z]{3,16}$/.test(w)));
  assert.deepEqual(all, [...all].sort());
});
