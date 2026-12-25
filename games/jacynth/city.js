// Jacynth's city, with no DOM: the 6x6 grid of cards, its districts and who
// controls them. Shared by the rules (game.js), the AI (ai.js) and the page.
//
// cards[cell] is a card's index in DECK, or -1; tokens[cell] is the player
// whose token stands there, or 0.

import { DECK, SUITS } from "../../common/decktet/deck.js";

export const SIZE = 6;
export const CELLS = SIZE * SIZE;

// Per card index: its rank, and its suits as indices into SUITS.
export const RANK = DECK.map((c) => c.rank);
export const SUITS_OF = DECK.map((c) => c.suits.map((s) => SUITS.indexOf(s)));

// The cells sharing an edge with each cell. Cell 0 is a1, the bottom left.
export const NEAR = Array.from({ length: CELLS }, (_, c) => {
  const col = c % SIZE;
  const row = Math.floor(c / SIZE);
  return [[1, 0], [0, 1], [-1, 0], [0, -1]]
    .map(([dc, dr]) => [col + dc, row + dr])
    .filter(([x, y]) => x >= 0 && x < SIZE && y >= 0 && y < SIZE)
    .map(([x, y]) => y * SIZE + x);
});

// The empty cells beside a card, where a card may be played.
export function openCells(cards) {
  const out = [];
  for (let c = 0; c < CELLS; c++) if (cards[c] < 0 && NEAR[c].some((n) => cards[n] >= 0)) out.push(c);
  return out;
}

// Find the districts. Fills `at` (CELLS * 2: each card's district by each of
// its suits, or -1), `size` and `owner` (by district: its number of cards,
// and the player with a token on its highest ranked card that has one, or
// 0), and returns the number of districts. No two cards of a suit share a
// rank, so control is never tied.
const queue = new Int8Array(CELLS);
export function survey(cards, tokens, at, size, owner) {
  at.fill(-1);
  let n = 0;
  for (let start = 0; start < CELLS; start++) {
    if (cards[start] < 0) continue;
    const suits = SUITS_OF[cards[start]];
    for (let i = 0; i < suits.length; i++) {
      if (at[start * 2 + i] >= 0) continue;
      const suit = suits[i];
      let best = 0;
      let who = 0;
      let count = 1;
      queue[0] = start;
      at[start * 2 + i] = n;
      for (let q = 0; q < count; q++) {
        const c = queue[q];
        if (tokens[c] && RANK[cards[c]] > best) { best = RANK[cards[c]]; who = tokens[c]; }
        const near = NEAR[c];
        for (let k = 0; k < near.length; k++) {
          const m = near[k];
          if (cards[m] < 0) continue;
          const theirs = SUITS_OF[cards[m]];
          const j = theirs[0] === suit ? 0 : theirs[1] === suit ? 1 : -1;
          if (j < 0 || at[m * 2 + j] >= 0) continue;
          at[m * 2 + j] = n;
          queue[count++] = m;
        }
      }
      size[n] = count;
      owner[n] = who;
      n++;
    }
  }
  return n;
}

// The districts as { at, size, owner, n, scores }: scores[p] is player p's
// points.
export function districts(cards, tokens) {
  const at = new Int8Array(CELLS * 2);
  const size = new Int8Array(CELLS * 2);
  const owner = new Int8Array(CELLS * 2);
  const n = survey(cards, tokens, at, size, owner);
  const scores = [0, 0, 0];
  for (let d = 0; d < n; d++) if (owner[d]) scores[owner[d]] += size[d];
  return { at, size, owner, n, scores };
}

// Whether `player` may put a token on `cell`, given the districts: on a card
// without a token, none of whose districts the opponent controls.
export function mayClaim(cards, tokens, { at, owner }, cell, player) {
  if (cards[cell] < 0 || tokens[cell]) return false;
  for (let i = 0; i < 2; i++) {
    const d = at[cell * 2 + i];
    if (d >= 0 && owner[d] && owner[d] !== player) return false;
  }
  return true;
}
