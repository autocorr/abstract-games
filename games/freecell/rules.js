// FreeCell: the rules, with no DOM. A card is { id, suit, rank }: suit "S",
// "H", "D" or "C", rank 1-13 (Ace 1, Jack 11, Queen 12, King 13), id 0-51 so
// the page can follow it as it moves.
//
// A game is the eight columns (each listed from its deepest card, so its last
// card is the one you can play onto), the four free cells (a card or null),
// the four foundations (one per suit, in FOUNDATION_SUITS order, each listed
// from its Ace), the deal number and a count of moves. The page keeps
// everything else.
//
// A place is { pile, i }: pile "col", "cell" or "home" (a foundation), i its
// index. A place you take cards from also has `index`, the first card taken
// from a column.

export const COLUMNS = 8;
export const CELLS = 4;
export const DECK_SIZE = 52;
export const DEALS = 32000;
// Microsoft's deal 11982, the one of its 32000 that cannot be won.
export const UNWINNABLE = [11982];

export const SUITS = ["C", "D", "H", "S"];
export const FOUNDATION_SUITS = ["S", "H", "C", "D"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
const RANK_NAMES = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const cardName = (card) => `${RANK_NAMES[card.rank] ?? card.rank} of ${SUIT_NAMES[card.suit]}`;
export const isRed = (card) => card.suit === "D" || card.suit === "H";
export const last = (col) => col[col.length - 1];

// The deck of Microsoft FreeCell deal `n` (1-32000), in the order dealt: its
// card k is the k-th card of the deck (Aces first, then 2s, each rank in the
// order Clubs, Diamonds, Hearts, Spades), shuffled by the C runtime's rand()
// seeded with n.
export function dealDeck(n) {
  let seed = n;
  const rand = () => {
    seed = (seed * 214013 + 2531011) % 2147483648;
    return Math.floor(seed / 65536);
  };
  const order = Array.from({ length: DECK_SIZE }, (_, k) => DECK_SIZE - 1 - k);
  for (let i = 0; i < DECK_SIZE; i++) {
    const j = DECK_SIZE - 1 - (rand() % (DECK_SIZE - i));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((k) => ({ id: k, suit: SUITS[k % 4], rank: Math.floor(k / 4) + 1 }));
}

// A deal number at random, never the unwinnable one.
export function randomDeal(rng = Math.random) {
  for (;;) {
    const n = 1 + Math.floor(rng() * DEALS);
    if (!UNWINNABLE.includes(n)) return n;
  }
}

// A new game: deal `n`'s 52 cards face up in rows across the eight columns,
// seven to each of the first four and six to the rest. `deck` (dealt from its
// first card) replaces the deal for tests.
export function newGame(n = 1, { deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c })) : dealDeck(n);
  const columns = Array.from({ length: COLUMNS }, () => []);
  cards.forEach((card, k) => columns[k % COLUMNS].push(card));
  return {
    deal: n,
    columns,
    cells: Array(CELLS).fill(null),
    homes: FOUNDATION_SUITS.map(() => []),
    moves: 0,
    won: false,
  };
}

// Where the sequence at the end of column `col` starts: its last card and
// every card above it in alternating colors, each one rank higher.
export function runStart(col) {
  let i = col.length - 1;
  if (i < 0) return 0;
  while (i > 0) {
    const above = col[i - 1];
    const card = col[i];
    if (isRed(above) === isRed(card) || above.rank !== card.rank + 1) break;
    i--;
  }
  return i;
}

const freeCells = (s) => s.cells.filter((c) => !c).length;
const emptyColumns = (s) => s.columns.filter((c) => !c.length).length;

// The most cards you may move together: as many as you could move one at a
// time through the free cells and empty columns. A move to an empty column
// cannot use that column on the way.
export function maxMove(s, toEmpty = false) {
  return (freeCells(s) + 1) * 2 ** Math.max(0, emptyColumns(s) - (toEmpty ? 1 : 0));
}

// The cards a place gives up: from a column, its cards from `index` on; from
// a free cell, its card.
export function cardsAt(s, from) {
  if (from.pile === "col") return s.columns[from.i]?.slice(from.index) ?? [];
  if (from.pile === "cell") return s.cells[from.i] ? [s.cells[from.i]] : [];
  return [];
}

// Whether the cards at `from` may be picked up: a free cell's card, or the
// cards of a column from `index` on, if they are a sequence.
export function canLift(s, from) {
  if (s.won) return false;
  if (from.pile === "cell") return !!s.cells[from.i];
  if (from.pile !== "col") return false;
  const col = s.columns[from.i];
  return !!col && from.index >= runStart(col) && from.index < col.length;
}

// The foundation that takes `card`.
export const homeOf = (card) => FOUNDATION_SUITS.indexOf(card.suit);

// Whether `card` may go to its foundation: its Ace, or the next rank up.
export const fitsHome = (s, card) => s.homes[homeOf(card)].length === card.rank - 1;

// Whether the cards at `from` may move to `to`: one card to an empty free
// cell or to its foundation; onto a card of the other color one rank higher;
// or to an empty column, as many as maxMove allows.
export function canMove(s, from, to) {
  if (!canLift(s, from)) return false;
  if (from.pile === to.pile && from.i === to.i) return false;
  const cards = cardsAt(s, from);
  const first = cards[0];
  if (to.pile === "cell") return cards.length === 1 && to.i >= 0 && to.i < CELLS && !s.cells[to.i];
  if (to.pile === "home") return cards.length === 1 && to.i === homeOf(first) && fitsHome(s, first);
  if (to.pile !== "col") return false;
  const target = s.columns[to.i];
  if (!target) return false;
  if (!target.length) return cards.length <= maxMove(s, true);
  const onto = last(target);
  return isRed(onto) !== isRed(first) && onto.rank === first.rank + 1 && cards.length <= maxMove(s);
}

// Every place the cards at `from` may move to, best first: their foundation;
// onto a card; then a free cell before an empty column for one card. Moves
// that change nothing (a whole column to an empty one, a free cell's card to
// another) are left out.
export function targets(s, from) {
  const cards = cardsAt(s, from);
  if (!cards.length || !canLift(s, from)) return [];
  const out = [];
  const add = (to) => { if (canMove(s, from, to)) out.push(to); };
  add({ pile: "home", i: homeOf(cards[0]) });
  const start = from.pile === "col" ? from.i : -1;
  const order = Array.from({ length: COLUMNS }, (_, k) => (start + 1 + k + COLUMNS) % COLUMNS);
  for (const i of order) if (s.columns[i].length) add({ pile: "col", i });
  const wholeColumn = from.pile === "col" && from.index === 0;
  if (from.pile === "col" && cards.length === 1) {
    const cell = s.cells.findIndex((c) => !c);
    if (cell >= 0) add({ pile: "cell", i: cell });
  }
  if (!wholeColumn) {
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

function checkWon(s) {
  if (s.homes.every((p) => p.length === 13)) s.won = true;
}

// Move every card that can no longer be wanted (see safeHome) from the ends
// of the columns and the free cells to the foundations, until none is left.
// Returns the cards moved, in order.
export function autoplay(s) {
  const moved = [];
  for (let again = true; again;) {
    again = false;
    const sources = [
      ...s.cells.map((c, i) => [c, () => { s.cells[i] = null; }]),
      ...s.columns.map((col) => [last(col), () => col.pop()]),
    ];
    for (const [card, take] of sources) {
      if (!card || !safeHome(s, card)) continue;
      take();
      s.homes[homeOf(card)].push(card);
      moved.push(card);
      again = true;
    }
  }
  checkWon(s);
  return moved;
}

// Move the cards at `from` to `to`, then play safe cards to the foundations.
// Returns the cards autoplay moved.
export function move(s, from, to, { auto = true } = {}) {
  if (s.won) throw new Error("the game is over");
  if (!canMove(s, from, to)) throw new Error(`cannot move from ${from.pile} ${from.i + 1} to ${to.pile} ${to.i + 1}`);
  const cards = from.pile === "col" ? s.columns[from.i].splice(from.index) : [s.cells[from.i]];
  if (from.pile === "cell") s.cells[from.i] = null;
  if (to.pile === "col") s.columns[to.i].push(...cards);
  else if (to.pile === "cell") s.cells[to.i] = cards[0];
  else s.homes[to.i].push(cards[0]);
  s.moves++;
  if (auto) return autoplay(s);
  checkWon(s);
  return [];
}

// Whether any move is left that changes something.
export function hasMoves(s) {
  if (s.won) return false;
  const froms = [
    ...s.cells.map((c, i) => ({ pile: "cell", i })),
    ...s.columns.map((col, i) => ({ pile: "col", i, index: col.length - 1 })),
  ];
  return froms.some((from) => targets(s, from).length > 0);
}
