// Cribbage Solitaire: the rules, with no DOM. The 52 cards are dealt face up
// into four columns of 13. You play the last card of any column onto the
// stack, scoring as in the play of Cribbage, as long as the stack's count
// stays at 31 or under. When no card fits, you must start a new stack. You
// win by scoring 61 points; play goes on until every card is played.
//
// A card is { id, suit, rank } as in common/cards/waste.js. A game is the
// deal number, the columns (each card's next playable card last), the stack
// (its top card last), the number of cards in finished stacks, and the score.

import { dealDeck, last } from "../../common/cards/waste.js";

export { DEALS, cardName, randomDeal } from "../../common/cards/waste.js";

export const COLUMNS = 4;
export const PER_COLUMN = 13;
export const LIMIT = 31;
export const GOAL = 61;

// A card's value in the count: Ace 1, face cards 10.
export const value = (card) => Math.min(card.rank, 10);

// A new game of deal `n`, dealt into the columns in turn. `deck` (dealt from
// its first card) replaces the deal for tests.
export function newGame(n = 1, { deck = null } = {}) {
  const cards = deck ? deck.map((c, id) => ({ id, ...c })) : dealDeck(n);
  const columns = Array.from({ length: COLUMNS }, () => []);
  cards.forEach((card, k) => columns[k % COLUMNS].push(card));
  return { deal: n, columns, stack: [], done: 0, score: 0 };
}

export const count = (s) => s.stack.reduce((t, c) => t + value(c), 0);

// Whether the last card of column `c` may be played onto the stack.
export function canPlay(s, c) {
  const card = last(s.columns[c]);
  return !!card && count(s) + value(card) <= LIMIT;
}

export const playable = (s) => s.columns.map((_, c) => c).filter((c) => canPlay(s, c));
export const cardsLeft = (s) => s.columns.reduce((t, col) => t + col.length, 0);

// Whether you must start a new stack: cards are left, but none fits.
export const mustGo = (s) => cardsLeft(s) > 0 && playable(s).length === 0;

// The points a stack scores for its top card, as a list of { kind, points }:
//   "heels"  a Jack that starts a stack, 2
//   "15"     the count is 15, 2
//   "31"     the count is 31, 2
//   "set"    the top 2, 3 or 4 cards are of one rank, 2, 6 or 12 (n of them)
//   "run"    the top 3 to 7 cards are of ranks next to each other, in any
//            order, one point a card (the longest such run counts)
export function scoreStack(stack) {
  const out = [];
  const n = stack.length;
  if (!n) return out;
  const top = stack[n - 1];
  const total = stack.reduce((t, c) => t + value(c), 0);
  if (n === 1 && top.rank === 11) out.push({ kind: "heels", points: 2 });
  if (total === 15) out.push({ kind: "15", points: 2 });
  if (total === LIMIT) out.push({ kind: "31", points: 2 });
  let same = 1;
  while (same < n && stack[n - 1 - same].rank === top.rank) same++;
  if (same >= 2) {
    out.push({ kind: "set", n: same, points: same * (same - 1) });
    return out;
  }
  let run = 0;
  const seen = new Set();
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 1; k <= n; k++) {
    const r = stack[n - k].rank;
    if (seen.has(r)) break;
    seen.add(r);
    lo = Math.min(lo, r);
    hi = Math.max(hi, r);
    if (k >= 3 && hi - lo + 1 === k) run = k;
  }
  if (run) out.push({ kind: "run", n: run, points: run });
  return out;
}

// Play the last card of column `c` onto the stack. Returns what it scored.
export function play(s, c) {
  if (!canPlay(s, c)) throw new Error(`cannot play column ${c}`);
  s.stack.push(s.columns[c].pop());
  const scored = scoreStack(s.stack);
  for (const p of scored) s.score += p.points;
  return scored;
}

// Start a new stack, setting the old one aside. Allowed only when no card fits.
export function go(s) {
  if (!mustGo(s)) throw new Error("a card can still be played");
  s.done += s.stack.length;
  s.stack = [];
}

export const isWon = (s) => s.score >= GOAL;
export const isOver = (s) => cardsLeft(s) === 0;

// A short name for a scoring, e.g. "Fifteen", "Run of 4".
export function scoringName(p) {
  switch (p.kind) {
    case "heels": return "Jack first";
    case "15": return "Fifteen";
    case "31": return "Thirty-one";
    case "set": return ["", "", "Pair", "Three of a kind", "Four of a kind"][p.n];
    default: return `Run of ${p.n}`;
  }
}
