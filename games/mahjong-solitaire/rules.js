// Mahjong Solitaire: the rules, with no DOM.
//
// A layout is a list of tile positions { x, y, z } in half-tile units: a
// tile covers x to x + 2 and y to y + 2 on level z, so tiles may sit half a
// tile out of line with the ones beside or below them. A tile is
// { id, suit, n, x, y, z }: suit "D" (Dots), "B" (Bamboo), "C"
// (Characters), "W" (Winds, n 1-4 for East, South, West, North), "R"
// (Dragons, n 1-3 for Red, Green, White), "F" (Flowers) or "S" (Seasons),
// n 1-9 in the suits and 1-4 in the Flowers and Seasons.
//
// A game is its layout's name, the tiles (null once taken off), and the
// shuffles used. The page keeps everything else.

import { shuffle as shuffleArray } from "../../common/rng.js";

export const TILE_COUNT = 144;

// The tiles of a set: four of each suit tile, Wind and Dragon, and one of
// each Flower and Season. The half set is the 72 tiles of Dots and Bamboo.
export function fullSet() {
  const set = [];
  const add = (suit, n, copies) => { for (let k = 0; k < copies; k++) set.push({ id: set.length, suit, n }); };
  for (const suit of ["D", "B", "C"]) for (let n = 1; n <= 9; n++) add(suit, n, 4);
  for (let n = 1; n <= 4; n++) add("W", n, 4);
  for (let n = 1; n <= 3; n++) add("R", n, 4);
  for (const suit of ["F", "S"]) for (let n = 1; n <= 4; n++) add(suit, n, 1);
  return set;
}

export const halfSet = () => fullSet().filter((t) => t.suit === "D" || t.suit === "B");

export const SETS = { full: fullSet, half: halfSet };

// Two tiles match if they are alike, or both Flowers, or both Seasons.
export const matchKey = (t) => (t.suit === "F" || t.suit === "S" ? t.suit : `${t.suit}${t.n}`);
export const matches = (a, b) => !!a && !!b && a.id !== b.id && matchKey(a) === matchKey(b);

const SUIT_NAMES = { D: "Dots", B: "Bamboo", C: "Characters" };
const WIND_NAMES = ["East", "South", "West", "North"];
const DRAGON_NAMES = ["Red", "Green", "White"];
const SEASON_NAMES = ["Spring", "Summer", "Autumn", "Winter"];
const FLOWER_NAMES = ["Plum", "Orchid", "Chrysanthemum", "Bamboo"];

export function tileName(t) {
  if (t.suit in SUIT_NAMES) return `${t.n} of ${SUIT_NAMES[t.suit]}`;
  if (t.suit === "W") return `${WIND_NAMES[t.n - 1]} Wind`;
  if (t.suit === "R") return `${DRAGON_NAMES[t.n - 1]} Dragon`;
  if (t.suit === "F") return `${FLOWER_NAMES[t.n - 1]} (Flower)`;
  return `${SEASON_NAMES[t.n - 1]} (Season)`;
}

// ---- layouts ----

// Rows of whole tiles: level z, row r, from column c0 to c1, at a
// half-tile offset (dx, dy).
function block(out, z, c0, c1, r0, r1, dx = 0, dy = 0) {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ x: 2 * c + dx, y: 2 * r + dy, z });
}

function turtle() {
  const p = [];
  // The ground floor: eight rows of 12, 8, 10, 12, 12, 10, 8 and 12 tiles,
  // with one tile beyond the left end and two beyond the right, between the
  // middle rows.
  [[1, 12], [3, 10], [2, 11], [1, 12], [1, 12], [2, 11], [3, 10], [1, 12]]
    .forEach(([c0, c1], r) => block(p, 0, c0, c1, r, r));
  block(p, 0, 0, 0, 3, 3, 0, 1);
  block(p, 0, 13, 14, 3, 3, 0, 1);
  block(p, 1, 4, 9, 1, 6);
  block(p, 2, 5, 8, 2, 5);
  block(p, 3, 6, 7, 3, 4);
  block(p, 4, 6, 6, 3, 3, 1, 1);
  return p;
}

// A small pile for a phone held upright: 6 by 7 tiles, with a band of 5 by
// 4 half a tile out of line across the middle, so that it covers the ends of
// the rows beneath it, then 4 by 2, with two tiles on top. Few tiles start
// free, which keeps a game this short from being easy.
function pagoda() {
  const p = [];
  block(p, 0, 0, 5, 0, 6);
  block(p, 1, 0, 4, 0, 3, 1, 3);
  block(p, 2, 1, 4, 0, 1, 0, 5);
  p.push({ x: 3, y: 6, z: 3 }, { x: 7, y: 6, z: 3 });
  return p;
}

function ziggurat() {
  const p = [];
  block(p, 0, 0, 10, 0, 6);
  block(p, 1, 1, 9, 1, 5);
  block(p, 2, 2, 8, 2, 4);
  block(p, 3, 5, 5, 3, 3);
  return p;
}

// An easy layout: six small piles apart from each other, each 4 by 4 tiles,
// then 3 by 2, with 2 on top, so that many short rows have open ends.
function islands() {
  const p = [];
  for (const dy of [0, 10]) {
    for (const dx of [0, 10, 20]) {
      block(p, 0, 0, 3, 0, 3, dx, dy);
      block(p, 1, 0, 2, 0, 1, dx + 1, dy + 2);
      block(p, 2, 0, 1, 0, 0, dx + 2, dy + 3);
    }
  }
  return p;
}

// A hard layout: 12 by 6 tiles under 11 by 5 half a tile out of line both
// ways, which covers every tile of the ground floor, then 8 by 2, with one
// tile on top.
function citadel() {
  const p = [];
  block(p, 0, 0, 11, 0, 5);
  block(p, 1, 0, 10, 0, 4, 1, 1);
  block(p, 2, 2, 9, 0, 1, 0, 4);
  p.push({ x: 11, y: 5, z: 3 });
  return p;
}

// An easy layout for a phone held upright: four towers of 3 by 3 tiles with
// 2 by 2 on top, joined in the middle by a bridge of 7 by 2 with 6 on top,
// half a tile out of line.
function towers() {
  const p = [];
  for (const [dx, dy] of [[0, 0], [8, 0], [0, 10], [8, 10]]) {
    block(p, 0, 0, 2, 0, 2, dx, dy);
    block(p, 1, 0, 1, 0, 1, dx + 1, dy + 1);
  }
  block(p, 0, 0, 6, 3, 4);
  block(p, 1, 0, 5, 0, 0, 1, 7);
  return p;
}

// An easy layout for a phone held upright: three pillars, each 2 tiles wide
// and 7 high, with 2 by 4 and then 2 by 1 on top, half a tile apart.
function pillars() {
  const p = [];
  for (const dx of [0, 5, 10]) {
    block(p, 0, 0, 1, 0, 6, dx);
    block(p, 1, 0, 1, 0, 3, dx, 3);
    block(p, 2, 0, 1, 0, 0, dx, 6);
  }
  return p;
}

// Rows of `widths` tiles on level z, from row r0 down, each centered on the
// line x = 6, so that rows of odd and even widths sit half a tile out of line.
function centeredRows(out, z, r0, widths) {
  widths.forEach((w, k) => block(out, z, 0, w - 1, r0 + k, r0 + k, 6 - w));
}

// A layout for a phone held upright, shaped like a paper lantern: rows of
// 2, 4, 6, 6, 6, 6, 4 and 2 tiles, then rows of 3, 5, 5, 5, 5 and 3 half a
// tile out of line, then 4 by 2, with two tiles on top.
function lantern() {
  const p = [];
  centeredRows(p, 0, 0, [2, 4, 6, 6, 6, 6, 4, 2]);
  centeredRows(p, 1, 1, [3, 5, 5, 5, 5, 3]);
  centeredRows(p, 2, 3, [4, 4]);
  block(p, 3, 0, 1, 0, 0, 4, 7);
  return p;
}

// A hard layout for a phone held upright: two peaks joined by a row of 4
// tiles. Each peak is 6 by 3 tiles, then 5 by 2 half a tile out of line,
// then 4, with two tiles on top.
function twins() {
  const p = [];
  for (const dy of [0, 8]) {
    block(p, 0, 0, 5, 0, 2, 0, dy);
    block(p, 1, 0, 4, 0, 1, 1, dy + 1);
    block(p, 2, 0, 3, 0, 0, 2, dy + 2);
    block(p, 3, 0, 1, 0, 0, 4, dy + 2);
  }
  block(p, 0, 1, 4, 3, 3);
  return p;
}

// Each layout names the set of tiles it holds. They are listed from easier
// to harder, those with the full set first.
export const LAYOUTS = {
  islands: { name: "Islands", set: "full", positions: islands() },
  turtle: { name: "Turtle", set: "full", positions: turtle() },
  ziggurat: { name: "Ziggurat", set: "full", positions: ziggurat() },
  citadel: { name: "Citadel", set: "full", positions: citadel() },
  towers: { name: "Towers", set: "half", positions: towers() },
  pillars: { name: "Pillars", set: "half", positions: pillars() },
  lantern: { name: "Lantern", set: "half", positions: lantern() },
  pagoda: { name: "Pagoda", set: "half", positions: pagoda() },
  twins: { name: "Twins", set: "half", positions: twins() },
};
export const DEFAULT_LAYOUT = "turtle";

// ---- free tiles ----

// Whether tile or position `a` is on top of `b`: on the level above, and
// overlapping it.
const covers = (a, b) => a.z === b.z + 1 && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
// Whether `a` is beside `b` on the left (side -1) or right (side 1).
const beside = (a, b, side) => a.z === b.z && a.x === b.x + 2 * side && Math.abs(a.y - b.y) < 2;

// Whether position `p` is free among `present`: no tile on top of it, and
// no tile beside it on at least one of its left and right sides.
export function freeAmong(present, p) {
  let left = false;
  let right = false;
  for (const q of present) {
    if (q === p) continue;
    if (covers(q, p)) return false;
    if (beside(q, p, -1)) left = true;
    else if (beside(q, p, 1)) right = true;
  }
  return !(left && right);
}

export const tilesLeft = (s) => s.tiles.filter(Boolean);
export const isFree = (s, i) => !!s.tiles[i] && freeAmong(tilesLeft(s), s.tiles[i]);
export const freeTiles = (s) => { const left = tilesLeft(s); return left.filter((t) => freeAmong(left, t)); };

// Every pair of free tiles that match, as [i, j] tile indexes.
export function openPairs(s) {
  const free = freeTiles(s);
  const out = [];
  for (let a = 0; a < free.length; a++) {
    for (let b = a + 1; b < free.length; b++) {
      if (matches(free[a], free[b])) out.push([s.tiles.indexOf(free[a]), s.tiles.indexOf(free[b])]);
    }
  }
  return out;
}

export const isWon = (s) => s.tiles.every((t) => t === null);
export const isStuck = (s) => !isWon(s) && openPairs(s).length === 0;

// ---- dealing ----

// Pairs of matching tiles from `tiles`, in random order.
function pairUp(tiles, rng) {
  const byKey = new Map();
  for (const t of shuffleArray([...tiles], rng)) {
    const key = matchKey(t);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(t);
  }
  const pairs = [];
  for (const group of byKey.values()) for (let k = 0; k + 1 < group.length; k += 2) pairs.push([group[k], group[k + 1]]);
  return shuffleArray(pairs, rng);
}

// Lay `tiles` on `positions` so that they can all be taken off: take pairs
// of free positions off the full layout until none is left, and give each
// pair a pair of matching tiles. Taking the tiles off in the same order
// clears the layout. Returns the placed tiles in position order, with the
// order they can be taken off in, or null if every try got stuck.
function solvableDeal(positions, tiles, rng, tries = 200) {
  for (let t = 0; t < tries; t++) {
    const pairs = pairUp(tiles, rng);
    const present = new Set(positions);
    const placed = new Map();
    const order = [];
    let ok = true;
    for (const [a, b] of pairs) {
      const free = [...present].filter((p) => freeAmong(present, p));
      if (free.length < 2) { ok = false; break; }
      const i = Math.floor(rng() * free.length);
      let j = Math.floor(rng() * (free.length - 1));
      if (j >= i) j++;
      const [p, q] = [free[i], free[j]];
      present.delete(p);
      present.delete(q);
      placed.set(p, { ...a, x: p.x, y: p.y, z: p.z });
      placed.set(q, { ...b, x: q.x, y: q.y, z: q.z });
      order.push([placed.get(p), placed.get(q)]);
    }
    if (ok) return { tiles: positions.map((p) => placed.get(p)), order };
  }
  return null;
}

// A new game on the layout named `layout`. Every deal can be cleared:
// s.solution lists the pairs, as tile indexes, in an order that does it.
export function newGame(rng = Math.random, { layout = DEFAULT_LAYOUT } = {}) {
  const { positions, set } = LAYOUTS[layout];
  const deal = solvableDeal(positions, SETS[set](), rng);
  if (!deal) throw new Error(`no deal found for ${layout}`);
  return {
    layout,
    tiles: deal.tiles,
    solution: deal.order.map(([a, b]) => [deal.tiles.indexOf(a), deal.tiles.indexOf(b)]),
    shuffles: 0,
  };
}

// Take off the matching free tiles `i` and `j`.
export function remove(s, i, j) {
  if (isWon(s)) throw new Error("the game is over");
  if (!matches(s.tiles[i], s.tiles[j])) throw new Error("those tiles do not match");
  if (!isFree(s, i) || !isFree(s, j)) throw new Error("a tile is not free");
  s.tiles[i] = null;
  s.tiles[j] = null;
}

// Shuffle the tiles left among their places, so that they can all be taken
// off if their places allow it, and at random otherwise.
export function shuffleTiles(s, rng = Math.random) {
  const idx = s.tiles.flatMap((t, i) => (t ? [i] : []));
  const left = idx.map((i) => s.tiles[i]);
  const positions = left.map(({ x, y, z }) => ({ x, y, z }));
  const deal = solvableDeal(positions, left, rng, 50);
  const placed = deal ? deal.tiles : shuffleArray([...left], rng).map((t, k) => ({ ...t, ...positions[k] }));
  idx.forEach((i, k) => { s.tiles[i] = placed[k]; });
  s.shuffles++;
}
