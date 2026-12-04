// Shenzhen Solitaire: the rules, with no DOM. A card is { id, suit, n }, in
// the terms of the Mahjong tiles it shows (common/mahjong/art.js): suit "D"
// (Dots), "B" (Bamboo) or "C" (Characters) with n 1-9; "R", a Dragon, with n
// 1 (Red), 2 (Green) or 3 (White); or "F", the Flower. id 0-39 lets the page
// follow a card as it moves.
//
// A game is the eight columns (each listed from its deepest card, so its last
// card is the one you can play onto), the three free cells (each a list: no
// card, one card, or four Dragons collected there for good), the Flower's
// place (a list of at most one card), the three foundations (each listed
// from its 1, taking whichever suit's 1 comes first), the deal number and a
// count of moves. The page keeps everything else.
//
// A place is { pile, i }: pile "col", "cell", "home" (a foundation) or
// "flower", i its index. A place you take cards from also has `index`, the
// first card taken from a column.

import { seededRng, shuffle } from "../../common/rng.js";
import { solve } from "./solver.js";

export const COLUMNS = 8;
export const CELLS = 3;
export const HOMES = 3;
export const DEAL_ROWS = 5;
export const SUITS = ["D", "B", "C"];
export const RANKS = 9;
export const DRAGONS = [1, 2, 3];
export const DRAGON_COUNT = 4;
export const DECK_SIZE = SUITS.length * RANKS + DRAGONS.length * DRAGON_COUNT + 1;
export const NUMBERED = SUITS.length * RANKS;
export const DEALS = 1000000;

export const SUIT_NAMES = { D: "Dots", B: "Bamboo", C: "Characters" };
export const DRAGON_NAMES = { 1: "Red", 2: "Green", 3: "White" };

export const isNumber = (card) => SUITS.includes(card.suit);
export const isDragon = (card, n) => card.suit === "R" && (n === undefined || card.n === n);
export const cardName = (card) => {
  if (card.suit === "F") return "Flower";
  if (card.suit === "R") return `${DRAGON_NAMES[card.n]} Dragon`;
  return `${card.n} of ${SUIT_NAMES[card.suit]}`;
};
export const last = (pile) => pile[pile.length - 1];

// The 40 cards: 1-9 of each suit, four of each Dragon, and the Flower.
export function makeDeck() {
  const cards = [];
  for (const suit of SUITS) for (let n = 1; n <= RANKS; n++) cards.push({ suit, n });
  for (const n of DRAGONS) for (let k = 0; k < DRAGON_COUNT; k++) cards.push({ suit: "R", n });
  cards.push({ suit: "F", n: 1 });
  return cards.map((c, id) => ({ id, ...c }));
}

// The deck of deal `n`, in the order dealt.
export const dealDeck = (n) => shuffle(makeDeck(), seededRng(n));

// A new game: deal `n`'s 40 cards face up in rows across the eight columns,
// five to each, then play what can go home at once. `deck` (dealt from its
// first card) replaces the deal for tests.
export function newGame(n = 1, { deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c })) : dealDeck(n);
  const columns = Array.from({ length: COLUMNS }, () => []);
  cards.forEach((card, k) => columns[k % COLUMNS].push(card));
  const s = {
    deal: n,
    columns,
    cells: Array.from({ length: CELLS }, () => []),
    flower: [],
    homes: Array.from({ length: HOMES }, () => []),
    moves: 0,
    won: false,
  };
  autoplay(s);
  return s;
}

// Whether `upper` may lie on `lower` in a column: numbered cards of different
// suits, `upper` one lower.
export const fitsOn = (upper, lower) =>
  isNumber(upper) && isNumber(lower) && upper.suit !== lower.suit && upper.n === lower.n - 1;

// Where the sequence at the end of column `col` starts: its last card and
// every card above it that it lies on by fitsOn.
export function runStart(col) {
  let i = col.length - 1;
  if (i < 0) return 0;
  while (i > 0 && fitsOn(col[i], col[i - 1])) i--;
  return i;
}

// Whether free cell `i` holds four collected Dragons.
export const isCollected = (s, i) => s.cells[i].length === DRAGON_COUNT;

// The cards a place gives up: from a column, its cards from `index` on; from
// a free cell, its card.
export function cardsAt(s, from) {
  if (from.pile === "col") return s.columns[from.i]?.slice(from.index) ?? [];
  if (from.pile === "cell") return s.cells[from.i]?.length === 1 ? [s.cells[from.i][0]] : [];
  return [];
}

// Whether the cards at `from` may be picked up: a free cell's single card, or
// the cards of a column from `index` on, if they are a sequence.
export function canLift(s, from) {
  if (s.won) return false;
  if (from.pile === "cell") return s.cells[from.i]?.length === 1;
  if (from.pile !== "col") return false;
  const col = s.columns[from.i];
  return !!col && from.index >= runStart(col) && from.index < col.length;
}

// The height of `suit`'s foundation (0 before its 1 goes home).
export const homeLevel = (s, suit) => s.homes.find((p) => p[0]?.suit === suit)?.length ?? 0;

// Whether `card` may go to foundation `i`: a 1 to an empty foundation, or the
// next card of the foundation's suit.
export const fitsHomeAt = (s, card, i) => {
  const pile = s.homes[i];
  if (!pile || !isNumber(card) || pile.length !== card.n - 1) return false;
  return card.n === 1 || pile[0].suit === card.suit;
};

// The foundation that takes `card` now, or -1: its suit's, or the first
// empty one for a 1.
export const homeFor = (s, card) => s.homes.findIndex((_, i) => fitsHomeAt(s, card, i));

// Whether the cards at `from` may move to `to`: one card to an empty free
// cell or to a foundation it fits; the Flower to its place; any sequence to
// an empty column, or onto a card it fits on.
export function canMove(s, from, to) {
  if (!canLift(s, from)) return false;
  if (from.pile === to.pile && from.i === to.i) return false;
  const cards = cardsAt(s, from);
  const first = cards[0];
  if (to.pile === "cell") return cards.length === 1 && s.cells[to.i]?.length === 0;
  if (to.pile === "home") return cards.length === 1 && fitsHomeAt(s, first, to.i);
  if (to.pile === "flower") return first.suit === "F" && to.i === 0;
  if (to.pile !== "col") return false;
  const target = s.columns[to.i];
  if (!target) return false;
  return !target.length || fitsOn(first, last(target));
}

// Every place the cards at `from` may move to, best first: the Flower's
// place or a foundation; onto a card; then a free cell before an empty
// column for one card. Moves that change nothing (a whole column to an empty
// one, a free cell's card to another) are left out.
export function targets(s, from) {
  const cards = cardsAt(s, from);
  if (!cards.length || !canLift(s, from)) return [];
  const out = [];
  const add = (to) => { if (canMove(s, from, to)) out.push(to); };
  add({ pile: "flower", i: 0 });
  const home = cards.length === 1 ? homeFor(s, cards[0]) : -1;
  if (home >= 0) add({ pile: "home", i: home });
  const start = from.pile === "col" ? from.i : -1;
  const order = Array.from({ length: COLUMNS }, (_, k) => (start + 1 + k + COLUMNS) % COLUMNS);
  for (const i of order) if (s.columns[i].length) add({ pile: "col", i });
  if (from.pile === "col" && cards.length === 1) {
    const cell = s.cells.findIndex((c) => !c.length);
    if (cell >= 0) add({ pile: "cell", i: cell });
  }
  if (!(from.pile === "col" && from.index === 0)) {
    const empty = order.find((i) => !s.columns[i].length);
    if (empty !== undefined) add({ pile: "col", i: empty });
  }
  return out;
}

// The places of the Dragons of color `n` that lie free: at the end of a
// column, or alone in a free cell.
function freeDragons(s, n) {
  const out = [];
  s.columns.forEach((col, i) => { if (col.length && isDragon(last(col), n)) out.push({ pile: "col", i }); });
  s.cells.forEach((cell, i) => { if (cell.length === 1 && isDragon(cell[0], n)) out.push({ pile: "cell", i }); });
  return out;
}

// The free cell the Dragons of color `n` would be collected in: one that
// holds one of them, or else the first empty one; -1 if none.
export function collectCell(s, n) {
  const own = s.cells.findIndex((c) => c.length === 1 && isDragon(c[0], n));
  return own >= 0 ? own : s.cells.findIndex((c) => !c.length);
}

// Whether the four Dragons of color `n` may be collected: all of them lie
// free and a free cell can take them.
export const canCollect = (s, n) =>
  !s.won && freeDragons(s, n).length === DRAGON_COUNT && collectCell(s, n) >= 0;

// Whether the Dragons of color `n` are collected already.
export const collected = (s, n) => s.cells.some((c) => c.length === DRAGON_COUNT && isDragon(c[0], n));

// Collect the four Dragons of color `n` face down into one free cell for
// good, then play what can go home. Returns the cards autoplay moved.
export function collect(s, n, { auto = true } = {}) {
  if (!canCollect(s, n)) throw new Error(`cannot collect the ${DRAGON_NAMES[n]} Dragons`);
  const target = collectCell(s, n);
  const cards = [];
  for (const p of freeDragons(s, n)) {
    cards.push(p.pile === "col" ? s.columns[p.i].pop() : s.cells[p.i].pop());
  }
  s.cells[target] = cards.sort((a, b) => a.id - b.id);
  s.moves++;
  if (auto) return autoplay(s);
  checkWon(s);
  return [];
}

// Whether `card` may go home and can no longer be wanted in play: the Flower
// always; a 1 or 2 whenever it fits; a higher card once the cards of the
// other suits one lower than it would need can go home by themselves, that
// is once both other suits' foundations reach two below it.
export function safeHome(s, card) {
  if (card.suit === "F") return true;
  if (homeFor(s, card) < 0) return false;
  if (card.n <= 2) return true;
  return SUITS.every((suit) => suit === card.suit || homeLevel(s, suit) >= card.n - 2);
}

function checkWon(s) {
  if (s.columns.every((c) => !c.length) && s.homes.every((p) => p.length === RANKS) && s.flower.length) s.won = true;
}

// Move every card that can no longer be wanted (see safeHome) from the ends
// of the columns and the free cells to the foundations or the Flower's
// place, until none is left. Returns the cards moved, in order.
export function autoplay(s) {
  const moved = [];
  for (let again = true; again;) {
    again = false;
    const sources = [
      ...s.cells.map((c) => [c.length === 1 ? c[0] : null, () => c.pop()]),
      ...s.columns.map((col) => [last(col), () => col.pop()]),
    ];
    for (const [card, take] of sources) {
      if (!card || !safeHome(s, card)) continue;
      take();
      if (card.suit === "F") s.flower.push(card);
      else s.homes[homeFor(s, card)].push(card);
      moved.push(card);
      again = true;
    }
  }
  checkWon(s);
  return moved;
}

// Move the cards at `from` to `to`, then play safe cards home. Returns the
// cards autoplay moved.
export function move(s, from, to, { auto = true } = {}) {
  if (s.won) throw new Error("the game is over");
  if (!canMove(s, from, to)) throw new Error(`cannot move from ${from.pile} ${from.i + 1} to ${to.pile} ${to.i + 1}`);
  const cards = from.pile === "col" ? s.columns[from.i].splice(from.index) : s.cells[from.i].splice(0);
  if (to.pile === "col") s.columns[to.i].push(...cards);
  else if (to.pile === "cell") s.cells[to.i].push(cards[0]);
  else if (to.pile === "flower") s.flower.push(cards[0]);
  else s.homes[to.i].push(cards[0]);
  s.moves++;
  if (auto) return autoplay(s);
  checkWon(s);
  return [];
}

// Whether any move is left that changes something.
export function hasMoves(s) {
  if (s.won) return false;
  if (DRAGONS.some((n) => canCollect(s, n))) return true;
  const froms = s.cells.map((c, i) => ({ pile: "cell", i }));
  s.columns.forEach((col, i) => {
    for (let index = runStart(col); index < col.length; index++) froms.push({ pile: "col", i, index });
  });
  return froms.some((from) => targets(s, from).length > 0);
}

// A deal number at random whose deal the solver wins: from a random number,
// the first that it wins within its limit.
export function randomDeal(rng = Math.random, { limit } = {}) {
  let n = 1 + Math.floor(rng() * DEALS);
  for (let k = 0; k < 100; k++, n = (n % DEALS) + 1) {
    if (Array.isArray(solve(newGame(n), { limit }))) return n;
  }
  return n;
}
