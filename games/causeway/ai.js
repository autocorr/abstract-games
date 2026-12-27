// Causeway's AI: a Monte Carlo tree search that plays no games out. Every
// position in the tree is judged by the evaluation (evaluate.js), and a move
// starts from its own judgment, counted as a few visits, so the search goes
// straight to the promising ones. Endings it has seen to the end are proven:
// a win or loss is then exact, and passed up the tree. Pure: no DOM.
//
// The tree lives in typed arrays and holds no positions: each iteration
// replays the path's moves from the root. Most moves are judged but never
// visited, so a move takes 10 bytes, and only a visited one a node of 16 more.

import { now } from "../../common/ai/mcts.js";
import { blackChance } from "./evaluate.js";

const EXPLORATION = 0.12;
const PRIOR_VISITS = 4;       // how many visits a move's own judgment counts for
const VARIETY = 0.01;         // at the root, a random nudge to the judgments, so games differ
const PASS = 255, STAY = 254; // `from` for the moves "pass" and "stay"

// Past MAX_MOVES the tree gets no new moves, but its leaves go on being
// visited; at MAX_NODES, half a minute away at the least, it ends. Together they
// take 31 MB at most.
const MAX_MOVES = 1_800_000;
const MAX_NODES = 800_000;

// Arrays side by side that grow together. `types` maps a name to an array type.
class Columns {
  constructor(types, capacity, max) {
    this.types = types;
    this.size = 0;
    this.max = max;
    this.alloc(capacity);
  }

  alloc(capacity) {
    this.capacity = capacity;
    for (const [name, Type] of Object.entries(this.types)) {
      const old = this[name];
      this[name] = new Type(capacity);
      if (old) this[name].set(old);
    }
  }

  // The index of a new entry.
  add() {
    if (this.size === this.capacity) this.alloc(Math.min(2 * this.capacity, this.max));
    return this.size++;
  }
}

class Tree {
  constructor() {
    this.moves = new Columns({
      from: Uint8Array, to: Uint8Array,
      prior: Float32Array,   // the mover's chance by the evaluation alone
      node: Int32Array,      // where the move leads, once visited, else 0
    }, 1 << 15, MAX_MOVES);
    this.nodes = new Columns({
      first: Int32Array, count: Uint16Array,   // the moves from here, side by side; none until expanded
      visits: Int32Array,
      wins: Float32Array,                      // for the player who moved here
      mover: Uint8Array,                       // that player
      winner: Uint8Array,                      // once proven, else 0
    }, 1 << 12, MAX_NODES);
    this.nodes.add();   // the root, node 0
  }

  addMove(move, prior) {
    const { moves } = this, m = moves.add();
    moves.from[m] = move === "pass" ? PASS : move === "stay" ? STAY : move[0];
    moves.to[m] = Array.isArray(move) ? move[1] : 0;
    moves.prior[m] = prior;
  }

  move(m) {
    const from = this.moves.from[m];
    return from === PASS ? "pass" : from === STAY ? "stay" : [from, this.moves.to[m]];
  }

  // The node that move m leads to, made on the first visit.
  visit(m, mover) {
    const { moves, nodes } = this;
    if (!moves.node[m]) {
      const n = nodes.add();
      nodes.mover[n] = mover;
      moves.node[m] = n;
    }
    return moves.node[m];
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

// Give node n its moves, from its position s.
function expand(rules, tree, n, s) {
  const legal = rules.legalMoves(s);
  tree.nodes.first[n] = tree.moves.size;
  tree.nodes.count[n] = legal.length;
  for (const move of legal) tree.addMove(move, judge(rules, s, move));
}

// The move to try next from node n, whose player to move is `turn`, leaving
// out moves proven to lose.
function select(tree, n, turn) {
  const { prior, node } = tree.moves, { first, count, visits, wins, winner } = tree.nodes;
  const spread = EXPLORATION * Math.sqrt(Math.log(visits[n] + 2));
  const start = first[n], end = start + count[n], unvisited = spread / Math.sqrt(PRIOR_VISITS);
  let best = start, bestValue = -Infinity;
  for (let m = start; m < end; m++) {
    const c = node[m];
    let value;
    if (!c) value = prior[m] + unvisited;
    else {
      if (winner[c] && winner[c] !== turn) continue;
      const v = visits[c] + PRIOR_VISITS;
      value = (wins[c] + PRIOR_VISITS * prior[m]) / v + spread / Math.sqrt(v);
    }
    if (value > bestValue) { bestValue = value; best = m; }
  }
  return best;
}

// `child` is proven: its parent is too, if the mover wins there or loses everywhere.
function prove(tree, parent, child) {
  const { first, count, winner, mover } = tree.nodes, { node } = tree.moves;
  if (winner[child] !== mover[child]) {
    const start = first[parent], end = start + count[parent];
    for (let m = start; m < end; m++) if (!node[m] || winner[node[m]] !== winner[child]) return;
  }
  winner[parent] = winner[child];
}

// Search from `state` (not mutated). Returns { move, winner, iterations }: the
// AI's move, the player proven to win (0 if neither is), and the work done.
// rules: the game's clone, play, legalMoves and mendingSteps.
export function search(rules, state, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  const legal = rules.legalMoves(state);
  if (legal.length === 1) return { move: legal[0], winner: 0, iterations: 0 };
  const tree = new Tree(), { moves, nodes } = tree, path = [], deadline = now() + timeMs;
  expand(rules, tree, 0, rules.clone(state));
  for (let m = 0; m < moves.size; m++) moves.prior[m] = Math.min(1, Math.max(0, moves.prior[m] + VARIETY * (rng() - 0.5)));

  let i = 0;
  do {
    const s = rules.clone(state);
    let n = 0, prior = 0;
    path.length = 0;
    for (;;) {
      path.push(n);
      if (s.winner !== null) nodes.winner[n] = s.winner;
      if (nodes.winner[n]) break;
      if (!nodes.count[n]) {
        // 256: more than any position's moves.
        if (!nodes.visits[n] || moves.size + 256 > MAX_MOVES) break;
        expand(rules, tree, n, s);
      }
      const m = select(tree, n, s.turn);
      prior = moves.prior[m];
      n = tree.visit(m, s.turn);
      rules.play(s, tree.move(m));
    }
    const { visits, wins, mover, winner } = nodes;
    for (let d = path.length - 1; d > 0 && winner[path[d]]; d--) prove(tree, path[d - 1], path[d]);
    const black = winner[n] ? (winner[n] === 1 ? 1 : 0) : mover[n] === 1 ? prior : 1 - prior;
    for (const at of path) {
      visits[at]++;
      wins[at] += mover[at] === 1 ? black : 1 - black;
    }
  } while (++i < iterations && !nodes.winner[0] && nodes.size < MAX_NODES && now() < deadline);

  // A proven win, else the move most visited, a proven loss only if all are.
  let best = 0, bestScore = -Infinity;
  for (let m = 0; m < nodes.count[0]; m++) {
    const c = moves.node[m], winner = c && nodes.winner[c];
    const score = (!winner ? 0 : winner === state.turn ? 1e9 : -1e9) + (c && nodes.visits[c]) + moves.prior[m];
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return { move: tree.move(best), winner: nodes.winner[0], iterations: i };
}
