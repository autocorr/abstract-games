// Adaman, by P.D. Magnus: the rules, with no DOM, for the Decktet's basic
// deck. Cards are those of common/decktet/deck.js.
//
// A game is the deck (its top first), the capital and the resources (five
// slots each, null when empty, so cards keep their places), the palace (a
// list of personalities), the personalities controlled, the other cards
// discarded, and the result once it is over: "win", "stuck" (no legal move)
// or "exposed" (a sixth personality came to the palace).
//
// Where the rules leave room, as played here: you win as soon as you control
// the eleventh personality, so your resources are not refilled before the
// score; a controlled resource takes a slot in your row before the refill.

import { shuffle } from "../../common/rng.js";
import { DECK, isPersonality, shareSuit } from "../../common/decktet/deck.js";

export const ROW = 5;            // the slots of the capital and of the resources
export const PALACE_MAX = 5;     // one more personality ends the game
export const PERSONALITIES = DECK.filter(isPersonality);

// A new game from a shuffled deck, or from the given one (top first).
export function newGame(rng = Math.random, deck = null) {
  const s = {
    deck: deck ? deck.slice() : shuffle(DECK.slice(), rng),
    capital: Array(ROW).fill(null),
    resources: Array(ROW).fill(null),
    palace: [],
    controlled: [],
    discard: [],
    result: null,
  };
  refill(s);
  return s;
}

// Deal the capital up to five cards, then the resources, where a personality
// goes to the palace instead; then see whether the game is over. Returns the
// number of cards dealt.
function refill(s) {
  const before = s.deck.length;
  for (let i = 0; i < ROW && s.deck.length; i++) s.capital[i] ??= s.deck.shift();
  for (let i = 0; i < ROW && !s.result; i++) {
    while (s.resources[i] === null && s.deck.length && !s.result) {
      const c = s.deck.shift();
      if (!isPersonality(c)) s.resources[i] = c;
      else if (s.palace.push(c) > PALACE_MAX) s.result = "exposed";
    }
  }
  if (!s.result && !hasMove(s)) s.result = "stuck";
  return before - s.deck.length;
}

export const total = (cards) => cards.reduce((t, c) => t + c.rank, 0);

// The cards you may try to control: those in the palace and the capital.
export const targets = (s) => [...s.palace, ...s.capital.filter(Boolean)];

// Whether discarding `cards` controls `target`.
export const pays = (target, cards) =>
  cards.length > 0 && cards.every((c) => shareSuit(c, target)) && total(cards) >= target.rank;

// The resources that share a suit with `target`, and whether they suffice.
export const usable = (s, target) => s.resources.filter((c) => c && shareSuit(c, target));
export const canControl = (s, target) => !s.result && pays(target, usable(s, target));
export const hasMove = (s) => targets(s).some((t) => pays(t, usable(s, t)));

// Control `target` by discarding `cards` from the resources. Returns the
// number of cards dealt afterward.
export function control(s, target, cards) {
  if (s.result) throw new Error("the game is over");
  if (!targets(s).includes(target)) throw new Error(`the ${target.name} is not in the palace or the capital`);
  if (new Set(cards).size !== cards.length || !cards.every((c) => s.resources.includes(c))) throw new Error("those cards are not among your resources");
  if (!pays(target, cards)) throw new Error(`those cards do not control the ${target.name}`);
  for (const c of cards) s.resources[s.resources.indexOf(c)] = null;
  s.discard.push(...cards);
  if (s.palace.includes(target)) s.palace = s.palace.filter((c) => c !== target);
  else s.capital[s.capital.indexOf(target)] = null;
  if (isPersonality(target)) s.controlled.push(target);
  else s.resources[s.resources.indexOf(null)] = target;
  if (s.controlled.length === PERSONALITIES.length) {
    s.result = "win";
    return 0;
  }
  return refill(s);
}

// The score: the ranks of the personalities controlled, plus those of your
// resources if you won; nothing if you were exposed.
export function score(s) {
  if (s.result === "exposed") return 0;
  return total(s.controlled) + (s.result === "win" ? total(s.resources.filter(Boolean)) : 0);
}

// A shuffled game you can play: about one deal in forty is over before your
// first turn, and is dealt again.
export function dealPlayable(rng = Math.random) {
  let s = newGame(rng);
  while (s.result) s = newGame(rng);
  return s;
}
