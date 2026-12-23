// The AI for Paco Ŝako: alpha-beta over whole turns. Pure: no DOM.
//
// The shared search (common/ai/alphabeta.js) works ply by ply, but a chain is
// many plies, most of its links make sense only for where the chain ends, and
// many chains end alike. So a node here lists the distinct positions a turn
// can end in, with the plies that lead there, and plays between those. A
// side that can unite with the King wins at once, which is tested exactly
// before anything is listed, so even a search one turn deep leaves no King
// to be taken.
//
// A turn's plies are asked for one at a time: the rest of the turn chosen is
// kept, and played if the position is the one it was meant for.

import { shuffle } from "../../common/rng.js";
import {
  WHITE, P, K, PROMOTE, other, pieceOf, clonePosition, kingSquare, positionKey, plyKey,
  plies, playPly, threatens, spread,
} from "./rules.js";

const now = () => performance.now();
const WIN = 100000;
const MAX_DEPTH = 12;
// Positions within a chain that a node follows, at the root and below it.
const ROOT_CHAINS = 6000, CHAINS = 400;

class Timeout extends Error {}

// ---- turns -------------------------------------------------------------------

// The ends of the turn from `s`: [{ s, plies }], one for each distinct
// position, the shortest way there. `seen` holds chain positions not to
// return to.
function turnsFrom(s, limit, seen = []) {
  const player = s.turn;
  const ends = new Map(), visited = new Set([...seen, plyKey(s)]);
  const queue = [{ s, plies: [] }];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (const move of plies(at.s)) {
      // A Queen, or now and then a Knight: the rest are never better.
      if (typeof move === "string" && move !== PROMOTE + "Q" && move !== PROMOTE + "N") continue;
      const next = clonePosition(at.s);
      playPly(next, move);
      const path = [...at.plies, move];
      if (next.won || next.turn !== player) {
        const key = plyKey(next);
        if (!ends.has(key)) ends.set(key, { s: next, plies: path });
      } else if (queue.length < limit) {
        const key = plyKey(next);
        if (visited.has(key)) continue;
        visited.add(key);
        queue.push({ s: next, plies: path });
      }
    }
  }
  return [...ends.values()];
}

// Can the side to move unite with the enemy King this turn?
function canWin(s) {
  const king = kingSquare(s.cells, other(s.turn));
  return threatens(s.cells, s.turn, [king], s.ep);
}

// ---- evaluation --------------------------------------------------------------

const VALUE = [0, 100, 300, 310, 480, 850, 0];
const HELD = 0.45;       // of a piece's value, lost while it is in a union
const REACH = 3;         // for each square borne on, by chains too
const NEAR_KING = 14;    // and more for one next to the enemy King
const SAKO = 60;         // the enemy King in Ŝako, by the rough reckoning of spread()
const LUCK = 8;

const NEXT_TO = Array.from({ length: 64 }, (_, a) => Array.from({ length: 64 }, (_, b) =>
  (Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) === 1 ? 1 : 0)));
const reached = new Uint8Array(64);

function activity(cells, player) {
  const king = kingSquare(cells, other(player)), near = NEXT_TO[king];
  const queue = [];
  let score = 0;
  for (let sq = 0; sq < 64; sq++) {
    const x = cells[sq], t = pieceOf(x, player);
    if (!t) continue;
    if (pieceOf(x, other(player))) score -= HELD * VALUE[t];
    else if (t !== K) queue.push(t, sq);
    if (t === P) {
      const steps = player === WHITE ? (sq >> 3) - 1 : 6 - (sq >> 3);
      score += 4 * steps + (steps >= 4 ? 25 * (steps - 3) : 0);
    } else score += VALUE[t];   // a promotion is worth its new piece
  }
  reached.fill(0);
  spread(cells, player, queue, (sq) => {
    if (reached[sq]) return false;
    reached[sq] = 1;
    score += REACH + (near[sq] ? NEAR_KING : 0) + (sq === king ? SAKO : 0);
    return false;
  });
  return score;
}

// The value of `s`, no King in reach, for the side to move.
const evaluate = (s) => activity(s.cells, s.turn) - activity(s.cells, other(s.turn)) + 15;

// ---- search ------------------------------------------------------------------

function search(root, { timeMs, maxNodes, rng, seen, history }) {
  const deadline = now() + Math.max(0, timeMs);
  let nodes = 0, limited = false;

  // The value of `s` for its mover, `ply` turns from the root.
  function value(s, depth, alpha, beta, ply) {
    nodes++;
    if (limited && (nodes > maxNodes || ((nodes & 63) === 0 && now() > deadline))) throw new Timeout();
    if (canWin(s)) return WIN - ply;
    if (depth <= 0) return evaluate(s);
    const turns = turnsFrom(s, CHAINS);
    if (!turns.length) return 0;
    let best = -Infinity;
    if (depth > 1) order(turns, s.turn);
    for (const t of turns) {
      const v = -value(t.s, depth - 1, -beta, -alpha, ply + 1);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  const order = (turns, player) => {
    for (const t of turns) t.guess = t.s.turn === player ? 0 : -evaluate(t.s);
    turns.sort((a, b) => b.guess - a.guess);
  };

  const turns = shuffle(turnsFrom(root, ROOT_CHAINS, seen), rng);
  const won = turns.filter((t) => t.s.won).sort((a, b) => a.plies.length - b.plies.length);
  if (won.length) return won[0].plies;
  if (turns.length < 2) return turns.length ? turns[0].plies : null;
  // Going back to a position that has occurred is worth a draw.
  for (const t of turns) t.repeats = t.s.phase === "move" && t.s.clock > 0 && history.includes(positionKey(t.s));
  order(turns, root.turn);
  // A little chance in the choice between turns about as good.
  for (const t of turns) t.luck = Math.round(rng() * LUCK);

  let best = turns[0], list = turns;
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    limited = depth > 1;
    const scores = new Map();
    let alpha = -Infinity;
    try {
      for (const t of list) {
        const v = t.luck + (t.repeats ? Math.min(0, -value(t.s, 0, -Infinity, Infinity, 1))
          : -value(t.s, depth - 1, -Infinity, t.luck - alpha, 1));
        scores.set(t, v);
        if (v > alpha) {
          alpha = v;
          best = t;
        }
      }
    } catch (e) {
      // The turns searched before time ran out, the last best first, still
      // count: `best` is the best of them.
      if (!(e instanceof Timeout)) throw e;
      break;
    }
    list = [...list].sort((a, b) => scores.get(b) - scores.get(a));
    best = list[0];
    if (Math.abs(alpha) > WIN - 1000 || now() > deadline || nodes > maxNodes) break;
  }
  return best.plies;
}

// ---- the game's hook ---------------------------------------------------------

let plan = new Map();   // ply positions of the turn being played -> its ply

export function chooseMove(s, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  if (s.moves.length === 1) return s.moves[0];
  const legal = (move) => s.moves.find((m) => String(m) === String(move));
  const next = plan.get(plyKey(s));
  if (s.phase !== "move" && next !== undefined && legal(next)) return legal(next);

  const path = search(s, { timeMs, maxNodes: iterations * 50, rng, seen: s.seen, history: s.history });
  plan = new Map();
  if (!path || !legal(path[0])) return s.moves[Math.floor(rng() * s.moves.length)];
  const at = clonePosition(s);
  for (const move of path) {
    plan.set(plyKey(at), move);
    playPly(at, move);
  }
  return legal(path[0]);
}
