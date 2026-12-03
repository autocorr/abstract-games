// Waste-pile solitaires (Golf, TriPeaks): the rules, with no DOM. Cards are
// dealt into a layout where some cards cover others; the rest form a stock,
// whose first card starts the waste pile. You play an uncovered layout card
// onto the waste when its rank is one above or below the waste's top card,
// or turn the next stock card onto the waste. You win by clearing the layout.
//
// A game's rules are a spec:
//   slots       the layout, one per card dealt: { x, y, coveredBy }. x is in
//               card widths (with the gap between cards), y in card heights;
//               coveredBy lists the slots whose cards lie on this one.
//   kings       what may be played on a King: "block" nothing, "queen" a
//               Queen, "wrap" a Queen or an Ace (and a King on an Ace).
//   hidden      whether covered cards are dealt face down, each turning face
//               up once the cards on it are gone.
//
// A card is { id, suit, rank }: suit "S", "H", "D" or "C", rank 1-13 (Ace 1,
// Jack 11, Queen 12, King 13), id 0-51 so the page can follow it as it moves.
// A game is the deal number, the layout (a card per slot, null once played),
// which layout cards are face up, the stock (its next card last) and the
// waste (its top card last). The page keeps everything else.

import { seededRng, shuffle } from "../rng.js";

export const DECK_SIZE = 52;
export const DEALS = 1000000;

export const KING_RULES = ["block", "queen", "wrap"];

export const SUITS = ["S", "H", "D", "C"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
const RANK_NAMES = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const last = (pile) => pile[pile.length - 1];

// The 52 cards in order, Ace to King of each suit.
export function fullDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ id: deck.length, suit, rank });
  return deck;
}

// The deck of deal `n` (1 to DEALS), in the order dealt.
export const dealDeck = (n) => shuffle(fullDeck(), seededRng(n));

// A deal number at random.
export const randomDeal = (rng = Math.random) => 1 + Math.floor(rng() * DEALS);

// A new game of deal `n`: the first cards fill the slots in order, the next
// starts the waste, and the rest are the stock. `deck` (dealt from its first
// card) replaces the deal for tests.
export function newGame(spec, n = 1, { deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c })) : dealDeck(n);
  const k = spec.slots.length;
  const s = {
    deal: n,
    layout: cards.slice(0, k),
    up: Array(k).fill(true),
    waste: [cards[k]],
    stock: cards.slice(k + 1).reverse(),
  };
  if (spec.hidden) s.up = spec.slots.map((_, i) => isFree(spec, s, i));
  return s;
}

// Whether slot `i` holds a card with nothing on it.
export function isFree(spec, s, i) {
  return !!s.layout[i] && spec.slots[i].coveredBy.every((j) => !s.layout[j]);
}

// Whether a card of rank `rank` may go on a waste topped by rank `top`.
export function fits(spec, top, rank) {
  if (spec.kings === "block" && top === 13) return false;
  const d = Math.abs(top - rank);
  return d === 1 || (spec.kings === "wrap" && d === 12);
}

// Whether the card in slot `i` may be played onto the waste.
export function canPlay(spec, s, i) {
  return isFree(spec, s, i) && s.waste.length > 0 && fits(spec, last(s.waste).rank, s.layout[i].rank);
}

// The slots whose cards may be played now.
export const playable = (spec, s) => spec.slots.map((_, i) => i).filter((i) => canPlay(spec, s, i));

// Play the card in slot `i` onto the waste, turning face up any card it
// uncovers.
export function play(spec, s, i) {
  if (!canPlay(spec, s, i)) throw new Error(`cannot play slot ${i}`);
  s.waste.push(s.layout[i]);
  s.layout[i] = null;
  for (let j = 0; j < s.layout.length; j++) if (!s.up[j] && isFree(spec, s, j)) s.up[j] = true;
}

export const canDraw = (spec, s) => s.stock.length > 0 && !isWon(s);

// Turn the next stock card onto the waste.
export function draw(spec, s) {
  if (!canDraw(spec, s)) throw new Error("cannot draw");
  s.waste.push(s.stock.pop());
}

export const cardsLeft = (s) => s.layout.filter(Boolean).length;
export const isWon = (s) => cardsLeft(s) === 0;

// Whether the game is over: the layout is clear, or the stock is empty and
// no card may be played.
export const isOver = (spec, s) => isWon(s) || (!s.stock.length && playable(spec, s).length === 0);
