// The AI of Palago: alpha-beta search over whole turns (two tiles), on the
// Position of rules.js. Pure: no DOM.
//
// A turn wins when the last hexes round a group are filled, so a group that can
// be closed this turn has at most two freedoms left, side by side: wins and
// threats are found from the groups alone (winningTurn). A player who is
// threatened only looks at the turns that touch every threat, and such a reply
// costs no depth, so the search sees far along lines of threats. Elsewhere only
// the turns that the evaluation likes best are searched. The evaluation adds
// up the groups by their freedoms. Its weights were set by hand: in matches of
// several hundred games they beat ones fitted to the results of self-play by
// far, and variations on them were no better.

import { TILES, TURNS, winnerOf, runOut } from "./rules.js";

const WIN = 1e6;
const SURE = WIN / 2;
const BEAM = 12;          // turns searched at an inner position
const ROOT_BEAM = 40;
const MAX_PLY = 30;

// A group's worth to its owner, by its freedoms (7:
// seven or more), for a group with no straight and for one with some: when its
// owner is to play, and when the opponent is.
const MOVER = [[0, 10, 10, 0, 0, 0, 0, 0], [0, 150, 90, 50, 25, 10, 5, 0]];
const WAITER = [[0, 5, 5, 0, 0, 0, 0, 0], [0, 90, 55, 30, 15, 5, 3, 0]];

export function evaluate(pos, me) {
  const { alive, blue, links, freedoms, groups } = pos, mine = me - 1;
  let v = 0;
  for (let n = 1; n < groups; n++) {
    if (!alive[n]) continue;
    const f = freedoms[n] > 7 ? 7 : freedoms[n], k = links[n] ? 1 : 0;
    v += blue[n] === mine ? MOVER[k][f] : -WAITER[k][f];
  }
  return v;
}

const beside = (g, a, b) => {
  for (let j = 6 * a; j < 6 * a + 6; j++) if (g.near[j] === b) return true;
  return false;
};

// Points round hex c of the color whose groups have no freedoms but a and b.
function nearlyClosed(pos, c, blue, a, b) {
  const { g, group, freedoms, first, second } = pos;
  let found = 0;
  for (let k = blue; k < 6; k += 2) {
    const n = group[g.point[6 * c + k]];
    if (!n || freedoms[n] > 2) continue;
    if ((first[n] === a || first[n] === b) && (freedoms[n] === 1 || second[n] === a || second[n] === b)) found++;
  }
  return found;
}

// The turns that win at once for `player`, one for each set of hexes: [a, o] or
// [a, o, b, o']. With `all` false, only the first found.
export function winningTurns(pos, player, all = true) {
  const { g, alive, blue, links, freedoms, first, second } = pos, color = player - 1, out = [], tried = [];
  for (let n = 1, end = pos.groups; n < end; n++) {
    if (!alive[n] || blue[n] !== color || freedoms[n] > 2 || !freedoms[n]) continue;
    let a = first[n], b = freedoms[n] === 2 ? second[n] : -1;
    if (b >= 0 && a > b) { const t = a; a = b; b = t; }
    if (b >= 0 && !beside(g, a, b)) continue;
    // Closing it wins only if it has a straight or gets one.
    if (!links[n] && nearlyClosed(pos, a, color, a, b) < 2 && (b < 0 || nearlyClosed(pos, b, color, a, b) < 2)) continue;
    const key = a * g.size + b;
    if (tried.includes(key)) continue;
    tried.push(key);
    const turn = tryHexes(pos, player, a, b);
    if (!turn) continue;
    out.push(turn);
    if (!all) break;
  }
  return out;
}

function tryHexes(pos, player, a, b) {
  for (let o = 0; o < TURNS; o++) {
    let done = pos.place(a, o), turn = done === player ? [a, o] : null;
    if (!done && b >= 0) {
      for (let q = 0; q < TURNS && !turn; q++) {
        if (pos.place(b, q) === player) turn = [a, o, b, q];
        pos.takeBack();
      }
    }
    pos.takeBack();
    if (turn) return turn;
  }
  return null;
}

// Calls visit(a, o, b, q, result) at each turn of two tiles, with the tiles in
// place; result: the colors completed. Turns whose first tile ends the game
// are left out. `hit`: only turns that touch every one of these sets of hexes.
function eachTurn(pos, hit, visit) {
  const { g, tile } = pos, { near } = g;
  const hexes = hit ? hit[0] : pos.frontier(0);
  const outer = new Set(hexes);
  const hits = (a, b) => !hit || hit.every((set) => set.includes(a) || set.includes(b));
  for (const a of hexes) {
    const others = [];
    for (let j = 6 * a; j < 6 * a + 6; j++) {
      const b = near[j];
      if (b >= 0 && !tile[b] && !(outer.has(b) && b < a) && hits(a, b)) others.push(b);
    }
    if (!others.length) continue;
    for (let o = 0; o < TURNS; o++) {
      if (!pos.place(a, o)) {
        for (const b of others) {
          for (let q = 0; q < TURNS; q++) {
            visit(a, o, b, q, pos.place(b, q));
            pos.takeBack();
          }
        }
      }
      pos.takeBack();
    }
  }
}

const TIMEOUT = Symbol("timeout");
const TABLE = 1 << 16;

class Search {
  constructor(pos, rule, stop) {
    Object.assign(this, { pos, rule, stop, nodes: 0 });
    this.keys = new Float64Array(TABLE);
    this.values = new Float64Array(TABLE);
    this.depths = new Int8Array(TABLE);
    this.bounds = new Int8Array(TABLE);   // 0: exact, 1: at least, -1: at most
    this.best = new Int32Array(4 * TABLE);
  }

  // A number for the position, whatever the order its tiles came in.
  key() {
    const { placed, count, tile } = this.pos;
    let x = 0, y = 0;
    for (let i = 0; i < count; i++) {
      let h = Math.imul(placed[i] * 4 + tile[placed[i]], 0x9e3779b1);
      h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
      x = (x + h) | 0;
      h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
      y = (y + h) | 0;
    }
    return (x >>> 0) * 0x200000 + (y >>> 11) + 1;
  }

  // The turns worth a look for `me`, best first: [value, a, o, b, q], without
  // those that lose at once. `threats`: the opponent's winning turns.
  turns(me, threats, beam) {
    const { pos } = this, you = 3 - me, out = [];
    const hit = threats.length ? threats.map((t) => (t.length > 2 ? [t[0], t[2]] : [t[0]])) : null;
    eachTurn(pos, hit, (a, o, b, q, done) => {
      if (done) return;   // it does not win, so it loses
      const last = pos.count === TILES;
      const value = last ? this.final(me) : -evaluate(pos, you);
      // Only turns good enough for the beam need the closer look.
      if (!last && out.length >= beam && value <= out[out.length - 1][0]) return;
      if (!last && winningTurns(pos, you, false).length) return;
      let i = out.length;
      while (i > 0 && out[i - 1][0] < value) i--;
      out.splice(i, 0, [value, a, o, b, q]);
      if (out.length > beam) out.pop();
    });
    return out;
  }

  final(me) {
    const w = runOut(this.pos, this.rule);
    return w === 0 ? 0 : w === me ? SURE : -SURE;
  }

  // The value of the position for `me`, to play.
  value(me, depth, alpha, beta, ply) {
    if (this.stop(++this.nodes)) throw TIMEOUT;
    const { pos } = this;
    if (pos.count === TILES) return this.final(me);
    if (winningTurns(pos, me, false).length) return WIN - ply;
    const threats = winningTurns(pos, 3 - me);
    if ((depth <= 0 && !threats.length) || ply >= MAX_PLY) return evaluate(pos, me);

    const key = this.key(), slot = key % TABLE;
    const known = this.keys[slot] === key;
    if (known && this.depths[slot] >= depth) {
      const v = this.values[slot], bound = this.bounds[slot];
      if (Math.abs(v) < SURE && (!bound || (bound > 0 ? v >= beta : v <= alpha))) return v;
    }
    const list = this.turns(me, threats, BEAM);
    if (!list.length) return ply + 1 - WIN;
    if (known) {
      const k = 4 * slot, at = list.findIndex((t) => t[1] === this.best[k] && t[2] === this.best[k + 1] && t[3] === this.best[k + 2] && t[4] === this.best[k + 3]);
      if (at > 0) list.unshift(...list.splice(at, 1));
    }
    const next = threats.length ? depth : depth - 1;
    let best = -Infinity, turn = null, low = alpha;
    for (const t of list) {
      const v = this.after(t, me, next, low, beta, ply);
      if (v > best) { best = v; turn = t; }
      if (v > low) low = v;
      if (low >= beta) break;
    }
    this.keys[slot] = key;
    this.values[slot] = best;
    this.depths[slot] = depth;
    this.bounds[slot] = best >= beta ? 1 : best <= alpha ? -1 : 0;
    for (let i = 0; i < 4; i++) this.best[4 * slot + i] = turn[i + 1];
    return best;
  }

  after([, a, o, b, q], me, depth, alpha, beta, ply) {
    const { pos } = this, count = pos.count;
    try {
      pos.place(a, o);
      pos.place(b, q);
      return -this.value(3 - me, depth, -beta, -alpha, ply + 1);
    } finally {
      while (pos.count > count) pos.takeBack();
    }
  }
}

// The best turn found for `me`, [a, o] or [a, o, b, q], or null if every turn
// looked at loses at once. `stop(nodes)`: whether to end the search.
export function bestTurn(pos, me, { rule = "draw", stop, maxDepth = 20, info = {} }) {
  const win = winningTurns(pos, me, false);
  if (win.length) return win[0];
  const search = new Search(pos, rule, stop), threats = winningTurns(pos, 3 - me);
  let list = search.turns(me, threats, ROOT_BEAM);
  // A turn elsewhere may still hold off a threat, by making it close a
  // creature of each color.
  if (!list.length && threats.length) list = search.turns(me, [], ROOT_BEAM);
  if (!list.length) return null;
  let best = list[0];
  try {
    for (let depth = 1; depth <= maxDepth && list.length > 1; depth++) {
      let low = -Infinity;
      for (const t of list) {
        const v = search.after(t, me, depth - 1, low, Infinity, 1);
        t[0] = v > low ? v : Math.min(v, low) - 1e-3;
        if (v > low) { low = v; best = t; }
      }
      info.depth = depth; info.value = low;
      list.sort((x, y) => y[0] - x[0]);
      if (Math.abs(low) > SURE) break;
      // Turns that lose by force are not looked at again.
      list = list.filter((t) => t[0] > -SURE);
    }
  } catch (e) {
    if (e !== TIMEOUT) throw e;
  }
  info.nodes = search.nodes;
  return best.slice(1);
}

// White's first turn: the designer's analysis finds every opening pair lost but
// one, in which the white point that the tiles share is a tip on just one of
// them, and the blue one on neither.
export function opening(pos, start, rng) {
  const d = Math.floor(rng() * 6), b = pos.g.near[6 * start + d], out = [];
  const shared = [0, 1, 2, 3, 4, 5].filter((k) => [0, 1, 2, 3, 4, 5].some((j) => pos.g.point[6 * b + j] === pos.g.point[6 * start + k]));
  const tips = (c, o) => shared.map((k) => pos.g.point[6 * start + k])
    .filter((p) => p === pos.g.point[6 * c + o] || p === pos.g.point[6 * c + o + 3]);
  for (let o = 0; o < TURNS; o++) {
    for (let q = 0; q < TURNS; q++) {
      const found = [...tips(start, o), ...tips(b, q)];
      if (found.length === 1 && !pos.g.blue[found[0]]) out.push([start, o, b, q]);
    }
  }
  return out[Math.floor(rng() * out.length)];
}
