// Word Chains: the rules. A board of 56 hexagonal letter tiles in 7 columns
// of 8, every other column half a tile lower, so each tile touches up to six
// others. Spell a word of three or more letters along a path of touching
// tiles; its tiles are cleared, the tiles above fall, and new tiles fall in
// from the top.
//
// Burning tiles fall in now and then once you reach level 2, more often at
// higher levels and after short, low-scoring words; the difficulty brings
// them sooner, or (Relaxed) never. After each word, every burning tile
// burns away the tile below it and sinks into its place (a gem tile takes
// more than one turn to burn). A burning tile that reaches the bottom row
// must be used in the next word, or the game ends. Long, high-scoring words
// earn gem tiles, which multiply the score of a word they are in.
//
// The state is plain data (structuredClone copies it) and carries its own
// random number generator, so a game is reproducible from its seed. The
// word lists are not part of the state: functions that need them take a
// dictionary from makeDictionary().

import { allWords, childOf, edgeFor, hasWord, isWordEnd, rootOf } from "../../common/words/dawg.js";

export const COLS = 7;
export const ROWS = 8;
export const CELLS = COLS * ROWS;
export const MIN_LETTERS = 3;
export const MAX_LETTERS = 16;

export const colOf = (i) => Math.floor(i / ROWS);
export const rowOf = (i) => i % ROWS;
export const at = (c, r) => (c >= 0 && c < COLS && r >= 0 && r < ROWS ? c * ROWS + r : -1);

// Odd columns sit half a tile lower than even ones.
export function neighbors(i) {
  const c = colOf(i);
  const r = rowOf(i);
  const side = c % 2 ? [r, r + 1] : [r - 1, r];
  return [at(c, r - 1), at(c, r + 1), at(c - 1, side[0]), at(c - 1, side[1]), at(c + 1, side[0]), at(c + 1, side[1])]
    .filter((n) => n >= 0);
}
export const touching = (a, b) => neighbors(a).includes(b);

// ---- letters ----

// How often each letter falls in ("q" is the Qu tile).
// Vowels are a third of the weight: players use them faster than ordinary
// text does (about 42% of letters played), so a board fed at English's rate
// settled at 39% vowels; at this rate it settles near 34%.
const WEIGHTS = {
  e: 9, a: 7, i: 6, o: 6, n: 6, r: 6, t: 6, s: 5, l: 4, u: 3, d: 4, c: 3, g: 3, h: 3, m: 3,
  b: 2, f: 2, p: 2, w: 2, y: 2, v: 1, k: 1, j: 1, x: 1, q: 1, z: 1,
};
const VOWELS = new Set("aeiou");
const MIN_VOWELS = 0.3;   // fraction of the board: below it only vowels fall in
const MAX_VOWELS = 0.45;  // above it only consonants

// Letter values in four tiers, shown on the tiles as 0-3 dots.
const TIERS = ["aeilnorstu", "bcdgmp", "fhkvwy", "jqxz"];
export const TIER_VALUES = [1, 1.25, 1.5, 2];
export const tierOf = (letter) => TIERS.findIndex((t) => t.includes(letter));
export const letterText = (letter) => (letter === "q" ? "qu" : letter);

// ---- tiles ----

// Gems in increasing value: the score bonus of a word holding one, and
// how many turns a burning tile above it takes to burn it.
export const GEMS = {
  green: { name: "green", bonus: 0.5, armor: 2 },
  gold: { name: "gold", bonus: 1, armor: 3 },
  sapphire: { name: "sapphire", bonus: 1.5, armor: 4 },
  diamond: { name: "diamond", bonus: 2, armor: 5 },
};
export const BONUS_POINTS = [1000, 2000, 4000, 6000, 10000];   // then 10,000 each

// Letters used in words to finish a level.
export const levelGoal = (level) => 20 + 5 * level;

// Difficulties: how many levels ahead the burning tiles come, as if the
// game had started that much later (null: never). The level itself, bonus
// words and scoring are the same in all of them.
export const DIFFICULTIES = {
  relaxed: { name: "Relaxed", ahead: null },
  standard: { name: "Standard", ahead: 0 },
  hard: { name: "Hard", ahead: 5 },
  veryHard: { name: "Very hard", ahead: 12 },
};
export const DEFAULT_DIFFICULTY = "standard";

// Burning tiles. After a word, the game draws up to fireCap(level) times
// (1 at levels 2-5, 2 at 6-9, 3 from 10); each draw that succeeds sets one
// of the tiles falling in to fill the gaps on fire. A draw's chance grows
// with the level (from level 2, sooner at harder difficulties) and falls
// steeply with the word's length, (3 / letters) cubed, and with its score:
// the lowest-scoring word (three plain letters, MIN_POINTS) has the full
// chance, and higher scores taper toward FIRE.floor of it.
export const MIN_POINTS = 150;
export const FIRE = { start: 0.06, step: 0.005, cap: 0.18, scale: 12, lengthPower: 3, floor: 0.25 };
export const SCRAMBLE_FIRES = 3;   // tiles of the top row set on fire by a scramble with fire on the board

const fireLevel = (level, difficulty) => {
  const ahead = DIFFICULTIES[difficulty].ahead;
  return ahead === null ? 0 : level + ahead;
};

// How many draws a word gets.
export function fireCap(level, difficulty = DEFAULT_DIFFICULTY) {
  const l = fireLevel(level, difficulty);
  return l < 2 ? 0 : Math.min(3, 1 + Math.floor((l - 2) / 4));
}

// The chance of each draw after a word of `letters` letters scoring `points`.
export function fireChance(level, letters, points, difficulty = DEFAULT_DIFFICULTY) {
  const l = fireLevel(level, difficulty);
  if (l < 2) return 0;
  const base = Math.min(FIRE.cap, FIRE.start + FIRE.step * (l - 2));
  const length = Math.pow(3 / Math.max(3, letters), FIRE.lengthPower);
  const score = FIRE.floor + (1 - FIRE.floor) * Math.min(1, MIN_POINTS / points);
  return Math.min(1, FIRE.scale * base * length * score);
}

// ---- random numbers (mulberry32, as in common/rng.js, kept in the state) ----

function rand(s) {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (s, list) => list[Math.floor(rand(s) * list.length)];

// A letter drawn by weight, held to vowels or consonants to keep the board balanced.
function drawLetter(s) {
  const tiles = s.board.filter(Boolean);
  const vowels = tiles.filter((t) => VOWELS.has(t.letter)).length;
  const share = tiles.length ? vowels / tiles.length : 0.4;
  const pool = Object.entries(WEIGHTS).filter(([l]) =>
    share < MIN_VOWELS ? VOWELS.has(l) : share > MAX_VOWELS ? !VOWELS.has(l) : true);
  let x = rand(s) * pool.reduce((t, [, w]) => t + w, 0);
  for (const [l, w] of pool) if ((x -= w) < 0) return l;
  return pool[pool.length - 1][0];
}

const newTile = (s, kind = "plain") => ({ id: s.nextId++, letter: drawLetter(s), kind, wear: 0 });

// ---- the dictionary ----

// The word lists a game needs: `words` for checking words, `common` for
// choosing bonus words.
export function makeDictionary(words, common) {
  const pool = allWords(common).filter((w) => w.length >= 5 && w.length <= 7 && /^[^q]*(qu[^q]*)*$/.test(w));
  return { words, common, bonusPool: pool };
}

// ---- a new game ----

export function newGame({ seed = (Math.random() * 2 ** 32) >>> 0, difficulty = DEFAULT_DIFFICULTY } = {}) {
  const s = {
    seed: seed >>> 0,
    difficulty: difficulty in DIFFICULTIES ? difficulty : DEFAULT_DIFFICULTY,
    nextId: 1,
    board: Array(CELLS).fill(null),
    score: 0,
    words: 0,
    turn: 0,
    level: 1,
    progress: 0,         // letters used toward the next level
    bonusWord: null,
    bonusCount: 0,
    bestWord: null,      // { word, points } this game
    warned: [],          // ids of burning tiles that began the turn on the bottom row
    over: false,
  };
  for (let i = 0; i < CELLS; i++) s.board[i] = newTile(s);
  return s;
}

// ---- words ----

export const pathText = (s, path) => path.map((i) => letterText(s.board[i].letter)).join("");

// Why a path is no word yet, or null if it is one.
export function checkPath(s, path, dict) {
  if (!path.length) return "empty";
  if (new Set(path).size !== path.length || path.some((i) => !s.board[i])) return "bad";
  for (let k = 1; k < path.length; k++) if (!touching(path[k - 1], path[k])) return "bad";
  const text = pathText(s, path);
  if (text.length < MIN_LETTERS) return "short";
  if (text.length > MAX_LETTERS || !hasWord(dict.words, text)) return "unknown";
  return null;
}

// The points for spelling `path` (bonus word not included).
export function wordPoints(s, path) {
  const tiles = path.map((i) => s.board[i]);
  const letters = tiles.reduce((t, x) => t + letterText(x.letter).length, 0);
  const value = tiles.reduce((t, x) => t + TIER_VALUES[tierOf(x.letter)], 0);
  const length = letters <= 3 ? 1 : 2 + 0.5 * (letters - 4);
  const gems = tiles.reduce((t, x) => t + (GEMS[x.kind]?.bonus ?? 0), 0);
  return 10 * Math.round(5 * value * length * (1 + gems));
}

// The gem a word earns.
export function gemFor(letters, points) {
  if (points >= 4000) return "diamond";
  if (letters >= 6 && points >= 2000) return "sapphire";
  if (letters >= 5 && points >= 1000) return "gold";
  if (letters >= 5) return "green";
  return null;
}

// Clear `ids`, let each column's tiles fall, and fill the gaps from the top.
// Returns the new tiles.
function collapse(s, ids) {
  const gone = new Set(ids);
  const fresh = [];
  for (let c = 0; c < COLS; c++) {
    const kept = [];
    for (let r = ROWS - 1; r >= 0; r--) {
      const t = s.board[at(c, r)];
      if (t && !gone.has(t.id)) kept.push(t);
    }
    for (let r = ROWS - 1; r >= 0; r--) s.board[at(c, r)] = kept[ROWS - 1 - r] ?? null;
  }
  // New letters are drawn once the survivors have settled, so the vowel balance sees them.
  for (let c = 0; c < COLS; c++) {
    for (let r = ROWS - 1; r >= 0; r--) {
      if (s.board[at(c, r)]) continue;
      const t = newTile(s);
      s.board[at(c, r)] = t;
      fresh.push(t);
    }
  }
  return fresh;
}

// Each burning tile burns the tile below it, unless that one burns too.
// A burning tile on the bottom row ends the game if it began the turn there.
// Returns the ids of the tiles burned away.
function burn(s) {
  const burned = [];
  for (let c = 0; c < COLS; c++) {
    for (let r = ROWS - 1; r >= 0; r--) {
      const t = s.board[at(c, r)];
      if (!t || t.kind !== "fire" || t.fresh) continue;
      if (r === ROWS - 1) {
        if (s.warned.includes(t.id)) s.over = true;
        continue;
      }
      const below = s.board[at(c, r + 1)];
      if (below.kind === "fire") continue;
      below.wear++;
      if (below.wear >= (GEMS[below.kind]?.armor ?? 1)) burned.push(below.id);
    }
  }
  if (burned.length) collapse(s, burned);
  for (const t of s.board) delete t.fresh;
  s.warned = s.board.filter((t, i) => t.kind === "fire" && rowOf(i) === ROWS - 1).map((t) => t.id);
  return burned;
}

// Pick a bonus word unlike the last.
function newBonusWord(s, dict) {
  if (!dict?.bonusPool.length) return null;
  let w;
  do w = pick(s, dict.bonusPool); while (w === s.bonusWord && dict.bonusPool.length > 1);
  return w;
}

// Spell the word along `path`. Returns null if it is no word, else what
// happened, in stages for the page to show one after another: the word's
// tiles cleared and the board refilled, then the burning.
export function playWord(s, path, dict) {
  if (s.over || checkPath(s, path, dict)) return null;
  const text = pathText(s, path);
  const points = wordPoints(s, path);
  let bonus = 0;
  if (s.bonusWord && text === s.bonusWord) {
    bonus = BONUS_POINTS[Math.min(s.bonusCount, BONUS_POINTS.length - 1)];
    s.bonusCount++;
    s.bonusWord = newBonusWord(s, dict);
  }
  s.score += points + bonus;
  s.words++;
  s.turn++;
  if (!s.bestWord || points + bonus > s.bestWord.points) s.bestWord = { word: text, points: points + bonus };
  const levelBefore = s.level;
  s.progress += text.length;
  while (s.progress >= levelGoal(s.level)) s.progress -= levelGoal(s.level++);
  if (s.level >= 2 && !s.bonusWord) s.bonusWord = newBonusWord(s, dict);

  const ids = path.map((i) => s.board[i].id);
  const fresh = collapse(s, ids);
  const gem = gemFor(text.length, points);
  const chance = fireChance(s.level, text.length, points, s.difficulty);
  const spare = fresh.slice();
  let fire = 0;
  for (let k = fireCap(s.level, s.difficulty); k > 0 && spare.length; k--) {
    if (rand(s) >= chance) continue;
    const t = spare.splice(Math.floor(rand(s) * spare.length), 1)[0];
    t.kind = "fire";
    t.fresh = true;
    fire++;
  }
  if (gem === "green" && spare.length) spare[Math.floor(rand(s) * spare.length)].kind = "green";
  else if (gem && gem !== "green") {
    const plain = s.board.filter((t) => t.kind === "plain");
    if (plain.length) pick(s, plain).kind = gem;
  }
  const afterWord = structuredClone(s.board);
  const burned = burn(s);
  return {
    word: text, points, bonus, gem, fire, levelUp: s.level > levelBefore,
    stages: [{ gone: ids, board: afterWord }, { gone: burned, board: structuredClone(s.board) }],
  };
}

// Set `n` tiles on fire, each in the highest row that still has a tile not
// burning: the top row until it is all burning, then the second, and so on.
export function igniteTop(s, n) {
  for (let k = 0; k < n; k++) {
    let open = [];
    for (let row = 0; row < ROWS && !open.length; row++) open = s.board.filter((t, i) => t.kind !== "fire" && rowOf(i) === row);
    if (!open.length) return;
    const t = pick(s, open);
    t.kind = "fire";
    t.wear = 0;
  }
}

// Give every tile a new letter; gems become plain tiles. With burning tiles
// on the board it costs a turn: they burn, and then SCRAMBLE_FIRES tiles of
// the top row catch fire (of the second row only once the top row is all
// burning), which burn from the next turn.
export function scramble(s) {
  if (s.over) return null;
  const fires = s.board.filter((t) => t.kind === "fire");
  const old = s.board;
  s.board = Array(CELLS).fill(null);
  old.forEach((t, i) => { if (t.kind === "fire") s.board[i] = t; });
  old.forEach((t, i) => { if (t.kind !== "fire") s.board[i] = { ...t, letter: drawLetter(s), kind: "plain", wear: 0 }; });
  const afterScramble = structuredClone(s.board);
  let burned = [];
  if (fires.length) {
    s.turn++;
    burned = burn(s);
    igniteTop(s, SCRAMBLE_FIRES);
  }
  return { costly: fires.length > 0, stages: [{ gone: [], board: afterScramble }, { gone: burned, board: structuredClone(s.board) }] };
}

// ---- finding words ----

// Every word on the board: [{ path, word, points }], best first. With
// `limit`, stops after that many paths have been tried.
export function findWords(s, dict, { limit = Infinity } = {}) {
  const d = dict.words;
  const found = new Map();   // word -> best { path, word, points }
  const used = new Uint8Array(CELLS);
  const path = [];
  let tries = 0;
  const go = (i, node, text) => {
    if (tries++ > limit) return;
    const letters = letterText(s.board[i].letter);
    let e = 0;
    let n = node;
    for (const ch of letters) {
      e = edgeFor(d, n, ch);
      if (!e) return;
      n = childOf(e);
    }
    const word = text + letters;
    used[i] = 1;
    path.push(i);
    if (isWordEnd(e) && word.length >= MIN_LETTERS) {
      const points = wordPoints(s, path);
      const was = found.get(word);
      if (!was || points > was.points) found.set(word, { path: path.slice(), word, points });
    }
    if (n && word.length < MAX_LETTERS) for (const j of neighbors(i)) if (!used[j]) go(j, n, word);
    path.pop();
    used[i] = 0;
  };
  for (let i = 0; i < CELLS; i++) if (s.board[i]) go(i, rootOf(d), "");
  return [...found.values()].sort((a, b) => b.points - a.points || b.word.length - a.word.length || (a.word < b.word ? -1 : 1));
}

// A word to suggest: the best one that uses a burning tile on the bottom
// row if there is one, else the best on the board; null if none.
export function hintWord(s, dict) {
  const all = findWords(s, dict);
  const danger = new Set(s.board.map((t, i) => (t.kind === "fire" && rowOf(i) === ROWS - 1 ? i : -1)).filter((i) => i >= 0));
  return all.find((w) => w.path.some((i) => danger.has(i))) ?? all[0] ?? null;
}

// The burning tiles on the bottom row.
export const endangered = (s) => s.board.filter((t, i) => t.kind === "fire" && rowOf(i) === ROWS - 1).map((t) => t.id);
