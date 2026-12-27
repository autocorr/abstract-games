// Causeway's AI: a Monte Carlo tree search that plays no games out. Every
// position in the tree is judged by the evaluation (evaluate.js), and a move
// starts from its own judgment, counted as a few visits, so the search goes
// straight to the promising ones. Endings it has seen to the end are proven:
// a win or loss is then exact, and passed up the tree. Pure: no DOM.
//
// Nodes live in typed arrays, about 21 bytes each, and hold no positions: each
// iteration replays the path's moves from the root.

import { now } from "../../common/ai/mcts.js";
import { blackChance } from "./evaluate.js";

const EXPLORATION = 0.12;
const PRIOR_VISITS = 4;       // how many visits a move's own judgment counts for
const VARIETY = 0.01;         // at the root, a random nudge to the judgments, so games differ
const MAX_NODES = 1_000_000;
const PASS = 255, STAY = 254; // `from` for the moves "pass" and "stay"

class Tree {
  constructor() {
    this.size = 0;
    this.alloc(1 << 15);
  }

  alloc(capacity) {
    const grow = (Type, old) => { const a = new Type(capacity); if (old) a.set(old); return a; };
    this.capacity = capacity;
    this.first = grow(Int32Array, this.first);     // the first child, or 0 if there are none yet
    this.count = grow(Uint16Array, this.count);    // how many, side by side
    this.visits = grow(Int32Array, this.visits);
    this.wins = grow(Float32Array, this.wins);     // for the player who made the move
    this.prior = grow(Float32Array, this.prior);   // that player's chance by the evaluation alone
    this.from = grow(Uint8Array, this.from);
    this.to = grow(Uint8Array, this.to);
    this.mover = grow(Uint8Array, this.mover);
    this.winner = grow(Uint8Array, this.winner);   // once proven, else 0
  }

  add(move, mover, prior) {
    if (this.size === this.capacity) this.alloc(Math.min(2 * this.capacity, MAX_NODES + 4096));
    const n = this.size++;
    this.from[n] = move === "pass" ? PASS : move === "stay" ? STAY : move[0];
    this.to[n] = Array.isArray(move) ? move[1] : 0;
    this.mover[n] = mover;
    this.prior[n] = prior;
  }

  move(n) {
    const from = this.from[n];
    return from === PASS ? "pass" : from === STAY ? "stay" : [from, this.to[n]];
  }
}

// The mover's chance once it has made `move`, as if its turn ended there. A
// capture that breaks every chain is judged with one mended.
function judge(rules, s, move) {
  const { board, cells, turn, reach } = s;
  let p;
  if (!Array.isArray(move)) p = blackChance(board, cells, turn, reach);
  else {
    const [from, to] = move, taken = cells[to];
    cells[to] = turn;
    cells[from] = 0;
    p = blackChance(board, cells, turn, reach);
    if (p === null) {
      const [a, b] = rules.mendingSteps({ ...s, chain: null }, true)[0];
      cells[b] = turn;
      cells[a] = 0;
      p = blackChance(board, cells, turn, reach);
      cells[a] = turn;
      cells[b] = 0;
    }
    cells[from] = turn;
    cells[to] = taken;
  }
  return turn === 1 ? p : 1 - p;
}

function expand(rules, tree, n, s) {
  const first = tree.size, moves = rules.legalMoves(s);
  for (const move of moves) tree.add(move, s.turn, judge(rules, s, move));
  tree.first[n] = first;
  tree.count[n] = moves.length;
}

// The child to visit next, leaving out moves proven to lose.
function select(tree, n) {
  const { visits, wins, prior, winner, mover } = tree;
  const spread = EXPLORATION * Math.sqrt(Math.log(visits[n] + 2));
  const first = tree.first[n], end = first + tree.count[n];
  let best = first, bestValue = -Infinity;
  for (let c = first; c < end; c++) {
    if (winner[c] && winner[c] !== mover[c]) continue;
    const m = visits[c] + PRIOR_VISITS;
    const value = (wins[c] + PRIOR_VISITS * prior[c]) / m + spread / Math.sqrt(m);
    if (value > bestValue) { bestValue = value; best = c; }
  }
  return best;
}

// `child` is proven: its parent is too, if the mover wins there or loses everywhere.
function prove(tree, parent, child) {
  const { winner, mover } = tree;
  if (winner[child] !== mover[child]) {
    const first = tree.first[parent], end = first + tree.count[parent];
    for (let c = first; c < end; c++) if (winner[c] !== winner[child]) return;
  }
  winner[parent] = winner[child];
}

// The AI's move at `state` (not mutated). rules: the game's clone, play,
// legalMoves and mendingSteps.
export function search(rules, state, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  const legal = rules.legalMoves(state);
  if (legal.length === 1) return legal[0];
  const tree = new Tree(), path = [], deadline = now() + timeMs;
  tree.add("pass", 0, 0);
  expand(rules, tree, 0, rules.clone(state));
  for (let c = 1; c < tree.size; c++) tree.prior[c] += VARIETY * (rng() - 0.5);

  let i = 0;
  do {
    const s = rules.clone(state);
    let n = 0;
    path.length = 0;
    for (;;) {
      path.push(n);
      if (s.winner !== null) tree.winner[n] = s.winner;
      if (tree.winner[n]) break;
      if (!tree.first[n]) {
        if (!tree.visits[n] || tree.size >= MAX_NODES) break;
        expand(rules, tree, n, s);
      }
      n = select(tree, n);
      rules.play(s, tree.move(n));
    }
    for (let d = path.length - 1; d > 0 && tree.winner[path[d]]; d--) prove(tree, path[d - 1], path[d]);
    const { winner, mover, prior } = tree;
    const black = winner[n] ? (winner[n] === 1 ? 1 : 0) : mover[n] === 1 ? prior[n] : 1 - prior[n];
    for (const at of path) {
      tree.visits[at]++;
      tree.wins[at] += mover[at] === 1 ? black : 1 - black;
    }
  } while (!tree.winner[0] && ++i < iterations && now() < deadline);

  // A proven win, else the move most visited, a proven loss only if all are.
  let best = 0, bestScore = -Infinity;
  for (let c = 1; c <= tree.count[0]; c++) {
    const proven = !tree.winner[c] ? 0 : tree.winner[c] === state.turn ? 1e9 : -1e9;
    const score = proven + tree.visits[c] + tree.prior[c];
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return tree.move(best);
}
