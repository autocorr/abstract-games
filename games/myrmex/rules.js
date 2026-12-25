// Myrmex, by Greg James: the rules, with no DOM, after the Decktet rules
// booklet v1.9 (the basic "Minor Worker" game and its easier "Larval Stage").
//
// The deck is a modified double Decktet of 60 cards: one of each Ace and
// Crown, and two of each card from 2 to 9. A card is { id, key, rank, suits,
// up }: key is its id in common/decktet/deck.js, rank 1 (Ace) to 10 (Crown),
// up whether it is face up, and id 0-59 tells the two copies apart, so the
// page can follow a card as it moves.
//
// A game is the eight columns (each listed from its deepest card, so its last
// card is the one you can play onto), the stock (its next card last), the
// suits of the runs taken off so far, whether the first cards were dealt face
// up, and a count of moves.
//
// The booklet leaves one point open: a deal from the stock may be made while
// a column is empty, and puts a card there too ("one new card face up onto
// each pile", the last four "to the first 4 slots").

import { CROWN, DECK, cardById, cardName as deckCardName, isAce } from "../../common/decktet/deck.js";
import { shuffle } from "../../common/rng.js";

export const COLUMNS = 8;
export const DEPTH = 4;         // cards in each column at the start
export const DECK_SIZE = 60;
export const RUNS = 6;
export const DEALS = 4;         // from the stock: three of eight cards, then one of four

export const cardName = (card) => deckCardName(cardById(card.key));

// The 60 cards, all face down.
export function fullDeck() {
  const single = (c) => isAce(c) || c.rank === CROWN;
  return DECK.flatMap((c) => (single(c) ? [c] : [c, c]))
    .map((c, id) => ({ id, key: c.id, rank: c.rank, suits: [...c.suits], up: false }));
}

// A new game: four cards dealt to each column, the last of each face up (all
// of them if `open`), and 28 in the stock.
export function newGame(rng = Math.random, { open = false } = {}) {
  const cards = shuffle(fullDeck(), rng);
  const columns = Array.from({ length: COLUMNS }, () => []);
  for (let i = 0; i < COLUMNS * DEPTH; i++) columns[i % COLUMNS].push(cards[i]);
  for (const col of columns) col.forEach((card, i) => { card.up = open || i === DEPTH - 1; });
  return {
    open,
    columns,
    stock: cards.slice(COLUMNS * DEPTH).reverse(),
    done: [],
    moves: 0,
    won: false,
  };
}

export const last = (col) => col[col.length - 1];
export const deals = (s) => Math.ceil(s.stock.length / COLUMNS);

// The run at the end of `cards`: { start, suits }, where it starts and the
// suits that all its cards share. Its cards are face up, each one rank higher
// than the next, with at least one suit common to them all: neighbors that
// share a suit are not enough.
export function endRun(cards) {
  let start = cards.length - 1;
  if (start < 0) return { start: 0, suits: [] };
  let { suits } = cards[start];
  while (start > 0) {
    const above = cards[start - 1];
    if (!above.up || above.rank !== cards[start].rank + 1) break;
    const common = suits.filter((x) => above.suits.includes(x));
    if (!common.length) break;
    suits = common;
    start--;
  }
  return { start, suits };
}

export const runStart = (col) => endRun(col).start;

// Whether the cards of column `from` from `index` down may be picked up.
export function canLift(s, from, index) {
  const col = s.columns[from];
  return !!col && index >= 0 && index < col.length && index >= runStart(col);
}

// Whether those cards may go onto column `to`: an empty column, or one whose
// last card is one rank higher than the first card moved, in any suit.
export function canMove(s, from, index, to) {
  if (to === from || !canLift(s, from, index)) return false;
  const target = s.columns[to];
  if (!target) return false;
  if (!target.length) return true;
  return last(target).rank === s.columns[from][index].rank + 1;
}

// Every column the cards of `from` from `index` may move to, best first:
// where they end in the longest run, and to an empty column last. Moving a
// whole column to an empty one changes nothing, so it is left out.
export function targets(s, from, index) {
  const cards = s.columns[from]?.slice(index) ?? [];
  if (!cards.length) return [];
  const out = [];
  for (let k = 1; k < COLUMNS; k++) {
    const to = (from + k) % COLUMNS;
    if (!canMove(s, from, index, to)) continue;
    const col = s.columns[to];
    if (!col.length && index === 0) continue;
    const joined = [...col, ...cards];
    out.push({ to, run: col.length ? joined.length - runStart(joined) : 0 });
  }
  return out.sort((a, b) => b.run - a.run).map(({ to }) => to);
}

// Turn the last card of column `i` face up.
function reveal(s, i) {
  const col = s.columns[i];
  if (col.length) last(col).up = true;
}

// If column `i` ends in a whole run, Crown down to Ace of one suit, take it
// off the table. Returns whether it did.
function takeRun(s, i) {
  const col = s.columns[i];
  if (!col.length || last(col).rank !== 1) return false;
  const { start, suits } = endRun(col);
  if (col[start].rank !== CROWN) return false;
  s.done.push(suits[0]);
  col.splice(start);
  reveal(s, i);
  if (s.done.length === RUNS) s.won = true;
  return true;
}

// Move the cards of column `from` from `index` onto column `to`. Returns
// whether that completed a run.
export function move(s, from, index, to) {
  if (s.won) throw new Error("the game is over");
  if (!canMove(s, from, index, to)) throw new Error(`cannot move from column ${from + 1} to column ${to + 1}`);
  s.columns[to].push(...s.columns[from].splice(index));
  reveal(s, from);
  s.moves++;
  return takeRun(s, to);
}

// You may deal from the stock whenever it has cards.
export const canDeal = (s) => !s.won && s.stock.length > 0;

// Deal one card face up onto each column, or onto the first four when only
// four are left. Returns the columns where that completed a run.
export function deal(s) {
  if (!canDeal(s)) throw new Error("the stock is empty");
  const n = Math.min(COLUMNS, s.stock.length);
  for (let i = 0; i < n; i++) {
    const card = s.stock.pop();
    card.up = true;
    s.columns[i].push(card);
  }
  s.moves++;
  const runs = [];
  for (let i = 0; i < n; i++) if (takeRun(s, i)) runs.push(i);
  return runs;
}

// Whether the game is lost: the stock is empty and no card can move.
export function isStuck(s) {
  if (s.won || s.stock.length) return false;
  return s.columns.every((col, from) => {
    for (let i = runStart(col); i < col.length; i++) if (targets(s, from, i).length) return false;
    return true;
  });
}
