// Klondike: the rules, with no DOM. A card is { id, suit, rank, up }: suit
// "S", "H", "D" or "C", rank 1-13 (Ace 1, Jack 11, Queen 12, King 13), up
// whether it is face up, id 0-51 so the page can follow it as it moves.
//
// A game is the seven columns (each listed from its deepest card, so its last
// card is the one you can play onto), the stock (face down, its next card
// last), the waste (face up, its top card last), the four foundations (one
// per suit, in FOUNDATION_SUITS order, each listed from its Ace), how many
// cards a draw turns over (1 or 3), the deal number and a count of moves. The
// page keeps everything else.
//
// A place is { pile, i }: pile "col", "waste" or "home" (a foundation), i its
// index (0 for the waste). A place you take cards from in a column also has
// `index`, the first card taken.

import { seededRng, shuffle } from "../../common/rng.js";

export const COLUMNS = 7;
export const DECK_SIZE = 52;
export const DEALS = 1000000;
export const DRAWS = [1, 3];
export const DEFAULT_DRAW = 1;

export const SUITS = ["S", "H", "D", "C"];
export const FOUNDATION_SUITS = ["S", "H", "C", "D"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
const RANK_NAMES = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const isRed = (card) => card.suit === "D" || card.suit === "H";
export const last = (pile) => pile[pile.length - 1];

// The 52 cards in order, Ace to King of each suit, face down.
export function fullDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ id: deck.length, suit, rank, up: false });
  return deck;
}

// The deck of deal `n` (1 to DEALS), in the order dealt.
export const dealDeck = (n) => shuffle(fullDeck(), seededRng(n));

// A deal number at random.
export const randomDeal = (rng = Math.random) => 1 + Math.floor(rng() * DEALS);

// A new game of deal `n`: 28 cards dealt in rows to the seven columns, one to
// each column, then one to each but the first, and so on, so column k holds
// k + 1 cards; the last card of each is face up. The other 24 are the stock.
// `deck` (dealt from its first card) replaces the deal for tests.
export function newGame(n = 1, { draw = DEFAULT_DRAW, deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c, up: false })) : dealDeck(n);
  const columns = Array.from({ length: COLUMNS }, () => []);
  let k = 0;
  for (let row = 0; row < COLUMNS; row++) for (let i = row; i < COLUMNS; i++) columns[i].push(cards[k++]);
  for (const col of columns) last(col).up = true;
  return {
    deal: n,
    draw: DRAWS.includes(draw) ? draw : DEFAULT_DRAW,
    columns,
    stock: cards.slice(k).reverse(),
    waste: [],
    homes: FOUNDATION_SUITS.map(() => []),
    moves: 0,
    won: false,
  };
}

// The index of the first face-up card of column `col` (its length if none).
export function firstUp(col) {
  const i = col.findIndex((c) => c.up);
  return i < 0 ? col.length : i;
}

// The cards a place gives up: from a column, its cards from `index` on; from
// the waste or a foundation, its top card.
export function cardsAt(s, from) {
  if (from.pile === "col") return s.columns[from.i]?.slice(from.index) ?? [];
  if (from.pile === "waste") return s.waste.length ? [last(s.waste)] : [];
  if (from.pile === "home") return s.homes[from.i]?.length ? [last(s.homes[from.i])] : [];
  return [];
}

// Whether the cards at `from` may be picked up: any face-up card of a column
// with the cards below it (built in sequence, as only a sequence can be), or
// the top card of the waste or of a foundation.
export function canLift(s, from) {
  if (s.won) return false;
  if (from.pile === "col") {
    const col = s.columns[from.i];
    return !!col && from.index >= 0 && from.index < col.length && col[from.index].up;
  }
  return cardsAt(s, from).length > 0;
}

// The foundation that takes `card`.
export const homeOf = (card) => FOUNDATION_SUITS.indexOf(card.suit);

// Whether `card` may go to its foundation: its Ace, or the next rank up.
export const fitsHome = (s, card) => s.homes[homeOf(card)].length === card.rank - 1;

// Whether the cards at `from` may move to `to`: one card to its foundation;
// onto a card of the other color one rank higher; or, starting with a King,
// to an empty column.
export function canMove(s, from, to) {
  if (!canLift(s, from)) return false;
  if (from.pile === to.pile && from.i === to.i) return false;
  const cards = cardsAt(s, from);
  const first = cards[0];
  if (to.pile === "home") return cards.length === 1 && to.i === homeOf(first) && fitsHome(s, first);
  if (to.pile !== "col") return false;
  const target = s.columns[to.i];
  if (!target) return false;
  if (!target.length) return first.rank === 13;
  const onto = last(target);
  return onto.up && isRed(onto) !== isRed(first) && onto.rank === first.rank + 1;
}

// Every place the cards at `from` may move to, best first: their foundation,
// onto a card, then an empty column. Moving a King that heads its column to
// an empty one changes nothing, so it is left out.
export function targets(s, from) {
  const cards = cardsAt(s, from);
  if (!cards.length || !canLift(s, from)) return [];
  const out = [];
  const add = (to) => { if (canMove(s, from, to)) out.push(to); };
  if (from.pile !== "home") add({ pile: "home", i: homeOf(cards[0]) });
  const start = from.pile === "col" ? from.i : -1;
  const order = Array.from({ length: COLUMNS }, (_, k) => (start + 1 + k + COLUMNS) % COLUMNS);
  for (const i of order) if (s.columns[i].length) add({ pile: "col", i });
  if (!(from.pile === "col" && from.index === 0)) {
    const empty = order.find((i) => !s.columns[i].length);
    if (empty !== undefined) add({ pile: "col", i: empty });
  }
  return out;
}

// Whether `card` may go to its foundation and can no longer be wanted in
// play: both cards of the other color one rank lower are on foundations
// already, so none is left to go on it. Aces and 2s always may.
export function safeHome(s, card) {
  if (!fitsHome(s, card)) return false;
  if (card.rank <= 2) return true;
  return FOUNDATION_SUITS.every((suit, k) =>
    (suit === "H" || suit === "D") === isRed(card) || s.homes[k].length >= card.rank - 1);
}

// Turn the last card of column `i` face up.
function reveal(s, i) {
  const col = s.columns[i];
  if (col.length) last(col).up = true;
}

// Whether every card left is face up in the columns, so all of them can go
// to the foundations in turn.
export const canFinish = (s) =>
  !s.won && !s.stock.length && !s.waste.length && s.columns.every((col) => col.every((c) => c.up));

function checkWon(s) {
  if (s.homes.every((p) => p.length === 13)) s.won = true;
}

// Move every card that can no longer be wanted (see safeHome) from the waste
// and the ends of the columns to the foundations, until none is left; once
// the game can be finished (see canFinish), move every card home. Returns the
// cards moved, in order.
export function autoplay(s) {
  const moved = [];
  for (let again = true; again;) {
    again = false;
    const finish = canFinish(s);
    const ok = (card) => card && (finish ? fitsHome(s, card) : safeHome(s, card));
    if (ok(last(s.waste))) {
      const card = s.waste.pop();
      s.homes[homeOf(card)].push(card);
      moved.push(card);
      again = true;
    }
    s.columns.forEach((col, i) => {
      const card = last(col);
      if (!ok(card)) return;
      col.pop();
      reveal(s, i);
      s.homes[homeOf(card)].push(card);
      moved.push(card);
      again = true;
    });
  }
  checkWon(s);
  return moved;
}

// Move the cards at `from` to `to`, turn up the card they uncover, then play
// safe cards to the foundations (but not straight after taking a card off a
// foundation, which would send it back). Returns the cards autoplay moved.
export function move(s, from, to, { auto = true } = {}) {
  if (s.won) throw new Error("the game is over");
  if (!canMove(s, from, to)) throw new Error(`cannot move from ${from.pile} ${from.i + 1} to ${to.pile} ${to.i + 1}`);
  let cards;
  if (from.pile === "col") {
    cards = s.columns[from.i].splice(from.index);
    reveal(s, from.i);
  } else {
    cards = [(from.pile === "waste" ? s.waste : s.homes[from.i]).pop()];
  }
  if (to.pile === "col") s.columns[to.i].push(...cards);
  else s.homes[to.i].push(cards[0]);
  s.moves++;
  if (auto && from.pile !== "home") return autoplay(s);
  checkWon(s);
  return [];
}

// You may draw while the stock or the waste has cards.
export const canDraw = (s) => !s.won && (s.stock.length > 0 || s.waste.length > 0);

// Turn over the next `s.draw` cards of the stock (or as many as are left)
// onto the waste; once the stock is empty, turn the waste over to make a new
// stock. Then play safe cards to the foundations. Returns the cards autoplay
// moved.
export function draw(s, { auto = true } = {}) {
  if (!canDraw(s)) throw new Error("the stock and the waste are empty");
  if (s.stock.length) {
    for (let k = 0; k < s.draw && s.stock.length; k++) {
      const card = s.stock.pop();
      card.up = true;
      s.waste.push(card);
    }
  } else {
    s.stock = s.waste.reverse();
    for (const card of s.stock) card.up = false;
    s.waste = [];
  }
  s.moves++;
  return auto ? autoplay(s) : [];
}

// Whether a move from the columns helps: it goes to a foundation, turns up a
// card, empties a column, or uncovers a card that can go to a foundation.
// Shuffling a sequence between two columns does not.
function helps(s, from, to) {
  if (to.pile === "home") return true;
  const col = s.columns[from.i];
  if (from.index === 0) return true;
  const above = col[from.index - 1];
  return !above.up || fitsHome(s, above);
}

// Whether any move is left that helps: a column move that helps (see
// helps()), or a waste card that can be played, now or after drawing on
// through the stock and the waste.
export function hasMoves(s) {
  if (s.won) return false;
  for (let i = 0; i < COLUMNS; i++) {
    const col = s.columns[i];
    for (let index = firstUp(col); index < col.length; index++) {
      const from = { pile: "col", i, index };
      if (targets(s, from).some((to) => helps(s, from, to))) return true;
    }
  }
  const t = structuredClone(s);
  const cycle = 2 * (Math.ceil((t.stock.length + t.waste.length) / t.draw) + 1);
  for (let k = 0; k <= cycle; k++) {
    if (targets(t, { pile: "waste", i: 0 }).length) return true;
    if (!canDraw(t)) return false;
    draw(t, { auto: false });
  }
  return false;
}
