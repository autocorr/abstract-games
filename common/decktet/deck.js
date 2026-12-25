// The Decktet by P.D. Magnus: its basic deck of 36 cards, with no DOM. Each
// suit has an Ace, a Crown and one card of each rank from 2 to 9; Aces and
// Crowns have one suit, the others two. See README.md for the art's license.
//
// A card is { id, name, rank, suits, types }: rank 1 (Ace) to 10 (Crown),
// suits in the deck's order, types any of "personality" (drawn like a face
// card, with two close-ups of one figure), "location" and "event". Aces have
// no types. Cards are shared and frozen; compare them by id.

export const SUITS = ["moons", "suns", "waves", "leaves", "wyrms", "knots"];
export const SUIT_NAMES = {
  moons: "Moons", suns: "Suns", waves: "Waves", leaves: "Leaves", wyrms: "Wyrms", knots: "Knots",
};
export const ACE = 1;
export const CROWN = 10;

const P = "personality";
const L = "location";
const E = "event";

const card = (rank, name, suits, ...types) => Object.freeze({
  id: name.toLowerCase().replaceAll(" ", "-"), name, rank,
  suits: Object.freeze(suits.split(" ")), types: Object.freeze(types),
});

export const DECK = Object.freeze([
  ...SUITS.map((s) => card(ACE, `Ace of ${SUIT_NAMES[s]}`, s)),
  card(2, "Author", "moons knots", P),
  card(2, "Desert", "suns wyrms", L),
  card(2, "Origin", "waves leaves", L, E),
  card(3, "Journey", "moons waves", E),
  card(3, "Painter", "suns knots", P),
  card(3, "Savage", "leaves wyrms", P),
  card(4, "Mountain", "moons suns", L),
  card(4, "Sailor", "waves leaves", P),
  card(4, "Battle", "wyrms knots", E),
  card(5, "Forest", "moons leaves", L),
  card(5, "Discovery", "suns waves", E),
  card(5, "Soldier", "wyrms knots", P),
  card(6, "Lunatic", "moons waves", P),
  card(6, "Penitent", "suns wyrms", P),
  card(6, "Market", "leaves knots", L, E),
  card(7, "Chance Meeting", "moons leaves", E),
  card(7, "Castle", "suns knots", L),
  card(7, "Cave", "waves wyrms", L),
  card(8, "Diplomat", "moons suns", P),
  card(8, "Mill", "waves leaves", L),
  card(8, "Betrayal", "wyrms knots", E),
  card(9, "Pact", "moons suns", E),
  card(9, "Darkness", "waves wyrms", L),
  card(9, "Merchant", "leaves knots", P),
  card(CROWN, "Huntress", "moons", P),
  card(CROWN, "Bard", "suns", P),
  card(CROWN, "Sea", "waves", L),
  card(CROWN, "End", "leaves", L, E),
  card(CROWN, "Calamity", "wyrms", E),
  card(CROWN, "Windfall", "knots", E),
]);

const BY_ID = new Map(DECK.map((c) => [c.id, c]));

// The card with id `id`, e.g. "sailor", "chance-meeting" or "ace-of-moons".
export function cardById(id) {
  const c = BY_ID.get(id);
  if (!c) throw new Error(`no Decktet card "${id}"`);
  return c;
}

export const isAce = (c) => c.rank === ACE;
export const isPersonality = (c) => c.types.includes(P);
export const shareSuit = (a, b) => a.suits.some((s) => b.suits.includes(s));

// "the Sailor", "the Ace of Moons": for sentences.
export const theCard = (c) => `the ${c.name}`;

// "Sailor, 4 of Waves and Leaves", "Ace of Moons": in full.
export function cardName(c) {
  if (isAce(c)) return c.name;
  return `${c.name}, ${c.rank === CROWN ? "Crown" : c.rank} of ${c.suits.map((s) => SUIT_NAMES[s]).join(" and ")}`;
}
