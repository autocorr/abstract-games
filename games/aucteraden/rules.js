// Aucteraden, by Jack Neal: the rules, with no DOM, for the Decktet's basic
// deck. Cards are those of common/decktet/deck.js.
//
// A game is the deck (its top first), the market (three slots, the free one
// last; a card's slot sets its price, and empty slots come first), the
// tableau (a list of { card, x, y }, wherever the first card is), the chips
// left of each suit, the number of markets discarded, the cards out of the
// game, and whether it is over.
//
// Where the rules leave room, as played here: discarding the market takes the
// whole turn, and a new one is dealt; an Ace and a Crown in one chain earn 4
// in all (as on the designer's score sheet), and the bonuses count for a
// chain of one card too; a chain as long as another counts if its bonus is
// better.

import { shuffle } from "../../common/rng.js";
import { CROWN, DECK, SUITS, isAce, shareSuit } from "../../common/decktet/deck.js";

export const SIZE = 4;           // the tableau's rows and columns
export const MARKET = 3;
export const CHIPS = 4;          // of each suit
export const WIN = 40;
export const GREAT_WIN = 50;
export const PENALTY = 5;        // for an empty space, or a suit's chips
export const DISCARD_PENALTY = 3;
const CHAIN_POINTS = [-5, -5, 2, 5, 9, 14, 20, 30];

// A new game from a shuffled deck, or from the given one (top first).
export function newGame(rng = Math.random, deck = null) {
  const s = {
    deck: deck ? deck.slice() : shuffle(DECK.slice(), rng),
    market: [], tableau: [], chips: Object.fromEntries(SUITS.map((c) => [c, CHIPS])),
    discards: 0, removed: [], over: false,
  };
  // The first card dealt is on the left.
  s.market = s.deck.splice(0, MARKET);
  return s;
}

export function copyState(s) {
  return { ...s, deck: s.deck.slice(), market: s.market.slice(), tableau: s.tableau.slice(), chips: { ...s.chips }, removed: s.removed.slice() };
}

// The chips that the market's slot `i` costs: 2, 1 or 0.
export const price = (i) => MARKET - 1 - i;

// The suits whose chips can pay for the card in slot `i` (none if it is free).
export const payable = (s, i) => (price(i) ? s.market[i].suits.filter((c) => s.chips[c] >= price(i)) : []);

const isEnd = (c) => isAce(c) || c.rank === CROWN;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => `${x},${y}`;
const byPlace = (tableau) => new Map(tableau.map((t) => [key(t.x, t.y), t]));

// The smallest rectangle around the tableau.
export function bounds(tableau) {
  const xs = tableau.map((t) => t.x);
  const ys = tableau.map((t) => t.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// Where `card` may go: beside a card, within four rows and columns, and no
// Ace or Crown beside another. The first card may go anywhere: (0, 0).
export function spots(s, card) {
  if (!s.tableau.length) return [{ x: 0, y: 0 }];
  const at = byPlace(s.tableau);
  const b = bounds(s.tableau);
  const found = new Map();
  for (const t of s.tableau) {
    for (const [dx, dy] of DIRS) {
      const x = t.x + dx;
      const y = t.y + dy;
      if (at.has(key(x, y)) || found.has(key(x, y))) continue;
      if (Math.max(b.x1, x) - Math.min(b.x0, x) >= SIZE || Math.max(b.y1, y) - Math.min(b.y0, y) >= SIZE) continue;
      if (isEnd(card) && DIRS.some(([ex, ey]) => { const n = at.get(key(x + ex, y + ey)); return n && isEnd(n.card); })) continue;
      found.set(key(x, y), { x, y });
    }
  }
  return [...found.values()];
}

// Whether you can buy the card in slot `i` and place it.
export const canBuy = (s, i) =>
  !s.over && Boolean(s.market[i]) && (price(i) === 0 || payable(s, i).length > 0) && spots(s, s.market[i]).length > 0;
export const canPlace = (s) => s.market.some((_, i) => canBuy(s, i));

// Buy the card in slot `i` with chips of `suit` (null if it is free), and
// place it at (x, y). Returns what refill() does.
export function buy(s, i, suit, x, y) {
  if (s.over) throw new Error("the game is over");
  const card = s.market[i];
  if (!card) throw new Error("no card there");
  if (price(i) ? !payable(s, i).includes(suit) : suit !== null) throw new Error(`that does not pay for the ${card.name}`);
  if (!spots(s, card).some((p) => p.x === x && p.y === y)) throw new Error(`the ${card.name} cannot go there`);
  put(s, i, suit, x, y);
  if (s.tableau.length === SIZE * SIZE) {
    s.over = true;
    return { dealt: 0, swept: [] };
  }
  return refill(s);
}

function put(s, i, suit, x, y) {
  if (suit) s.chips[suit] -= price(i);
  s.tableau.push({ card: s.market[i], x, y });
  s.market[i] = null;
}

// The state just after buying, before the refill: to show what it scores.
export function preview(s, i, suit, x, y) {
  const next = copyState(s);
  put(next, i, suit, x, y);
  return next;
}

// Discard the whole market for a penalty. Returns what refill() does.
export function discardMarket(s) {
  if (s.over) throw new Error("the game is over");
  s.removed.push(...s.market.filter(Boolean));
  s.market = Array(MARKET).fill(null);
  s.discards++;
  return refill(s);
}

// Slide the market along to its free end and deal it back up. The first card
// dealt sweeps out those that share a suit with it. The game is over if the
// market stays empty. Returns { dealt, swept, by }: the number of cards
// dealt, the cards swept out, and the card that did it.
function refill(s) {
  const before = s.deck.length;
  let row = s.market.filter(Boolean);
  let swept = [];
  const by = s.deck.shift() ?? null;
  if (by) {
    swept = row.filter((c) => shareSuit(c, by));
    row = [by, ...row.filter((c) => !shareSuit(c, by))];
    while (row.length < MARKET && s.deck.length) row.unshift(s.deck.shift());
  }
  s.removed.push(...swept);
  s.market = [...Array(MARKET - row.length).fill(null), ...row];
  s.over = row.length === 0;
  return { dealt: before - s.deck.length, swept, by };
}

const bonusOf = (chain) => {
  const ace = isAce(chain[0].card);
  const crown = chain.at(-1).card.rank === CROWN;
  return ace && crown ? 4 : crown ? 2 : ace ? 1 : 0;
};

// The longest chain of `suit`, as tableau entries: neighbors in rising rank.
export function chainOf(tableau, suit) {
  const own = tableau.filter((t) => t.card.suits.includes(suit));
  let best = [];
  const extend = (chain) => {
    if (chain.length > best.length || (chain.length === best.length && bonusOf(chain) > bonusOf(best))) best = chain;
    const end = chain.at(-1);
    for (const t of own) {
      if (t.card.rank > end.card.rank && Math.abs(t.x - end.x) + Math.abs(t.y - end.y) === 1) extend([...chain, t]);
    }
  };
  for (const t of own) extend([t]);
  return best;
}

// The score as it stands, in parts: for each suit its chain, the points for
// it (with any bonus) and the penalty if all or none of its chips are spent.
export function score(s) {
  const suits = SUITS.map((suit) => {
    const chain = chainOf(s.tableau, suit);
    const points = CHAIN_POINTS[Math.min(chain.length, CHAIN_POINTS.length - 1)] + (chain.length ? bonusOf(chain) : 0);
    return { suit, chain, points, chips: s.chips[suit] === 0 || s.chips[suit] === CHIPS ? -PENALTY : 0 };
  });
  const sum = (part) => suits.reduce((t, r) => t + r[part], 0);
  const parts = {
    chains: sum("points"), chips: sum("chips"),
    empty: 0 - PENALTY * (SIZE * SIZE - s.tableau.length), discards: 0 - DISCARD_PENALTY * s.discards,
  };
  return { suits, ...parts, total: parts.chains + parts.chips + parts.empty + parts.discards };
}
