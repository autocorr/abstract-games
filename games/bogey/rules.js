// The Bogey: the rules, with no DOM. A card is { suit, rank }: suit "S",
// "H", "D" or "C", rank 1-13 (Ace 1, Jack 11, Queen 12, King 13).
//
// A game is the deck (its top first), the discard pile, your hand, the
// columns on the table (each listed top card first, so its last card is the
// one to play under), the hand size (5, or 4 for the harder variant), and
// the phase: "play" (your turn: play, discard or hold your cards), "bogey"
// (the bogey has turned up s.bogey and you choose where it goes) or "over".
// The page keeps everything else.

import { shuffle } from "../../common/rng.js";

export const DECK_SIZE = 52;
export const MAX_COLUMNS = 12;
export const HAND_SIZES = [5, 4];
export const DEFAULT_HAND_SIZE = 5;

// The win levels, by the most columns each allows.
export const LEVELS = [
  { columns: 8, name: "Epic" },
  { columns: 9, name: "Legendary" },
  { columns: 10, name: "Advanced" },
  { columns: 11, name: "Normal" },
  { columns: 12, name: "Novice" },
];

export const SUITS = ["S", "H", "C", "D"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
export const SUIT_SYMBOLS = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANK_LETTERS = { 1: "A", 11: "J", 12: "Q", 13: "K" };
const RANK_NAMES = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const rankText = (rank) => RANK_LETTERS[rank] ?? String(rank);
export const cardText = (card) => `${rankText(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const isRed = (card) => card.suit === "D" || card.suit === "H";

// The level a finished game with `columns` columns reaches.
export const levelFor = (columns) => LEVELS.find((l) => columns <= l.columns) ?? null;

export function fullDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ suit, rank });
  return deck;
}

// A new game from a shuffled deck (or the given deck, top first), with your
// opening hand dealt.
export function newGame(rng = Math.random, { deck = null, handSize = DEFAULT_HAND_SIZE } = {}) {
  const s = {
    deck: deck ? deck.slice() : shuffle(fullDeck(), rng),
    discard: [],
    hand: [],
    columns: [],
    handSize,
    phase: "play",
    bogey: null,
    won: false,
    reshuffles: 0,
  };
  fillHand(s, rng);
  return s;
}

// The top card of the deck, shuffling the discards into a new deck first if
// it has run out; null when there are no cards in either.
function drawCard(s, rng) {
  if (!s.deck.length && s.discard.length) {
    s.deck = shuffle(s.discard, rng);
    s.discard = [];
    s.reshuffles++;
  }
  return s.deck.shift() ?? null;
}

function fillHand(s, rng) {
  while (s.hand.length < s.handSize) {
    const card = drawCard(s, rng);
    if (!card) break;
    s.hand.push(card);
  }
}

export const tableCount = (s) => s.columns.reduce((t, col) => t + col.length, 0);
export const bottom = (col) => col[col.length - 1];

// Whether `card` may go in column `col` of `columns`: under a card of its
// suit and higher rank, or in a new column (col === columns.length) while
// there are fewer than twelve.
export function canPlace(columns, card, col) {
  if (col === columns.length) return columns.length < MAX_COLUMNS;
  const last = columns[col] && bottom(columns[col]);
  return !!last && last.suit === card.suit && last.rank > card.rank;
}

// Every column `card` may go in, a new column last (as columns.length).
export function targets(columns, card) {
  const out = [];
  for (let col = 0; col <= columns.length; col++) if (canPlace(columns, card, col)) out.push(col);
  return out;
}

function place(s, card, col) {
  if (!canPlace(s.columns, card, col)) throw new Error(`${cardText(card)} cannot go in column ${col + 1}`);
  if (col === s.columns.length) s.columns.push([card]);
  else s.columns[col].push(card);
}

// You win once every card is on the table.
function checkWin(s) {
  if (!s.deck.length && !s.discard.length && !s.hand.length && !s.bogey) {
    s.won = true;
    s.phase = "over";
  }
}

// Play the card at `index` in your hand to column `col`.
export function play(s, index, col) {
  if (s.phase !== "play" || !s.hand[index]) throw new Error(`no card to play at ${index}`);
  place(s, s.hand[index], col);
  s.hand.splice(index, 1);
  checkWin(s);
}

// Discard the card at `index` in your hand.
export function discard(s, index) {
  if (s.phase !== "play" || !s.hand[index]) throw new Error(`no card to discard at ${index}`);
  s.discard.push(...s.hand.splice(index, 1));
}

// End your turn: the bogey turns up the next card. Returns what happened:
// "place" (you choose where s.bogey goes), "lost" (it has nowhere to go) or
// "skip" (there were no cards to turn up; your next turn has begun).
export function endTurn(s, rng = Math.random) {
  if (s.phase !== "play") throw new Error("not your turn");
  const card = drawCard(s, rng);
  if (!card) {
    fillHand(s, rng);
    return "skip";
  }
  s.bogey = card;
  if (!targets(s.columns, card).length) {
    s.phase = "over";
    return "lost";
  }
  s.phase = "bogey";
  return "place";
}

// Put the bogey's card in column `col`, then begin your next turn by
// drawing back up to your hand size.
export function placeBogey(s, col, rng = Math.random) {
  if (s.phase !== "bogey") throw new Error("the bogey has no card to place");
  place(s, s.bogey, col);
  s.bogey = null;
  checkWin(s);
  if (s.phase === "over") return;
  s.phase = "play";
  fillHand(s, rng);
}
