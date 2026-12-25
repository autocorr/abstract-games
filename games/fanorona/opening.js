// The AI's side of the pie offer (see game.js): which position to offer, and
// whether to swap. Pure: no DOM.
//
// The generic search can't do this well. It counts the first player's three
// turns as one, so it can hardly look past them, and it scores a swap one ply
// shallower than a reply, which in a game of captures shifts the score by
// more than most openings differ, so that it would nearly always swap or
// never. Here a position's value is one number, the search's score for Black,
// to move next, averaged over its last two depths so that it doesn't depend
// on whose move the search ends with.
//
// An even position doesn't score 0. Over 6,701 self-play games from the closer
// positions, Black and White won equally often at about +90 with optional
// further captures and +70 with compulsory ones. Black swaps below EVEN. The
// first player aims for EVEN too, but lower after a shallow search: most of
// the positions favor Black, so one that only looks even is likely to as well.
//
// On the 9x5 board the first player offers one of the positions listed in
// OFFERS, found even both by long searches and by the results of self-play.
// Elsewhere it searches: before each of its opening moves it looks at as many
// of the positions still in reach as time allows, then harder at the evenest.

import { alphaBeta } from "../../common/ai/alphabeta.js";
import { shuffle } from "../../common/rng.js";

// Even positions to offer on the 9x5 board, by the further captures option,
// each packed by pack().
export const OFFERS = {
  optional: `
    49cn94dy3q60f08 48cnm0kfq27ow1q 48d7v1iljb8bo68 48d7v1in827ow28 49ru44dygh8ia3x 49ru44d0w88h0jq
    49ru442m9q7unlx 49ru44e0587vhzx 48hpv3ezlk8j9f8 13v7u45iwz2uik8 45z5d4dv3q8gz26 49ruc4d8sh7wriq
    49ru44cfjb8j9k8 3tbgm4czsb2ugxq 3tbiv4bojb51tzh 3tbgv45duk7wrjq 44pl345cq22uhhz 44pkd4cz8100e28
    44plm4bpnw8jgb8 44pl345cq22u3mh 44pkv4cz838j8fq 44plm4c4uk8j66q 3ydr44d9c38j8fq 3ydp444g318j66q
    1f97m4db1b2u76q 1f97v4dxjh2uik8 3tbgm45hsb27f1q 3ul314cz880y628 44pkv4d4af2ugxq 44pkv4cz865ozvh
    44pl44d0wt27gaq 45z5a4cz7i1wbvh`,
  compulsory: `
    49cnc4cynz7wri8 49ru44dygh8ia3x 49cnl4dxjh5ozzz 45z594dtlq0yjqz 1f9a34buq22uf6q 3ydrc4db1f2uhfq
    13v7v45nz82uik8 1f9a44bpnt2udxq`,
};

// A 9x5 position's cells (0-2) in base 36, five digits to every 15 points.
export function pack(cells) {
  const digits = cells.join("");
  return [0, 15, 30].map((i) => parseInt(digits.slice(i, i + 15), 3).toString(36).padStart(5, "0")).join("");
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const MATE = 900000;       // scores past this are forced wins
const EVEN = 70;           // the score of an even position (see above)
const AIM = { 3: -50, 4: 0, 5: 35 };   // the score to offer, by depth; EVEN when deeper
const CLOSE = 15;          // offers this near the best are as good
const MIN_DEPTH = 3;       // shallower values are too far off to compare
const KEEP = 5;            // offers to look at harder

// How far a search may go: an amount of time or of nodes.
const share = (budget, k) => ({ timeMs: budget.timeMs / k, nodes: budget.nodes / k });

// Score `s` for the player to move, and the best move: { value, move, depth,
// nodes }. Swaps are left out: `game` is the game without them.
export function valueOf(game, s, budget, rng = Math.random) {
  const mover = s.turn;
  // Forced plies first: the search returns those without a score.
  let at = s, forced = null;
  for (let i = 0; i < 20 && !game.outcome(at); i++) {
    const moves = game.legalMoves(at);
    if (moves.length > 1) break;
    if (at === s) forced = moves[0];
    const next = game.clone(at);
    game.applyMove(next, moves[0]);
    at = next;
  }
  const sign = at.turn === mover ? 1 : -1;
  const over = game.outcome(at);
  if (over) return { value: over.winner ? (over.winner === mover ? MATE : -MATE) : 0, move: forced, depth: 0, nodes: 0 };
  const deadline = now() + budget.timeMs;
  let nodes = 0, last = null, value = 0, move = null, depth = 0;
  while (depth < 40) {
    const stats = {};
    const started = now();
    const best = alphaBeta(game, at, { maxDepth: depth + 1, maxNodes: Infinity, timeMs: Infinity, rng, stats });
    depth++;
    move = best;
    value = last === null || Math.abs(stats.score) > MATE ? stats.score : (last + stats.score) / 2;
    last = stats.score;
    nodes += stats.nodes;
    if (Math.abs(last) > MATE) break;
    // Another depth takes about four times as long.
    if (depth >= MIN_DEPTH && (nodes + stats.nodes * 4 > budget.nodes || now() + 4 * (now() - started) > deadline)) break;
  }
  return { value: sign * value, move: forced ?? move, depth, nodes };
}

// Every position the first player can still offer, with the plies that may
// be played now to reach it.
export function offers(game, s) {
  const found = new Map(), seen = new Set();
  const visit = (at, first) => {
    if (game.outcome(at)) return;
    const key = `${at.turns}${game.alphaBeta.key(at)}`;
    if (at.turns === 3) {
      if (!found.has(key)) found.set(key, { state: at, firsts: [], value: 0 });
      const { firsts } = found.get(key);
      if (!firsts.includes(first)) firsts.push(first);
      return;
    }
    const visited = `${game.legalMoves(s).indexOf(first)}/${key}`;
    if (seen.has(visited)) return;
    seen.add(visited);
    for (const move of game.legalMoves(at)) {
      const next = game.clone(at);
      game.applyMove(next, move);
      visit(next, first ?? move);
    }
  };
  visit(s, null);
  return [...found.values()];
}

// How far an offer's value is from the one to aim for.
const miss = ({ value, depth }) => Math.abs(value - (AIM[depth] ?? EVEN));

// The evenest offers found, best first.
export function evenest(game, s, budget, rng) {
  const half = share(budget, 2), deadline = now() + half.timeMs;
  const list = [];
  let nodes = 0;
  for (const offer of shuffle(offers(game, s), rng)) {
    if (list.length >= KEEP && (now() > deadline || nodes > half.nodes)) break;
    const found = valueOf(game, offer.state, { timeMs: 0, nodes: 0 }, rng);
    nodes += found.nodes;
    list.push({ ...offer, value: found.value, off: miss(found) });
  }
  const nearest = (a, b) => a.off - b.off;
  const best = list.sort(nearest).slice(0, KEEP);
  for (const offer of best) {
    const found = valueOf(game, offer.state, share(half, best.length), rng);
    offer.value = found.value;
    offer.off = miss(found);
  }
  return best.sort(nearest);
}

// The AI's ply while the offer is being made or answered.
export function openingMove(game, s, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  const budget = { timeMs, nodes: iterations * 100 };
  if (s.turns < 3) {
    const moves = game.legalMoves(s);
    if (moves.length === 1) return moves[0];
    const listed = s.board.cols === 9 ? OFFERS[s.compulsory ? "compulsory" : "optional"] : "";
    let good = offers(game, s).filter((o) => listed.includes(pack(o.state.cells)));
    if (!good.length) {
      const list = evenest(game, s, budget, rng);
      good = list.filter((o) => o.off <= list[0].off + CLOSE);
    }
    const { firsts } = good[Math.floor(rng() * good.length)];
    return firsts[Math.floor(rng() * firsts.length)];
  }
  const { value, move } = valueOf(game, s, budget, rng);
  return value < EVEN ? "swap" : move;
}
