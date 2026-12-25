// Spider: the rules, with no DOM. A card is { id, suit, rank, up }: suit
// "S", "H", "D" or "C", rank 1-13 (Ace 1, Jack 11, Queen 12, King 13), up
// whether it is face up, id 0-103 so the page can follow it as it moves.
//
// A game is the ten columns (each listed from its deepest card, so its last
// card is the one you can play onto), the stock (its next card last), the
// suits of the runs taken off so far, the number of suits dealt (1, 2 or 4),
// and a count of moves. The page keeps everything else.

import { shuffle } from "../../common/rng.js";

export const COLUMNS = 10;
export const DECK_SIZE = 104;
export const RUNS = 8;
export const DEALS = 5;         // from the stock, a card to each column
export const SUIT_COUNTS = [1, 2, 4];
export const DEFAULT_SUITS = 4;

export const SUITS = ["S", "H", "C", "D"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
export const SUIT_SYMBOLS = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANK_LETTERS = { 1: "A", 11: "J", 12: "Q", 13: "K" };
const RANK_NAMES = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const rankText = (rank) => RANK_LETTERS[rank] ?? String(rank);
export const cardText = (card) => `${rankText(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const isRed = (card) => card.suit === "D" || card.suit === "H";

// The 104 cards of a game with `suits` suits: eight runs of Ace to King,
// spread evenly over the first `suits` suits, all face down.
export function fullDeck(suits = DEFAULT_SUITS) {
  const deck = [];
  for (let run = 0; run < RUNS; run++) {
    const suit = SUITS[run % suits];
    for (let rank = 1; rank <= 13; rank++) deck.push({ id: deck.length, suit, rank, up: false });
  }
  return deck;
}

// A new game: 54 cards dealt to the columns (six to each of the first four,
// five to the rest), the last of each face up, and 50 in the stock. `deck`
// (dealt from its first card) replaces the shuffle for tests.
export function newGame(rng = Math.random, { suits = DEFAULT_SUITS, deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c, up: false })) : shuffle(fullDeck(suits), rng);
  const columns = Array.from({ length: COLUMNS }, () => []);
  for (let i = 0; i < 54; i++) columns[i % COLUMNS].push(cards[i]);
  for (const col of columns) col[col.length - 1].up = true;
  return {
    suits,
    columns,
    stock: cards.slice(54).reverse(),
    done: [],
    moves: 0,
    won: false,
  };
}

export const last = (col) => col[col.length - 1];
export const deals = (s) => Math.ceil(s.stock.length / COLUMNS);

// Where the run you may pick up from column `col` starts: its last card and
// every face-up card above it in one suit, each one rank higher.
export function runStart(col) {
  let i = col.length - 1;
  if (i < 0) return 0;
  while (i > 0) {
    const above = col[i - 1];
    const card = col[i];
    if (!above.up || above.suit !== card.suit || above.rank !== card.rank + 1) break;
    i--;
  }
  return i;
}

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

// Every column the cards of `from` from `index` may move to, best first: onto
// a card of their suit, then onto any card, then to an empty column. Moving
// a whole column to an empty one changes nothing, so it is left out.
export function targets(s, from, index) {
  const card = s.columns[from]?.[index];
  if (!card) return [];
  const rank = (to) => {
    const col = s.columns[to];
    if (!col.length) return 2;
    return last(col).suit === card.suit ? 0 : 1;
  };
  const out = [];
  for (let k = 1; k < COLUMNS; k++) {
    const to = (from + k) % COLUMNS;
    if (!canMove(s, from, index, to)) continue;
    if (!s.columns[to].length && index === 0) continue;
    out.push(to);
  }
  return out.sort((a, b) => rank(a) - rank(b));
}

// Turn the last card of column `i` face up.
function reveal(s, i) {
  const col = s.columns[i];
  if (col.length) col[col.length - 1].up = true;
}

// If column `i` ends in a whole run, King down to Ace of one suit, take it
// off the table. Returns whether it did.
function takeRun(s, i) {
  const col = s.columns[i];
  if (col.length < 13) return false;
  const start = col.length - 13;
  if (col[start].rank !== 13 || runStart(col) > start) return false;
  s.done.push(col[start].suit);
  col.splice(start, 13);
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

// You may deal from the stock while it has cards and no column is empty.
export const canDeal = (s) => !s.won && s.stock.length > 0 && s.columns.every((col) => col.length > 0);

// Deal one card face up onto each column. Returns the columns where that
// completed a run.
export function deal(s) {
  if (!canDeal(s)) throw new Error(s.stock.length ? "fill every column before dealing" : "the stock is empty");
  for (const col of s.columns) {
    const card = s.stock.pop();
    card.up = true;
    col.push(card);
  }
  s.moves++;
  const runs = [];
  for (let i = 0; i < COLUMNS; i++) if (takeRun(s, i)) runs.push(i);
  return runs;
}
