// Tumbleweed AI: a PUCT search with pattern priors and pattern-weighted
// playouts, after Anton Tobi's atariBot (tumbleweed.antontobi.com),
// reimplemented here. Pure: no DOM.
//
// Patterns: a placement is described by its cell's kind (inner, edge or
// corner), what is on it (empty, enemy, own or neutral) and its height, the
// mover's and the opponent's sight counts there, and four tactical flags
// (see computeFlags): whether it attacks a stack that could then be taken,
// defends one of the mover's threatened stacks (twice counts as 2), cuts an
// enemy line, and lies in sight of the last move. Each pattern has a
// weight, learned from self-play as in atariBot: how often the search chose
// a move of that pattern against how often it would have by chance
// (weights.js, built by .tools/scripts/train_tumbleweed.mjs).
//
// Search: each node lists the placements the mover may make where they see
// at least as many stacks as the opponent (others are almost always lost at
// once), with the weights as priors. A playout plays weighted random moves
// until one side has none, then the other plays on alone; its result is
// the final score margin, and the search backs up atan(margin), which
// counts margin as well as winning. Passing is not searched: the AI passes
// when it has no move with a weight, or to end a game it leads.

import { EMPTY, RED, WHITE, NEUTRAL, Position } from "./position.js";
import { TRAINED } from "./weights.js";

const C_PUCT = 6;
const MAX_BYTES = 24 * 1024 * 1024;
const NODE_BYTES = 120, CHILD_BYTES = 26;

// ---- patterns -----------------------------------------------------------------

const R = { nb: 3, col: 4, h: 7, f: 7, e: 7, att: 3, def: 3, cut: 2, seen: 2 };
export const N_PATTERNS = R.nb * R.col * R.h * R.f * R.e * R.att * R.def * R.cut * R.seen;

export function patternIndex(nb, col, h, f, e, att, def, cut, seen) {
  return ((((((((nb * R.col + col) * R.h + h) * R.f + f) * R.e + e) * R.att + att) * R.def + def) * R.cut + cut) * R.seen + seen);
}

export function decodePattern(idx) {
  const seen = idx % 2; idx = (idx - seen) / 2;
  const cut = idx % 2; idx = (idx - cut) / 2;
  const def = idx % 3; idx = (idx - def) / 3;
  const att = idx % 3; idx = (idx - att) / 3;
  const e = idx % 7; idx = (idx - e) / 7;
  const f = idx % 7; idx = (idx - f) / 7;
  const h = idx % 7; idx = (idx - h) / 7;
  const col = idx % 4; const nb = (idx - col) / 4;
  return { nb, col, h, f, e, att, def, cut, seen };
}

// Scratch arrays for the flags, per board geometry.
export function makeFlags(geo) {
  const t = geo.total;
  return { att: new Uint8Array(t), def: new Uint8Array(t), cut: new Uint8Array(t), seen: new Uint8Array(t) };
}

// Mark each cell along direction d from `h` up to and including the first
// stack (or wall), adding to `arr` (at most 2).
function mark(p, h, d, arr) {
  const { step } = p.geo, { color } = p;
  let j = h;
  do {
    j = step[j * 6 + d];
    if (arr[j] < 2) arr[j]++;
  } while (color[j] === EMPTY);
}

// The tactical flags for `me` to move (atariBot's), `last` the cell of the
// previous move (-1 after a pass):
//   def: placing here shields one of my threatened stacks (or the neutral
//        stack) by blocking an enemy line to it, or parries a threat;
//   att: placing here adds a line to an enemy or neutral stack I could then
//        take;
//   cut: here I see at least as many stacks as the opponent and two of
//        theirs face each other through this cell;
//   seen: the last move's stack sees this cell.
export function computeFlags(p, me, last, F) {
  const { size, step } = p.geo, { color, height, seen, cnt } = p;
  const op = 3 - me;
  F.att.fill(0); F.def.fill(0); F.cut.fill(0); F.seen.fill(0);
  if (last >= 0) {
    for (let d = 0; d < 6; d++) {
      let j = last;
      do { j = step[j * 6 + d]; F.seen[j] = 1; } while (color[j] === EMPTY);
    }
  }
  for (let h = 0; h < size; h++) {
    const c = color[h], H = height[h], f = cnt[h * 4 + me], e = cnt[h * 4 + op];
    if (c === me || c === NEUTRAL) {
      let shield = false, parry = false;
      if (H === 1) {
        if (e > 1 && e >= f) {
          if (e === 2 && f === 2) shield = parry = true;
          else if (e === 2 || e < f + 2) shield = true;
        }
      } else if (e === H + 1) shield = true;
      if (shield) {
        for (let d = 0; d < 6; d++) {
          const s = seen[h * 6 + d];
          if (s === op || (parry && s !== me)) mark(p, h, d, F.def);
        }
      }
    }
    if (c !== me) {
      if (f >= e && f > H) {
        if (e > 1) {
          for (let d = 0; d < 3; d++) {
            if (seen[h * 6 + d] === op && seen[h * 6 + d + 3] === op) { F.cut[h] = 1; break; }
          }
        }
      } else if (c !== EMPTY && f) {
        let cutAttack = false, normal = false;
        if (H === 1) {
          if (f + 1 >= e) normal = cutAttack = true;
          else if (f + 1 >= e - 1) cutAttack = true;
        } else if (f === H) normal = cutAttack = true;
        if (cutAttack) {
          for (let d = 0; d < 6; d++) {
            const s = seen[h * 6 + d];
            if (s === op || (normal && s !== me)) mark(p, h, d, F.att);
          }
        }
      }
    }
  }
}

// The pattern of `me` placing on `h` (after computeFlags).
export function patternOf(p, me, h, F) {
  const c = p.color[h];
  const col = c === EMPTY ? 0 : c === NEUTRAL ? 3 : c === me ? 2 : 1;
  return patternIndex(p.geo.nb[h], col, p.height[h], p.cnt[h * 4 + me], p.cnt[h * 4 + 3 - me],
    F.att[h], F.def[h], F.cut[h], F.seen[h]);
}

// ---- weights --------------------------------------------------------------------

// Learned weights: observed / expected, each starting at 1 (TRAINED: flat
// [index, observed, expected, ...]).
export function baseWeights(trained = TRAINED) {
  const w = new Float32Array(N_PATTERNS).fill(1);
  for (let i = 0; i < trained.length; i += 3) w[trained[i]] = (trained[i + 1] + 1) / (trained[i + 2] + 1);
  return w;
}

// Priors for the search: the weights raised to `exponent`.
export function policyWeights(base, exponent = 1) {
  return base.map((v) => v ** exponent);
}

// Playout weights (atariBot's hybrid): no tall stacks placed where the
// opponent sees nothing, no reinforcing a stack that is not threatened,
// and defending moves strongly preferred.
export function playoutWeights(base) {
  const out = new Float32Array(N_PATTERNS);
  for (let i = 0; i < N_PATTERNS; i++) {
    const { col, h, f, e, def } = decodePattern(i);
    if (col === 0 && e === 0 && f > 3) continue;
    if (col === 2 && !(e > h && e >= f)) continue;
    out[i] = base[i] * 100 ** def;
  }
  return out;
}

let defaults = null;
export function defaultTables() {
  if (!defaults) {
    const base = baseWeights();
    defaults = { policy: policyWeights(base, 1), playout: playoutWeights(base) };
  }
  return defaults;
}

// ---- search ---------------------------------------------------------------------

// Pick a weighted random placement for `me`, or -1 if none has weight.
function pickMove(p, me, last, F, weights, rng) {
  computeFlags(p, me, last, F);
  const n = p.geo.size;
  let total = 0;
  const cand = F.cand, wts = F.wts;
  let k = 0;
  for (let h = 0; h < n; h++) {
    if (!p.legal(h, me, true)) continue;
    const w = weights[patternOf(p, me, h, F)];
    if (w > 0) { cand[k] = h; wts[k] = w; total += w; k++; }
  }
  if (!k) return -1;
  let x = rng() * total;
  for (let i = 0; i < k; i++) {
    x -= wts[i];
    if (x < 0) return cand[i];
  }
  return cand[k - 1];
}

// Play out from `p` (mutated), `me` to move: weighted random moves until
// one side has none, then the other plays on alone. -> Red's margin.
export function playout(p, me, last, F, weights, rng) {
  for (;;) {
    const id = pickMove(p, me, last, F, weights, rng);
    if (id < 0) break;
    p.place(id, me);
    last = id;
    me = 3 - me;
  }
  me = 3 - me;
  for (;;) {
    const id = pickMove(p, me, -1, F, weights, rng);
    if (id < 0) break;
    p.place(id, me);
  }
  const [r, w] = p.counts();
  return r - w;
}

function newNode() {
  return { moves: null, prior: null, n: null, w: null, wins: null, kids: null, visits: 0 };
}

// Search from position `pos` with `me` to move (`last`: the previous
// move's cell or -1). Stops after `timeMs` or `iterations`, at least one
// iteration. -> { move: cell or -1, winrate, margin, visits } for the most
// visited move, winrate and margin for `me`, and the root's overall
// winrate for `me` (rootWinrate).
export function search(pos, me, last, { timeMs = 1000, iterations = Infinity, rng = Math.random, tables = defaultTables() } = {}) {
  const geo = pos.geo;
  const F = makeFlags(geo);
  F.cand = new Int16Array(geo.size);
  F.wts = new Float64Array(geo.size);
  const work = new Position(geo);
  const root = newNode();
  let bytes = 0;
  const path = [];

  const expand = (node, p, mover, lastId) => {
    computeFlags(p, mover, lastId, F);
    const ids = [], pr = [];
    let total = 0;
    for (let h = 0; h < geo.size; h++) {
      if (!p.legal(h, mover, true)) continue;
      const w = tables.policy[patternOf(p, mover, h, F)];
      if (w > 0) { ids.push(h); pr.push(w); total += w; }
    }
    const k = ids.length;
    node.moves = Int16Array.from(ids);
    node.prior = Float32Array.from(pr, (v) => v / total);
    node.n = new Uint32Array(k);
    node.w = new Float32Array(k);
    node.wins = new Float32Array(k);
    node.kids = new Array(k).fill(null);
    bytes += NODE_BYTES + k * CHILD_BYTES;
  };

  const select = (node) => {
    const sq = C_PUCT * Math.sqrt(node.visits + 1);
    let best = -1, bestV = -Infinity, ties = 0;
    for (let i = 0; i < node.moves.length; i++) {
      const d = node.n[i] + 1;
      const v = node.w[i] / d + (sq * node.prior[i]) / d;
      if (v > bestV) { bestV = v; best = i; ties = 1; }
      else if (v === bestV && rng() * ++ties < 1) best = i;
    }
    return best;
  };

  const deadline = Date.now() + Math.max(0, timeMs);
  let iter = 0;
  do {
    work.copyFrom(pos);
    let node = root, mover = me, lastId = last;
    path.length = 0;
    let margin;
    for (;;) {
      if (!node.moves) {
        if (node === root || bytes < MAX_BYTES) expand(node, work, mover, lastId);
        else { margin = playout(work, mover, lastId, F, tables.playout, rng); break; }
        if (node.moves.length) { margin = playout(work, mover, lastId, F, tables.playout, rng); break; }
      }
      if (!node.moves.length) { const [r, w] = work.counts(); margin = r - w; break; }
      const i = select(node);
      path.push(node, i, mover);
      const id = node.moves[i];
      work.place(id, mover);
      lastId = id;
      mover = 3 - mover;
      if (!node.kids[i]) node.kids[i] = newNode();
      node = node.kids[i];
    }
    root.visits++;
    for (let k = 0; k < path.length; k += 3) {
      const nd = path[k], i = path[k + 1], who = path[k + 2];
      const sc = who === RED ? margin : -margin;
      nd.n[i]++;
      nd.w[i] += Math.atan(sc);
      nd.wins[i] += sc > 0 ? 1 : sc === 0 ? 0.5 : 0;
      if (nd !== root) nd.visits++;
    }
    iter++;
  } while (iter < iterations && Date.now() < deadline);

  let best = -1, n = 0, wins = 0;
  for (let i = 0; i < root.moves.length; i++) {
    n += root.n[i];
    wins += root.wins[i];
    if (best < 0 || root.n[i] > root.n[best]) best = i;
  }
  if (best < 0) {
    const [r, w] = pos.counts();
    const m = me === RED ? r - w : w - r;
    return { move: -1, winrate: m > 0 ? 1 : m < 0 ? 0 : 0.5, rootWinrate: m > 0 ? 1 : m < 0 ? 0 : 0.5, margin: m, visits: 0 };
  }
  const bn = root.n[best];
  return {
    move: root.moves[best],
    winrate: bn ? root.wins[best] / bn : 0.5,
    rootWinrate: n ? wins / n : 0.5,
    margin: bn ? Math.tan(Math.max(-1.5, Math.min(1.5, root.w[best] / bn))) : 0,
    visits: bn,
    iterations: iter,
  };
}
