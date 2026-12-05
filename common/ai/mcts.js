// Generic UCT Monte Carlo tree search over the Game contract. Pure: no DOM.
//
// Chance plies (toMove === CHANCE) become chance nodes: selection samples an
// outcome by its probability instead of applying UCT, and each outcome seen
// gets its own child. Averaging over sampled outcomes makes each decision
// node's value an expectation over the randomness ("expectimax" MCTS). The
// search never peeks at a real future draw: the shell samples those only once
// they are reached.
//
// RAVE (rapid action value estimation): a game whose moves can be read off
// the final position of a playout may give `amaf: { index(move), owners(state)
// }`. index maps a move to a slot (or -1 for moves without one, such as a
// swap), and owners(state) lists, per slot, the player who ended up making
// that move (for a placement game, the cells: the owner of each cell). Every
// node a playout passed through then also learns "all moves as first": a
// slot its player owned at the end counts as tried, won or lost with that
// playout. Selection blends a move's own win rate with this estimate, which
// is good from the first visits, and trusts its own more as visits grow; an
// unexpanded move is judged by the estimate alone. In games such as Hex,
// where a stone is worth much the same whenever it was played, this finds
// good moves far sooner than plain UCT. The RAVE weighting, its constants,
// the prior for unvisited moves and the expand threshold follow MoHex, the
// Hex engine of the Benzene project (LGPL-3.0); they are reimplemented here,
// not copied from its code.

import { randomPlayout, pickWeighted, moveKey, parseMoveKey, replay, CHANCE } from "../engine.js";
import { shuffle } from "../rng.js";
import { alphaBeta } from "./alphabeta.js";

// RAVE weights and constants from MoHex (Benzene's Hex engine): a move's
// AMAF estimate counts for weight = an / (n (1 / RAVE_INITIAL + an /
// RAVE_FINAL) + an) of its value, where n is its own visits and an its AMAF
// count; every unvisited move starts with RAVE_PRIOR_N AMAF playouts at half
// a win; and exploration (RAVE_C) applies only to the move's own win rate.
const RAVE_INITIAL = 2.12;
const RAVE_FINAL = 830;
const RAVE_PRIOR_N = 8;
const RAVE_C = 0.22;
// RAVE: a node gets children only once it has had this many playouts (as in
// MoHex), which keeps the tree, and its AMAF tables, about that much smaller.
const RAVE_EXPAND = 10;
// RAVE: past this many nodes the tree stops growing, and playouts go on from
// its leaves, so a long search stays within a phone's memory.
const RAVE_MAX_NODES = 250000;

// Milliseconds, for time budgets.
export const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function makeNode(game, state, parent, move, mover) {
  const over = game.outcome(state);
  return {
    state,
    parent,
    move,
    mover,              // player that made `move` (credited with wins here)
    toMove: over ? 0 : game.toMove(state),
    terminal: over ? over.winner : null,
    visits: 0,
    wins: 0,
    children: [],
    untried: null,      // legal moves not yet expanded; filled lazily
    outcomes: null,     // chance nodes: [{ move, p }] and children by move key
    slot: -1,           // RAVE: the AMAF slot of `move`
    untriedSlots: null, // RAVE: the slots of `untried`
    amafN: null,        // RAVE: per slot, playouts through here in which the
    amafW: null,        //   player to move made that move, and those they won
  };
}

function untriedMoves(game, node, rng) {
  if (!node.untried) node.untried = node.terminal === null ? shuffle(game.legalMoves(node.state).slice(), rng) : [];
  return node.untried;
}

function bestUCT(node, c) {
  const logN = Math.log(node.visits);
  let best = null, bestValue = -Infinity;
  for (const child of node.children) {
    const value = child.wins / child.visits + c * Math.sqrt(logN / child.visits);
    if (value > bestValue) { bestValue = value; best = child; }
  }
  return best;
}

// Chance node: sample an outcome; returns [child, isNew].
function sampleOutcome(game, node, rng) {
  if (!node.outcomes) node.outcomes = { list: game.chances(node.state), byKey: new Map() };
  const move = pickWeighted(node.outcomes.list, rng);
  const key = moveKey(move);
  let child = node.outcomes.byKey.get(key);
  if (child) return [child, false];
  const state = game.clone(node.state);
  game.applyMove(state, move);
  child = makeNode(game, state, node, move, CHANCE);
  node.outcomes.byKey.set(key, child);
  node.children.push(child);
  return [child, true];
}

// A move's RAVE score: its win rate plus exploration, blended with its AMAF
// estimate (see RAVE_INITIAL).
function raveScore(n, w, an, aw, logN, c) {
  an += RAVE_PRIOR_N;
  const amaf = (aw + RAVE_PRIOR_N / 2) / an;
  if (!n) return amaf;
  const weight = an / (n * (1 / RAVE_INITIAL + an / RAVE_FINAL) + an);
  return weight * amaf + (1 - weight) * (w / n + c * Math.sqrt(logN / n));
}

// RAVE selection at a decision node: the best child, or expand the best
// untried move.
function raveStep(game, node, c, rng, rave) {
  const { slots } = rave;
  const untried = untriedMoves(game, node, rng);
  if (!node.untriedSlots) node.untriedSlots = untried.map((m) => game.amaf.index(m));
  if (!node.amafN) {
    node.amafN = new Float32Array(slots);
    node.amafW = new Float32Array(slots);
  }
  const { amafN, amafW, untriedSlots } = node;
  const logN = Math.log(node.visits);
  let best = -Infinity, bestChild = null, bestUntried = -1;
  for (const child of node.children) {
    const k = child.slot;
    const v = raveScore(child.visits, child.wins, k >= 0 ? amafN[k] : 0, k >= 0 ? amafW[k] : 0, logN, c);
    if (v > best) { best = v; bestChild = child; }
  }
  for (let i = 0; i < untried.length; i++) {
    const k = untriedSlots[i];
    const v = raveScore(0, 0, k >= 0 ? amafN[k] : 0, k >= 0 ? amafW[k] : 0, logN, c);
    if (v > best) { best = v; bestUntried = i; }
  }
  if (bestUntried < 0) return [bestChild, false];
  if (rave.nodes >= RAVE_MAX_NODES) return [bestChild, false];   // null: a leaf
  rave.nodes++;
  const move = untried[bestUntried], slot = untriedSlots[bestUntried];
  untried[bestUntried] = untried[untried.length - 1];
  untriedSlots[bestUntried] = untriedSlots[untried.length - 1];
  untried.pop();
  untriedSlots.pop();
  const state = game.clone(node.state);
  game.applyMove(state, move);
  const child = makeNode(game, state, node, move, node.toMove);
  child.slot = slot;
  node.children.push(child);
  return [child, true];
}

// rave (RAVE only): { slots, nodes }, the game's AMAF slots and the tree's size.
function selectAndExpand(game, root, c, rng, rave) {
  let node = root;
  for (;;) {
    if (node.terminal !== null) return node;
    if (node.toMove === CHANCE) {
      const [child, isNew] = sampleOutcome(game, node, rng);
      if (isNew) return child;
      node = child;
      continue;
    }
    if (rave) {
      if (node !== root && node.visits < RAVE_EXPAND) return node;
      const [child, isNew] = raveStep(game, node, c, rng, rave);
      if (!child) return node;
      if (isNew) return child;
      node = child;
      continue;
    }
    const untried = untriedMoves(game, node, rng);
    if (untried.length) {
      const move = untried.pop();
      const state = game.clone(node.state);
      game.applyMove(state, move);
      const child = makeNode(game, state, node, move, node.toMove);
      node.children.push(child);
      return child;
    }
    if (!node.children.length) return node;   // terminal
    node = bestUCT(node, c);
  }
}

// Returns [winner, final state] (the final state is the node's own at a
// terminal node).
function rollout(game, node, rng) {
  if (node.terminal !== null) return [node.terminal, node.state];
  const state = game.clone(node.state);
  return [game.playout ? game.playout(state, rng) : randomPlayout(game, state, rng), state];
}

// owners (RAVE): game.amaf.owners of the playout's final state.
function backpropagate(node, winner, owners) {
  for (; node; node = node.parent) {
    node.visits++;
    if (winner === 0) node.wins += 0.5;
    else if (node.mover === winner) node.wins += 1;
    if (node.amafN && owners) {
      const p = node.toMove, { amafN, amafW } = node;
      const credit = winner === p ? 1 : winner === 0 ? 0.5 : 0;
      for (let k = 0; k < amafN.length; k++) {
        if (owners[k] === p) {
          amafN[k]++;
          amafW[k] += credit;
        }
      }
    }
  }
}

// Search from `state` (not mutated) and return the most-visited root move,
// or null if the game is already over or `state` is a chance ply. Stops after `timeMs` milliseconds or
// `iterations` iterations, whichever comes first; always runs at least one
// iteration so a legal move is returned even with zero time.
//
// A game may decide some positions itself: game.aiMove(state, { timeMs,
// iterations, rng }) returns a move, or null to search as usual. With
// game.amaf the search uses RAVE (see the top of this file), and c defaults
// to RAVE_C. A game with `alphaBeta` hooks is searched by alpha-beta
// instead (alphabeta.js) where they are enabled, within the same time; an
// iteration budget is then 100 nodes an iteration.
export function mcts(game, state, { timeMs = 1000, iterations = Infinity, c, rng = Math.random } = {}) {
  const root = makeNode(game, game.clone(state), null, null, 0);
  if (root.terminal !== null || root.toMove === CHANCE) return null;
  if (game.aiMove) {
    const move = game.aiMove(state, { timeMs, iterations, rng });
    if (move != null) return move;
  }
  const ab = game.alphaBeta;
  if (ab && (!ab.enabled || ab.enabled(state))) return alphaBeta(game, state, { timeMs, maxNodes: iterations * 100, rng });
  const slots = game.amaf ? game.amaf.owners(root.state).length : 0;
  if (c === undefined) c = slots ? RAVE_C : Math.SQRT2;
  const rave = slots ? { slots, nodes: 1 } : null;
  const deadline = now() + Math.max(0, timeMs);
  let n = 0;
  do {
    const leaf = selectAndExpand(game, root, c, rng, rave);
    const [winner, final] = rollout(game, leaf, rng);
    backpropagate(leaf, winner, slots ? game.amaf.owners(final) : null);
    n++;
  } while (n < iterations && now() < deadline);

  let best = null;
  for (const child of root.children) if (!best || child.visits > best.visits) best = child;
  return best ? best.move : null;
}

// A search request as the AI player sends it: the position is rebuilt by
// replaying `moves` (move keys) under `options`, so no game state has to
// cross the worker boundary. Returns the chosen move's key, or null.
export function searchMove(game, { options, moves, timeMs }) {
  const { state } = replay(game, options, moves.map(parseMoveKey));
  const move = mcts(game, state, { timeMs });
  return move === null ? null : moveKey(move);
}
