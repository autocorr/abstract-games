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
//
// Win chances: a game with a good evaluation may give `winChance(state, rng)`
// instead of a playout: the chance, from 0 to 1, that player 1 (of players 1
// and 2) wins, perhaps after a few moves of its own on `state`. It is averaged
// as it is, which tells far more per visit than a win or a loss. As it is also
// much less noisy, such a game may lower `exploration`, the UCT constant.
//
// Nodes don't keep positions: each iteration clones the root's and plays
// the path's moves on it on the way down, so a node costs a few dozen bytes
// and the tree can grow large within a phone's memory.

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
// Past this many bytes (as estimated by the *_BYTES below) the tree stops
// growing: selection goes on among the nodes there are, and playouts from
// its leaves, so a long search stays within a phone's memory. A node's size
// varies with the game (its untried moves, RAVE's tables), so the budget is
// in bytes, not nodes.
const MAX_BYTES = 24 * 1024 * 1024;
const NODE_BYTES = 160;   // a node and its children array
const MOVE_BYTES = 56;    // an untried move or chance outcome
const SLOT_BYTES = 8;     // RAVE: per slot, AMAF counts and wins
const OUTCOMES_BYTES = 400;   // a chance node's outcomes and their map
const full = (tree) => tree.bytes >= MAX_BYTES;

// Milliseconds, for time budgets.
export const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function makeNode(game, state, parent, move, mover) {
  const over = game.outcome(state);
  return {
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

// The node's untried moves; `state` is its position.
function untriedMoves(game, node, state, rng, tree) {
  if (!node.untried) {
    node.untried = node.terminal === null ? shuffle(game.legalMoves(state).slice(), rng) : [];
    tree.bytes += MOVE_BYTES * node.untried.length;
  }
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

// Chance node: sample an outcome and play it on `state` (the node's
// position); returns [child, isNew], with child null for an outcome not
// yet in a tree at its size limit.
function sampleOutcome(game, node, state, rng, tree) {
  if (!node.outcomes) {
    node.outcomes = { list: game.chances(state), byKey: new Map() };
    tree.bytes += OUTCOMES_BYTES + MOVE_BYTES * node.outcomes.list.length;
  }
  const move = pickWeighted(node.outcomes.list, rng);
  const key = moveKey(move);
  game.applyMove(state, move);
  let child = node.outcomes.byKey.get(key);
  if (child) return [child, false];
  if (full(tree)) return [null, false];
  tree.bytes += NODE_BYTES;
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
// untried move. The move chosen is played on `state` (the node's position).
function raveStep(game, node, state, c, rng, rave, tree) {
  const { slots } = rave;
  const untried = untriedMoves(game, node, state, rng, tree);
  if (!node.untriedSlots) node.untriedSlots = untried.map((m) => game.amaf.index(m));
  if (!node.amafN) {
    tree.bytes += SLOT_BYTES * slots;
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
  if (bestUntried < 0 || full(tree)) {   // null: a leaf
    if (bestChild) game.applyMove(state, bestChild.move);
    return [bestChild, false];
  }
  tree.bytes += NODE_BYTES;
  const move = untried[bestUntried], slot = untriedSlots[bestUntried];
  untried[bestUntried] = untried[untried.length - 1];
  untriedSlots[bestUntried] = untriedSlots[untried.length - 1];
  untried.pop();
  untriedSlots.pop();
  game.applyMove(state, move);
  const child = makeNode(game, state, node, move, node.toMove);
  child.slot = slot;
  node.children.push(child);
  return [child, true];
}

// Walk down from the root to a leaf, expanding one node, and return
// [leaf, its position]: a clone of rootState with the path's moves played.
// rave (RAVE only): { slots }, the game's AMAF slots; tree: { bytes }, the
// tree's estimated size.
function selectAndExpand(game, root, rootState, c, rng, rave, tree) {
  const state = game.clone(rootState);
  let node = root;
  for (;;) {
    if (node.terminal !== null) return [node, state];
    // A full tree gives no node new move lists: one without is a leaf.
    if (full(tree) && !(node.toMove === CHANCE ? node.outcomes : node.untried)) return [node, state];
    if (node.toMove === CHANCE) {
      const [child, isNew] = sampleOutcome(game, node, state, rng, tree);
      if (!child) return [node, state];   // play out from past the outcome
      if (isNew) return [child, state];
      node = child;
      continue;
    }
    if (rave) {
      if (node !== root && node.visits < RAVE_EXPAND) return [node, state];
      const [child, isNew] = raveStep(game, node, state, c, rng, rave, tree);
      if (!child) return [node, state];
      if (isNew) return [child, state];
      node = child;
      continue;
    }
    const untried = untriedMoves(game, node, state, rng, tree);
    if (untried.length && !full(tree)) {
      tree.bytes += NODE_BYTES;
      const move = untried.pop();
      game.applyMove(state, move);
      const child = makeNode(game, state, node, move, node.toMove);
      node.children.push(child);
      return [child, state];
    }
    if (!node.children.length) return [node, state];   // terminal
    node = bestUCT(node, c);
    game.applyMove(state, node.move);
  }
}

// Play out from `state`, the leaf's position (an iteration's own clone).
// Returns [winner, final state].
function rollout(game, node, state, rng) {
  if (node.terminal !== null) return [node.terminal, state];
  return [game.playout ? game.playout(state, rng) : randomPlayout(game, state, rng), state];
}

// owners (RAVE): game.amaf.owners of the playout's final state.
// chance: player 1's chance of winning, from game.winChance (else null).
function backpropagate(node, winner, owners, chance = null) {
  for (; node; node = node.parent) {
    node.visits++;
    if (chance !== null) node.wins += node.mover === 1 ? chance : 1 - chance;
    else if (winner === 0) node.wins += 0.5;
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
// game.amaf the search uses RAVE (see the top of this file). c defaults to
// game.exploration, or else to RAVE_C with RAVE and to sqrt 2 without. A game
// with `alphaBeta` hooks is searched by alpha-beta instead (alphabeta.js)
// where they are enabled, within the same time; an iteration budget is then
// 100 nodes an iteration.
export function mcts(game, state, { timeMs = 1000, iterations = Infinity, c, rng = Math.random } = {}) {
  const rootState = game.clone(state);
  const root = makeNode(game, rootState, null, null, 0);
  if (root.terminal !== null || root.toMove === CHANCE) return null;
  if (game.aiMove) {
    const move = game.aiMove(state, { timeMs, iterations, rng });
    if (move != null) return move;
  }
  const ab = game.alphaBeta;
  if (ab && (!ab.enabled || ab.enabled(state))) return alphaBeta(game, state, { timeMs, maxNodes: iterations * 100, rng });
  const slots = game.amaf ? game.amaf.owners(rootState).length : 0;
  if (c === undefined) c = game.exploration ?? (slots ? RAVE_C : Math.SQRT2);
  const rave = slots ? { slots } : null;
  const tree = { bytes: NODE_BYTES };
  const deadline = now() + Math.max(0, timeMs);
  let n = 0;
  do {
    const [leaf, leafState] = selectAndExpand(game, root, rootState, c, rng, rave, tree);
    if (game.winChance && leaf.terminal === null) {
      backpropagate(leaf, 0, null, game.winChance(leafState, rng));
      n++;
      continue;
    }
    const [winner, final] = rollout(game, leaf, leafState, rng);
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
