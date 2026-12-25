// Jacynth's AI. MCTS over the Game would see the opponent's hand and the
// tree would be very wide, so the game makes its own choice (aiMove): it
// lists whole turns (a card, a space and a token), keeps those that look
// best at once, and plays each out many times. Before every round of
// playouts the cards the player cannot see are dealt afresh, to the
// opponent's hand and the deck; every turn then faces the same deals.
// The half that does worst is dropped as the time passes.

import { shuffle } from "../../common/rng.js";
import { CELLS, RANK, SUITS_OF, openCells, survey } from "./city.js";

const KEPT = 40;             // turns that get playouts
const TOKENS_TRIED = 3;      // the best places for a token, for each card played
const POINTS_SCALE = 7;      // a lead of this many points is a 73% win
const SAMPLES = 4;           // cards tried for each move of a playout
const now = () => performance.now();

// Working space for survey(), overwritten by each look().
const at = new Int8Array(CELLS * 2);
const size = new Int8Array(CELLS * 2);
const owner = new Int8Array(CELLS * 2);

// Survey the city; returns player p's lead in points.
function look(s, p) {
  const n = survey(s.cards, s.tokens, at, size, owner);
  let lead = 0;
  for (let d = 0; d < n; d++) if (owner[d]) lead += owner[d] === p ? size[d] : -size[d];
  return lead;
}

// What a token of p's on cell c would gain now, as last surveyed, with a
// little for a high card, which holds its districts better; -1 if it may
// not go there.
function claim(s, c, p) {
  if (s.cards[c] < 0 || s.tokens[c]) return -1;
  let gain = 0;
  for (let i = 0; i < SUITS_OF[s.cards[c]].length; i++) {
    const d = at[c * 2 + i];
    if (owner[d] && owner[d] !== p) return -1;
    if (!owner[d]) gain += size[d];
  }
  return gain && gain + RANK[s.cards[c]] * 0.2;
}

// What keeping a token for later is worth: nothing once there are no more
// turns than tokens.
const keepValue = (s, p, later) => (s.left[p] > later ? 0 : Math.min(6, 2 + 0.4 * later));

// Play `s` out to the end, quickly but not blindly: each move is the best of
// a few at random, and a token goes down when it gains enough. s.deck is
// drawn from its end.
function playOut(s, p, rng, openNow) {
  let open = openNow;
  for (let who = p; s.hands[who].length; who = 3 - who) {
    const hand = s.hands[who];
    let best = -Infinity;
    let bestCard = 0;
    let bestCell = 0;
    for (let k = 0; k < SAMPLES; k++) {
      const i = Math.floor(rng() * hand.length);
      const c = open[Math.floor(rng() * open.length)];
      s.cards[c] = hand[i];
      const v = look(s, who);
      s.cards[c] = -1;
      if (v > best) { best = v; bestCard = i; bestCell = c; }
    }
    s.cards[bestCell] = hand[bestCard];
    hand.splice(bestCard, 1);
    if (s.left[who]) {
      look(s, who);
      const later = hand.length + ((s.deck.length + 1) >> 1);
      const enough = s.left[who] > later ? 0 : 3 + rng() * 5;
      let gain = enough;
      let cell = -1;
      for (let c = 0; c < CELLS; c++) {
        const g = claim(s, c, who);
        if (g > gain) { gain = g; cell = c; }
      }
      if (cell >= 0) { s.tokens[cell] = who; s.left[who]--; }
    }
    if (s.deck.length) hand.push(s.deck.pop());
    open = openCells(s.cards);
  }
}

// The turns worth trying from `state`, best first by a first glance:
// { card, cell, token } (token -1: none), or with the card already played
// only { token }.
function turns(s, p) {
  const out = [];
  // The turns p has after this one.
  const later = s.hands[p].length - (s.phase === "play" ? 1 : 0) + ((s.deckSize + 1) >> 1);
  const tokens = (card, cell) => {
    const lead = look(s, p);
    out.push({ card, cell, token: -1, v: lead });
    if (!s.left[p]) return;
    const cost = keepValue(s, p, later);
    const places = [];
    for (let c = 0; c < CELLS; c++) {
      const g = claim(s, c, p);
      if (g >= 0) places.push({ card, cell, token: c, v: lead + g - cost });
    }
    places.sort((a, b) => b.v - a.v);
    out.push(...places.slice(0, card === null ? CELLS : TOKENS_TRIED));
  };
  if (s.phase === "token") tokens(null, null);
  else {
    for (const cell of openCells(s.cards)) {
      for (const card of s.hands[p]) {
        s.cards[cell] = card;
        tokens(card, cell);
        s.cards[cell] = -1;
      }
    }
  }
  return out.sort((a, b) => b.v - a.v);
}

export function chooseMove(state, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  const p = state.turn;
  const foe = 3 - p;
  // What p does not see, in a fixed order, so nothing leaks through it.
  const unseen = [...state.deck, ...state.hands[foe]].sort((a, b) => a - b);
  const foeCards = state.hands[foe].length;
  const base = {
    cards: state.cards.slice(), tokens: state.tokens.slice(), left: state.left.slice(),
    hands: state.hands.map((h) => h.slice()), deckSize: state.deck.length, turn: p, phase: state.phase,
  };
  let field = turns(base, p).slice(0, KEPT).map((t) => ({ ...t, sum: 0 }));
  const deadline = now() + timeMs;
  const rounds = Math.max(1, Math.ceil(Math.log2(field.length)));
  const s = { ...base, hands: [[], [], []], deck: [] };
  let played = 0;
  let deals = 0;

  // One playout of turn t against the deal `hidden`.
  const tryTurn = (t, hidden) => {
    s.cards.set(base.cards);
    s.tokens.set(base.tokens);
    for (const q of [1, 2]) s.left[q] = base.left[q];
    s.deck = hidden.slice(foeCards);
    s.hands[foe] = hidden.slice(0, foeCards);
    s.hands[p] = base.hands[p].filter((c) => c !== t.card);
    if (t.card !== null) s.cards[t.cell] = t.card;
    if (t.token >= 0) { s.tokens[t.token] = p; s.left[p]--; }
    if (s.deck.length) s.hands[p].push(s.deck.pop());
    playOut(s, foe, rng, openCells(s.cards));
    return 1 / (1 + Math.exp(-look(s, p) / POINTS_SCALE));
  };

  s.cards = base.cards.slice();
  s.tokens = base.tokens.slice();
  s.left = base.left.slice();
  const start = now();
  for (let r = 1; r <= rounds && field.length > 1; r++) {
    // Each round has an equal share of the time.
    const until = start + ((deadline - start) * r) / rounds;
    const most = (iterations * r) / rounds;
    let whole = false;       // every turn left has met every deal
    while (now() < until && played < most) {
      const hidden = shuffle(unseen.slice(), rng);
      for (const t of field) t.sum += tryTurn(t, hidden);
      played += field.length;
      deals++;
      whole = true;
    }
    if (!whole) continue;
    field.sort((a, b) => b.sum - a.sum);
    field = field.slice(0, Math.ceil(field.length / 2));
  }
  const best = field[0];
  if (state.phase === "token") return best.token < 0 ? "pass" : [best.token];
  return `play:${best.card}:${best.cell}`;
}
