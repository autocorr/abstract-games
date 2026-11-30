// Groups: the rules, with no DOM. A card is a number 0-80 whose four base-3
// digits are its features: count (one to three symbols), shape, fill and
// color. Three cards form a group when, feature by feature, they are all
// the same or all different, which for base-3 digits means the three digits
// sum to a multiple of 3.
//
// A game is a deck (drawn from its end), the table (an array of cards in
// fixed slots, so cards stay put while others are taken), the groups found
// and the wrong guesses. The page keeps the time.

import { shuffle } from "../../common/rng.js";

export const FEATURES = ["count", "shape", "fill", "color"];
const POW = [1, 3, 9, 27];

// The value (0-2) of feature `f` (an index into FEATURES) of a card.
export const feature = (card, f) => Math.floor(card / POW[f]) % 3;

export function features(card) {
  return { count: feature(card, 0) + 1, shape: feature(card, 1), fill: feature(card, 2), color: feature(card, 3) };
}

// Deck kinds: the full deck of 81, and an easy deck of the 27 solid cards
// (fill 0), in which only three features vary.
export const DECKS = {
  full: { name: "Full (81)", cards: () => Array.from({ length: 81 }, (_, i) => i) },
  easy: { name: "Easy (27)", cards: () => Array.from({ length: 81 }, (_, i) => i).filter((c) => feature(c, 2) === 0) },
};

export const TABLE_SIZE = 12;

export function isGroup(a, b, c) {
  if (a === b || b === c || a === c) return false;
  for (let f = 0; f < 4; f++) {
    if ((feature(a, f) + feature(b, f) + feature(c, f)) % 3 !== 0) return false;
  }
  return true;
}

// The third card that makes a group with a and b.
export function completes(a, b) {
  let card = 0;
  for (let f = 0; f < 4; f++) card += ((6 - feature(a, f) - feature(b, f)) % 3) * POW[f];
  return card;
}

// Every group on the table, as triples of slot indices in increasing order.
export function findGroups(table) {
  const slotOf = new Map();
  table.forEach((card, i) => { if (card !== null) slotOf.set(card, i); });
  const out = [];
  for (let i = 0; i < table.length; i++) {
    if (table[i] === null) continue;
    for (let j = i + 1; j < table.length; j++) {
      if (table[j] === null) continue;
      const k = slotOf.get(completes(table[i], table[j]));
      if (k !== undefined && k > j) out.push([i, j, k]);
    }
  }
  return out;
}

export const hasGroup = (table) => findGroups(table).length > 0;

// Deal three more cards while the table holds no group and the deck has
// cards. Returns how many cards were added.
function dealUntilGroup(s) {
  let added = 0;
  while (s.deck.length && !hasGroup(s.table)) {
    for (let n = 0; n < 3 && s.deck.length; n++) s.table.push(s.deck.pop());
    added += 3;
  }
  return added;
}

// A new game: a shuffled deck of the given kind and twelve cards dealt.
// With autoDeal, more cards are dealt whenever the table holds no group;
// without it, the player asks for them with dealMore().
export function newGame(deckKind = "full", rng = Math.random, { autoDeal = true } = {}) {
  const deck = shuffle(DECKS[deckKind].cards(), rng);
  const s = { deckKind, autoDeal, deck, table: [], found: [], wrong: 0, extra: 0 };
  while (s.table.length < TABLE_SIZE && s.deck.length) s.table.push(s.deck.pop());
  s.extra = autoDeal ? dealUntilGroup(s) : 0;
  return s;
}

export const isOver = (s) => !s.deck.length && !hasGroup(s.table);

// Pick three slots. A group is taken: on a table of twelve or fewer its
// slots are refilled from the deck where it has cards, and on a larger
// table (cards were added for want of a group) the last cards move into the
// gaps instead (with autoDeal, unless the rest holds no group). With
// autoDeal, more cards are then dealt while there is no group. A wrong
// pick is counted and changes nothing else. Returns { ok, extra } (extra:
// the cards added for want of a group).
export function pick(s, slots) {
  const [a, b, c] = slots.map((i) => s.table[i]);
  if (new Set(slots).size !== 3 || slots.some((i) => s.table[i] == null)) {
    throw new Error(`not three cards: ${slots}`);
  }
  if (!isGroup(a, b, c)) {
    s.wrong++;
    return { ok: false, extra: 0 };
  }
  s.found.push([a, b, c]);
  for (const i of slots) s.table[i] = null;
  const keep = s.table.length - 3;
  // On a large table the gaps are refilled only when the rest holds no
  // group and three more would be dealt anyway, so cards stay put. Without
  // autoDeal that would give away that there is no group, so they are not.
  const compact = !s.deck.length ||
    (keep >= TABLE_SIZE && (!s.autoDeal || hasGroup(s.table.filter((card) => card !== null))));
  if (compact) {
    // Fill gaps in the first `keep` slots with cards from beyond them.
    const tail = s.table.slice(keep).filter((card) => card !== null);
    s.table = s.table.slice(0, keep).map((card) => (card === null ? tail.pop() : card));
  } else {
    s.table = s.table.map((card) => (card === null ? s.deck.pop() : card));
  }
  s.extra = s.autoDeal ? dealUntilGroup(s) : 0;
  return { ok: true, extra: s.extra };
}

// Without autoDeal: claim the table holds no group and deal three more.
// A claim while there is a group counts as a wrong guess and deals nothing.
// Returns { ok, extra }.
export function dealMore(s) {
  if (!s.deck.length) throw new Error("the deck is empty");
  if (hasGroup(s.table)) {
    s.wrong++;
    return { ok: false, extra: 0 };
  }
  for (let n = 0; n < 3 && s.deck.length; n++) s.table.push(s.deck.pop());
  s.extra = 3;
  return { ok: true, extra: 3 };
}
