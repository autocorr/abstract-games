import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { WORDS_URL, COMMON_URL, fromBytes } from "../common/words/dawg.js";
import {
  COLS, ROWS, CELLS, at, colOf, rowOf, neighbors, touching, newGame, makeDictionary, checkPath, wordPoints,
  playWord, scramble, findWords, hintWord, gemFor, fireChance, fireCap, levelGoal, BONUS_POINTS, GEMS, DIFFICULTIES, SCRAMBLE_FIRES, igniteTop,
} from "../games/word-chains/rules.js";
import * as registered from "../games/word-chains/game.js";

const read = (url) => fromBytes(new Uint8Array(zlib.gunzipSync(fs.readFileSync(fileURLToPath(url)))));
const dict = makeDictionary(read(WORDS_URL), read(COMMON_URL));

// A state whose board reads, column by column top to bottom, from `cols`
// (seven strings of eight letters; an upper-case letter is a burning tile).
function fromCols(cols, opts = {}) {
  const s = newGame({ seed: 1, ...opts });
  let id = 1000;
  s.board = cols.flatMap((col) => [...col].map((ch) => ({
    id: id++, letter: ch.toLowerCase(), kind: ch === ch.toUpperCase() ? "fire" : "plain", wear: 0,
  })));
  assert.equal(s.board.length, CELLS);
  return s;
}
const quiet = () => Array.from({ length: COLS }, () => "eeeeeeee");

test("the board is seven columns of eight hexagons, odd columns half a tile lower", () => {
  assert.equal(CELLS, 56);
  // A tile in an even column touches the tile above-left and left in odd ones.
  assert.deepEqual(neighbors(at(2, 3)).sort((a, b) => a - b), [at(1, 2), at(1, 3), at(2, 2), at(2, 4), at(3, 2), at(3, 3)].sort((a, b) => a - b));
  assert.deepEqual(neighbors(at(1, 3)).sort((a, b) => a - b), [at(0, 3), at(0, 4), at(1, 2), at(1, 4), at(2, 3), at(2, 4)].sort((a, b) => a - b));
  assert.equal(neighbors(at(0, 0)).length, 2);
  assert.equal(neighbors(at(1, 0)).length, 5);
  for (let i = 0; i < CELLS; i++) for (const j of neighbors(i)) assert.ok(touching(j, i), `${i} ${j}`);
});

test("new boards are full, balanced and reproducible", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = newGame({ seed });
    assert.ok(s.board.every((t) => t && t.kind === "plain"));
    const vowels = s.board.filter((t) => "aeiou".includes(t.letter)).length;
    assert.ok(vowels >= 14 && vowels <= 30, `${vowels}`);
    assert.ok(findWords(s, dict).length > 20);
  }
  assert.deepEqual(newGame({ seed: 9 }), newGame({ seed: 9 }));
});

test("a word is a path of touching tiles spelling a listed word of three or more letters", () => {
  const cols = quiet();
  cols[0] = "eeeeeeel"; cols[1] = "eeeeeeut"; cols[2] = "eeeeeeee";
  const s = fromCols(cols);
  const lute = [at(0, 7), at(1, 6), at(1, 7), at(2, 7)];
  assert.equal(checkPath(s, lute, dict), null);
  assert.equal(checkPath(s, [at(0, 7), at(1, 6)], dict), "short");
  assert.equal(checkPath(s, [at(0, 7), at(1, 7), at(1, 6)], dict), "unknown");          // "ltu"
  assert.equal(checkPath(s, [at(0, 7), at(2, 7), at(1, 7)], dict), "bad");              // not touching
  assert.equal(checkPath(s, [at(1, 6), at(1, 7), at(1, 6)], dict), "bad");              // a tile twice
});

test("the Qu tile counts as two letters", () => {
  const cols = quiet();
  cols[0] = "eeeeeqit";   // "q" + "i" + "t" = "quit", reading down
  const s = fromCols(cols);
  const path = [at(0, 5), at(0, 6), at(0, 7)];
  assert.equal(checkPath(s, path, dict), null);
  // q (2) + i (1) + t (1), 4 letters: 5 x 4 x 2 x 10 = 400.
  assert.equal(wordPoints(s, path), 400);
});

test("a word needs three tiles, so Qu cannot make a three-letter word on two", () => {
  const cols = quiet();
  cols[0] = "eeeeeeqa";   // "qua" on two tiles
  cols[1] = "eeeeeeit";
  const s = fromCols(cols);
  assert.equal(checkPath(s, [at(0, 6), at(0, 7)], dict), "short");
  assert.ok(!findWords(s, dict).some((w) => w.path.length < 3));
  // Three tiles with Qu are fine: q-i-t is "quit".
  assert.equal(checkPath(s, [at(0, 6), at(1, 6), at(1, 7)], dict), null);
});

test("scores grow with length and rarer letters, and gems multiply them", () => {
  const s = fromCols(["fanieeee", "eeeeeeee", ...quiet().slice(2)]);
  const fan = [at(0, 0), at(0, 1), at(0, 2)];
  // f 1.5 + a 1 + n 1 = 3.5, three letters: 5 x 3.5 x 1 x 10 = 175 -> 180.
  assert.equal(wordPoints(s, fan), 180);
  s.board[at(0, 1)].kind = "green";
  assert.equal(wordPoints(s, fan), 10 * Math.round(5 * 3.5 * 1.5));
  s.board[at(0, 2)].kind = "diamond";
  assert.equal(wordPoints(s, fan), 10 * Math.round(5 * 3.5 * (1 + GEMS.green.bonus + GEMS.diamond.bonus)));
  assert.equal(gemFor(4, 5000), "diamond");
  assert.equal(gemFor(6, 2500), "sapphire");
  assert.equal(gemFor(5, 2500), "gold");
  assert.equal(gemFor(5, 600), "green");
  assert.equal(gemFor(4, 900), null);
});

test("cleared tiles let the column fall and new tiles fill in from the top", () => {
  const cols = quiet();
  cols[3] = "abcdecat";
  const s = fromCols(cols);
  const ids = s.board.slice(at(3, 0), at(3, 5)).map((t) => t.id);
  const r = playWord(s, [at(3, 5), at(3, 6), at(3, 7)], dict);   // "cat"
  assert.equal(r.word, "cat");
  assert.equal(s.score, r.points);
  assert.deepEqual(s.board.slice(at(3, 3), at(3, 7) + 1).map((t) => t.id), ids);
  assert.ok(s.board.slice(at(3, 0), at(3, 3)).every((t) => t.id < 1000), "new tiles on top");
  assert.equal(playWord(s, [at(0, 0), at(0, 1)], dict), null);
});

test("burning tiles burn the tile below each turn, and end the game unused on the bottom row", () => {
  const cols = quiet();
  cols[0] = "eEeeeeee";  // a burning tile on row 1
  cols[4] = "eeeeecat";
  const s = fromCols(cols);
  const fireId = s.board[at(0, 1)].id;
  const below = s.board[at(0, 2)].id;
  playWord(s, [at(4, 5), at(4, 6), at(4, 7)], dict);
  assert.equal(s.board[at(0, 2)].id, fireId, "the fire sank one row");
  assert.ok(!s.board.some((t) => t.id === below), "the tile below burned");
  // Burning down to the bottom row: five more turns.
  for (let k = 0; k < 5; k++) {
    s.board[at(4, 5)].letter = "c"; s.board[at(4, 6)].letter = "a"; s.board[at(4, 7)].letter = "t";
    s.board.forEach((t) => { if (t.kind === "fire" && t.id !== fireId) t.kind = "plain"; });
    playWord(s, [at(4, 5), at(4, 6), at(4, 7)], dict);
  }
  assert.equal(s.board[at(0, 7)].id, fireId);
  assert.deepEqual(s.warned, [fireId]);
  assert.equal(s.over, false);
  // One more word without it ends the game.
  s.board[at(4, 5)].letter = "c"; s.board[at(4, 6)].letter = "a"; s.board[at(4, 7)].letter = "t";
  s.board.forEach((t) => { if (t.kind === "fire" && t.id !== fireId) t.kind = "plain"; });
  playWord(s, [at(4, 5), at(4, 6), at(4, 7)], dict);
  assert.equal(s.over, true);
});

test("using a burning tile on the bottom row saves the game", () => {
  const cols = quiet();
  cols[0] = "eeeeecaT";   // "cat" with a burning t on the bottom row
  const s = fromCols(cols);
  s.warned = [s.board[at(0, 7)].id];
  playWord(s, [at(0, 5), at(0, 6), at(0, 7)], dict);
  assert.equal(s.over, false);
});

test("a burning tile does not burn another, and gems take longer to burn", () => {
  const cols = quiet();
  cols[0] = "eEEeeeee";
  cols[1] = "eEeeeeee";
  cols[4] = "eeeeecat";
  const s = fromCols(cols);
  s.board[at(1, 2)].kind = "gold";
  const upper = s.board[at(0, 1)].id;
  const gold = s.board[at(1, 2)].id;
  playWord(s, [at(4, 5), at(4, 6), at(4, 7)], dict);
  assert.equal(s.board[at(0, 2)].id, upper, "the upper fire sank only into the lower one's old place");
  assert.equal(s.board.find((t) => t.id === gold).wear, 1);
  assert.equal(s.board[at(1, 2)].id, gold);
});

test("levels, burning-tile odds and bonus words", () => {
  assert.equal(fireChance(1, 3, 150), 0);
  assert.equal(fireCap(1), 0);
  assert.ok(fireChance(2, 3, 150) > 0);
  assert.ok(fireChance(9, 3, 150) > fireChance(2, 3, 150));
  // Short words are punished: the chance falls steeply with length, and with score.
  assert.ok(fireChance(5, 3, 300) > fireChance(5, 4, 300));
  assert.ok(fireChance(5, 4, 300) > 2 * fireChance(5, 6, 300));
  assert.ok(fireChance(5, 3, 150) > fireChance(5, 3, 300));
  assert.ok(fireChance(5, 8, 100000) > 0);
  assert.equal(fireChance(5, 3, 100), fireChance(5, 3, 150));
  // One draw a word at first, up to three.
  assert.deepEqual([2, 5, 6, 9, 10, 40].map((l) => fireCap(l)), [1, 1, 2, 2, 3, 3]);
  const s = newGame({ seed: 3 });
  assert.equal(s.bonusWord, null);
  let words = 0;
  while (s.level < 2 && words++ < 200) {
    const w = findWords(s, dict)[0];
    playWord(s, w.path, dict);
  }
  assert.equal(s.level, 2);
  assert.ok(s.bonusWord && dict.bonusPool.includes(s.bonusWord));
  assert.ok(levelGoal(2) > levelGoal(1));
  assert.deepEqual(BONUS_POINTS.slice(0, 2), [1000, 2000]);
});

test("difficulties bring burning tiles never, from level 2, or levels ahead", () => {
  for (let level = 1; level < 30; level++) {
    for (const pts of [150, 400, 5000]) assert.equal(fireChance(level, 3, pts, "relaxed"), 0);
    assert.equal(fireCap(level, "relaxed"), 0);
  }
  assert.equal(fireChance(1, 3, 150, "standard"), 0);
  const { hard, veryHard } = DIFFICULTIES;
  assert.equal(fireChance(1, 4, 300, "hard"), fireChance(1 + hard.ahead, 4, 300, "standard"));
  assert.equal(fireChance(1, 4, 300, "veryHard"), fireChance(1 + veryHard.ahead, 4, 300, "standard"));
  assert.equal(fireCap(1, "veryHard"), fireCap(1 + veryHard.ahead, "standard"));
  assert.ok(fireChance(1, 4, 300, "veryHard") > fireChance(1, 4, 300, "hard"));
  assert.equal(newGame({ seed: 1, difficulty: "hard" }).difficulty, "hard");
  assert.equal(newGame({ seed: 1, difficulty: "nonsense" }).difficulty, "standard");
  assert.deepEqual(Object.keys(DIFFICULTIES), ["relaxed", "standard", "hard", "veryHard"]);
  // A relaxed game of short words never sees fire.
  const s = newGame({ seed: 4, difficulty: "relaxed" });
  for (let k = 0; k < 120; k++) {
    const ws = findWords(s, dict);
    playWord(s, ws[ws.length - 1].path, dict);
    assert.ok(!s.board.some((t) => t.kind === "fire"));
  }
  assert.ok(s.level > 5 && !s.over);
});

test("a word brings at most the cap of burning tiles, among the tiles that fill the gaps", () => {
  let most = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const s = newGame({ seed, difficulty: "veryHard" });
    s.level = 30;
    const before = new Set(s.board.map((t) => t.id));
    const w = findWords(s, dict).at(-1);
    const r = playWord(s, w.path, dict);
    const fires = s.board.filter((t) => t.kind === "fire");
    assert.equal(r.fire, fires.length, "nothing else was burning");
    assert.ok(fires.length <= fireCap(30, "veryHard"));
    assert.ok(fires.every((t) => !before.has(t.id)), "only new tiles catch fire");
    most = Math.max(most, fires.length);
  }
  assert.ok(most >= 2);
});

test("spelling the bonus word scores its bonus", () => {
  const cols = quiet();
  cols[0] = "eeestone";
  const s = fromCols(cols);
  s.bonusWord = "stone";
  const r = playWord(s, [at(0, 3), at(0, 4), at(0, 5), at(0, 6), at(0, 7)], dict);
  assert.equal(r.bonus, 1000);
  assert.equal(s.score, r.points + 1000);
  assert.equal(s.bonusCount, 1);
  assert.notEqual(s.bonusWord, "stone");
});

test("scramble gives new letters, keeps burning tiles and costs a turn only with them", () => {
  const s = newGame({ seed: 5 });
  s.board[at(2, 2)].kind = "green";
  const before = s.board.map((t) => t.id);
  const r = scramble(s);
  assert.equal(r.costly, false);
  assert.deepEqual(s.board.map((t) => t.id), before);
  assert.ok(s.board.every((t) => t.kind === "plain"));
  s.board[at(3, 1)].kind = "fire";
  const fire = s.board[at(3, 1)].id;
  const r2 = scramble(s);
  assert.equal(r2.costly, true);
  assert.equal(s.board[at(3, 2)].id, fire, "the fire burned a row down");
  const lit = s.board.filter((t, i) => t.kind === "fire" && t.id !== fire);
  assert.equal(lit.length, SCRAMBLE_FIRES);
  assert.ok(s.board.every((t, i) => t.kind !== "fire" || t.id === fire || rowOf(i) === 0), "new fire on the top row");
  // They burn from the next turn, not this one.
  for (let c = 0; c < COLS; c++) if (s.board[at(c, 0)].kind === "fire") assert.equal(s.board[at(c, 1)].wear, 0);
});

test("a scramble sets the second row on fire only once the top row is all burning", () => {
  const s = newGame({ seed: 6 });
  for (let c = 0; c < COLS - 2; c++) s.board[at(c, 0)].kind = "fire";
  igniteTop(s, 3);   // two top-row tiles left, then one in the second row
  const fireRows = (row) => s.board.filter((t, i) => t.kind === "fire" && rowOf(i) === row).length;
  assert.equal(fireRows(0), COLS);
  assert.equal(fireRows(1), 1);
  assert.equal(s.board.filter((t) => t.kind === "fire").length, COLS + 1);
});

test("hints find the best word, preferring one that saves a burning tile", () => {
  const s = newGame({ seed: 8 });
  const all = findWords(s, dict);
  assert.ok(all.length);
  for (const w of all.slice(0, 50)) assert.equal(checkPath(s, w.path, dict), null, w.word);
  assert.equal(hintWord(s, dict).word, all[0].word);
  const bottom = at(3, ROWS - 1);
  s.board[bottom].kind = "fire";
  const h = hintWord(s, dict);
  if (all.some((w) => w.path.includes(bottom))) assert.ok(h.path.includes(bottom));
});

test("seeded games are reproducible and long games end", () => {
  for (let seed = 1; seed <= 5; seed++) {
    const a = newGame({ seed });
    const b = newGame({ seed });
    let turns = 0;
    while (!a.over && turns++ < 400) {
      // Play the shortest word on the board, so burning tiles pile up.
      const words = findWords(a, dict).filter((w) => !w.path.some((i) => a.board[i].kind === "fire"));
      if (!words.length) { scramble(a); scramble(b); continue; }
      const w = words[words.length - 1];
      playWord(a, w.path, dict);
      playWord(b, w.path, dict);
    }
    assert.deepEqual(a, b);
    assert.ok(a.over, `seed ${seed} still going after ${turns} turns`);
  }
});

test("the registry module exports the rules and a thumbnail", () => {
  assert.equal(typeof registered.newGame, "function");
  assert.equal(typeof registered.thumbnail, "function");
  assert.equal(colOf(at(4, 6)), 4);
  assert.equal(rowOf(at(4, 6)), 6);
});
