// The AI for Paco Ŝako: alpha-beta over whole turns. Pure: no DOM.
//
// The shared searches (common/ai) work ply by ply, but a chain is many plies,
// most of its links make sense only for where the chain ends, and many chains
// end alike. So a node here lists the distinct positions a turn can end in,
// with the plies that lead there, and plays between those. A side that can
// unite with the King wins at once, which is tested exactly. Other positions
// are judged by the evaluation (evaluate.js), whose network also gives the
// order in which to try the turns.
//
// A turn's plies are asked for one at a time: the rest of the turn chosen is
// kept, and played if the position is the one it was meant for.

import { now } from "../../common/ai/mcts.js";
import { MATED, LIMIT, won, lost, randomKeys } from "../../common/ai/board-search.js";
import { seededRng, shuffle } from "../../common/rng.js";
import {
  K, PROMOTE, other, pieceOf, clonePosition, kingSquare, plyKey, plyHash, CELL_KEYS, plies, playPly, threatens,
} from "./rules.js";
import { newSums, setSums, updateSums, networkScore, evaluate } from "./evaluate.js";

const MAX_DEPTH = 40;
// Positions within a chain that a node follows, at the root and below it.
const ROOT_CHAINS = 6000, CHAINS = 400;
const DRAW_TURNS = 100;
// Where 1 or 2 more turns are to be searched, and only whether the position
// beats another is asked, no more than this many turns times that are tried.
const LATE_TURNS = 12;
const LUCK = 30;   // of chance in the choice between turns about as good

class Timeout extends Error {}

// ---- turns -------------------------------------------------------------------

// The ends of the turn from `s`: [{ s, plies }], one for each distinct
// position, the shortest way there. `seen` holds chain positions not to
// return to.
export function turnsFrom(s, limit, seen = []) {
  const player = s.turn, out = [], queue = [{ s, plies: [] }];
  // Two turns can only end alike if one is a chain.
  const visited = new Set([plyHash(s)]), been = new Set(seen);
  let ends = null;
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    if (i === 1) ends = new Set(out.map((t) => plyHash(t.s)));
    for (const move of plies(at.s)) {
      // A Queen, or now and then a Knight: the rest are never better.
      if (typeof move === "string" && move !== PROMOTE + "Q" && move !== PROMOTE + "N") continue;
      const next = clonePosition(at.s);
      playPly(next, move);
      if (next.won || next.turn !== player) {
        if (ends) {
          const key = plyHash(next);
          if (ends.has(key)) continue;
          ends.add(key);
        }
        out.push({ s: next, plies: [...at.plies, move] });
      } else if (queue.length < limit) {
        const key = plyHash(next);
        if (visited.has(key) || been.size && been.has(plyKey(next))) continue;
        visited.add(key);
        queue.push({ s: next, plies: [...at.plies, move] });
      }
    }
  }
  return out;
}

// Can the side to move unite with the enemy King this turn?
function canWin(s, king) {
  if (s.phase !== "promote") return threatens(s.cells, s.turn, [king], s.ep);
  return ["Q", "N"].some((t) => {
    const next = clonePosition(s);
    playPly(next, PROMOTE + t);
    return threatens(next.cells, next.turn, [king], next.ep);
  });
}

// ---- nodes -------------------------------------------------------------------

// Two 32-bit keys for the mover, castling and en passant; see CELL_KEYS for the
// cells.
const rng0 = seededRng(2);
const REST_KEYS = [randomKeys(2 * 16 * 65, rng0), randomKeys(2 * 16 * 65, rng0)];

const keyOf = (node, k) => node.cellKeys[k] ^ REST_KEYS[k][((node.s.turn - 1) * 16 + node.s.castling) * 65 + node.s.ep + 1];

// A position with what the search knows of it: its Kings' squares, the
// network's sums and score, and its keys (k1, k2). Nodes are used again.
const newNode = () => ({ s: null, plies: null, kings: [0, 0], sums: newSums(), network: 0, cellKeys: [0, 0], k1: 0, k2: 0 });

function finish(node) {
  node.network = Math.max(-LIMIT, Math.min(LIMIT, networkScore(node.s.turn, node.sums)));
  node.k1 = keyOf(node, 0);
  node.k2 = keyOf(node, 1);
}

function setNode(node, s) {
  node.s = s;
  node.kings = [kingSquare(s.cells, 1), kingSquare(s.cells, 2)];
  setSums(s, node.kings, node.sums);
  node.cellKeys = cellKeys(s.cells);
  finish(node);
}

const cellKeys = (cells) => CELL_KEYS.map((keys) => cells.reduce((k, x, sq) => k ^ keys[sq * 64 + x], 0));

// Set `node` to `turn`, a turn from `parent`.
const changed = new Uint8Array(64);
function follow(parent, turn, node) {
  const s = node.s = turn.s, old = parent.s.cells, cells = s.cells, kings = node.kings;
  node.plies = turn.plies;
  if (s.won) return;
  kings[0] = parent.kings[0]; kings[1] = parent.kings[1];
  let n = 0, k0 = parent.cellKeys[0], k1 = parent.cellKeys[1];
  for (let sq = 0; sq < 64; sq++) {
    const a = old[sq], b = cells[sq];
    if (a === b) continue;
    changed[n++] = sq;
    k0 ^= CELL_KEYS[0][sq * 64 + a] ^ CELL_KEYS[0][sq * 64 + b];
    k1 ^= CELL_KEYS[1][sq * 64 + a] ^ CELL_KEYS[1][sq * 64 + b];
    if (pieceOf(b, 1) === K) kings[0] = sq;
    if (pieceOf(b, 2) === K) kings[1] = sq;
  }
  node.cellKeys[0] = k0; node.cellKeys[1] = k1;
  updateSums(parent.s, parent.kings, parent.sums, s, kings, node.sums, changed, n);
  finish(node);
}

// ---- search ------------------------------------------------------------------

const EXACT = 1, LOWER = 2, UPPER = 3;
const TT_BITS = 16, TT_MASK = (1 << TT_BITS) - 1;   // 20 bytes an entry
const TT = { check: null, best1: null, best2: null, score: null, info: null };
function clearTable() {
  for (const k of Object.keys(TT)) TT[k] = TT[k] ? TT[k].fill(0) : new Int32Array(1 << TT_BITS);
}

// The plies of the best turn found from `s`, or null if there is none.
// `stats`, if given, gets the depth finished, the score and the nodes.
export function search(s, { timeMs = 1000, maxNodes = Infinity, maxDepth = MAX_DEPTH, luck = LUCK, lateTurns = LATE_TURNS, reduce = true, rng = Math.random, stats = {} } = {}) {
  const deadline = now() + Math.max(0, timeMs);
  let nodes = 0, limited = false;
  const levels = [];   // by ply, the nodes of the turns there, and their order
  // Keys of the positions on the way here, the game's since the last new union
  // and then the search's.
  let past = (s.phase === "move" ? s.history.slice(0, -1) : s.history).map(keysOfText);

  const quietScore = (node) => evaluate(node.s, node.kings, node.network);
  const fromTT = (v, ply) => (v > MATED ? v - ply : v < -MATED ? v + ply : v);
  const toTT = (v, ply) => (v > MATED ? v + ply : v < -MATED ? v - ply : v);

  // List the turns from `node` in the nodes of level `ply`: how many.
  function list(node, ply, chains, seen) {
    const level = levels[ply] ??= { nodes: [], rank: [] };
    const turns = turnsFrom(node.s, chains, seen);
    while (level.nodes.length < turns.length) level.nodes.push(newNode());
    for (let i = 0; i < turns.length; i++) {
      follow(node, turns[i], level.nodes[i]);
      level.rank[i] = turns[i].s.won ? Infinity : -level.nodes[i].network;
    }
    return turns.length;
  }

  function repeated(node) {
    for (let i = past.length - 2, back = node.s.clock - 2; i >= 0 && back >= 0; i -= 2, back -= 2) {
      if (past[i][0] === node.k1 && past[i][1] === node.k2) return true;
    }
    return false;
  }

  // The value of `node` for its mover, `ply` turns from the root.
  function value(node, depth, alpha, beta, ply, passed = false) {
    nodes++;
    if (limited && (nodes > maxNodes || ((nodes & 31) === 0 && now() > deadline))) throw new Timeout();
    const at = node.s, rival = node.kings[2 - at.turn];
    if (at.won) return lost(ply);
    if (at.clock >= DRAW_TURNS || repeated(node)) return 0;
    if (depth <= 0) {
      // Being able to win only makes it better.
      const v = quietScore(node);
      return v < beta && canWin(at, rival) ? won(ply + 1) : v;
    }
    if (canWin(at, rival)) return won(ply + 1);

    const slot = node.k1 & TT_MASK, alpha0 = alpha, { k1, k2 } = node;
    const known = TT.info[slot] !== 0 && TT.check[slot] === k2;
    if (known && (TT.info[slot] >> 2 >= depth || Math.abs(TT.score[slot]) > MATED)) {
      const v = fromTT(TT.score[slot], ply), flag = TT.info[slot] & 3;
      if (flag === EXACT || flag === LOWER && v >= beta || flag === UPPER && v <= alpha) return v;
    }
    const narrow = reduce && beta - alpha === 1;   // only asked whether it beats alpha
    // A side that would do well enough without a turn is searched no further.
    if (narrow && !passed && depth >= 2 && Math.abs(beta) < LIMIT && at.phase === "move" && quietScore(node) >= beta) {
      const next = { ...node, s: { ...at, turn: other(at.turn), ep: -1, clock: 1 } };
      finish(next);
      const before = past;
      past = [];
      const v = -value(next, depth - 2, -beta, 1 - beta, ply + 1, true);
      past = before;
      if (v >= beta && v < MATED) return v;
    }

    const n = list(node, ply, CHAINS);
    if (!n) return 0;
    const { nodes: turns, rank } = levels[ply];
    if (known) {
      for (let i = 0; i < n; i++) if (turns[i].k1 === TT.best1[slot] && turns[i].k2 === TT.best2[slot]) rank[i] = Infinity;
    }
    const enough = narrow && depth <= 2 ? lateTurns * depth : Infinity;
    let best = -Infinity, best1 = 0, best2 = 0;
    past.push([k1, k2]);
    for (let i = 0; i < n; i++) {
      if (i >= enough && best > -MATED) break;
      let top = i;
      for (let j = i + 1; j < n; j++) if (rank[j] > rank[top]) top = j;
      const turn = turns[top];
      turns[top] = turns[i]; turns[i] = turn;
      rank[top] = rank[i];
      let v;
      if (!i) v = -value(turn, depth - 1, -beta, -alpha, ply + 1);
      else {
        // Turns far down the order are searched less deeply first.
        const cut = reduce && depth >= 3 && i >= 4 ? (depth >= 4 && i >= 16 ? 2 : 1) : 0;
        v = -value(turn, depth - 1 - cut, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && (cut || v < beta)) v = -value(turn, depth - 1, -beta, -alpha, ply + 1);
      }
      if (v > best) { best = v; best1 = turn.k1; best2 = turn.k2; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    past.pop();
    TT.check[slot] = k2;
    TT.best1[slot] = best1;
    TT.best2[slot] = best2;
    TT.score[slot] = toTT(best, ply);
    TT.info[slot] = depth << 2 | (best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT);
    return best;
  }

  clearTable();
  const root = newNode();
  setNode(root, s);
  const count = list(root, 0, ROOT_CHAINS, s.seen);
  if (!count) return null;
  let turns = shuffle(levels[0].nodes.slice(0, count), rng);
  const report = (turn, more) => { Object.assign(stats, { nodes, ...more }); return turn.plies; };
  const winner = turns.filter((t) => t.s.won).sort((a, b) => a.plies.length - b.plies.length)[0];
  if (winner) return report(winner, { depth: 1, score: won(1) });
  turns.sort((a, b) => a.network - b.network);
  const extra = new Map(turns.map((t) => [t, Math.floor(rng() * (luck + 1))]));
  past.push([root.k1, root.k2]);

  let best = turns[0], score = 0, done = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    limited = depth > 1;
    let alpha = -Infinity, top = null;
    try {
      for (const t of turns) {
        const more = extra.get(t);
        let v;
        if (!top) v = -value(t, depth - 1, -Infinity, Infinity, 1);
        else {
          v = -value(t, depth - 1, more - alpha - 1, more - alpha, 1);
          if (v + more > alpha) v = -value(t, depth - 1, -Infinity, more - alpha, 1);
        }
        if (Math.abs(v) < MATED) v += more;
        if (v > alpha) { alpha = v; top = t; }
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // The previous best was searched first, so anything better is real.
      if (top) { best = top; score = alpha; }
      break;
    }
    best = top;
    score = alpha;
    done = depth;
    turns = [top, ...turns.filter((t) => t !== top)];
    if (Math.abs(score) > MATED || count === 1 || now() > deadline) break;
  }
  return report(best, { depth: done, score });
}

// The keys of a position in the game's history, from its text (positionKey).
function keysOfText(text) {
  const cells = Uint8Array.from({ length: 64 }, (_, sq) => text.charCodeAt(sq));
  const [turn, castling, ep] = text.slice(65).split("|").map(Number);
  const node = { s: { turn, castling, ep }, cellKeys: cellKeys(cells) };
  return [keyOf(node, 0), keyOf(node, 1)];
}

// ---- the game's hook ---------------------------------------------------------

let plan = new Map();   // ply positions of the turn being played -> its ply

export function chooseMove(s, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  if (s.moves.length === 1) return s.moves[0];
  const legal = (move) => s.moves.find((m) => String(m) === String(move));
  const next = plan.get(plyKey(s));
  if (s.phase !== "move" && next !== undefined && legal(next)) return legal(next);

  const path = search(s, { timeMs, maxNodes: iterations * 50, rng });
  plan = new Map();
  if (!path || !legal(path[0])) return s.moves[Math.floor(rng() * s.moves.length)];
  const at = clonePosition(s);
  for (const move of path) {
    plan.set(plyKey(at), move);
    playPly(at, move);
  }
  return legal(path[0]);
}
