// The AI of Akron: alpha-beta (common/ai/board-search.js) on a board made for
// it. Pure: no DOM.
//
// A position is judged by how far each side is from joining its edges. For a
// player, every point has a price: nothing for a ball of theirs, a stone's move
// for an empty hole, and more for a point above, which takes a ball that is
// free to move and any balls still missing under it. Enemy balls and buried
// ones cannot be used. The cheapest path through each point, from edge to edge,
// gives the evaluation: a soft minimum over all points, so that two ways to get
// through count for more than one.
//
// There may be hundreds of moves, most of them pointless, so the search only
// looks at the `WIDTH` most promising: those onto points that lie on cheap
// paths of either side, moving balls that are not on one.

import { boardSearch, clampScore, fromOf, toOf, won, lost, randomKeys } from "../../common/ai/board-search.js";
import { seededRng } from "../../common/rng.js";
import { SWAP } from "../../common/swap.js";
import { supported, spaceOf, topOf } from "../../common/board/ball-stack.js";
import { geometry, connected, dropsFrom, lift, unlift, eachMove } from "./rules.js";

// Prices, in tenths of a stone's move.
const STONE = 10;
const RAISED = 13;          // a ball moved up to a point that is ready for it
const TOO_DEAR = 45;        // points dearer than this are left out
const FAR = 999;
const SOFT = 5;             // how much the paths beyond the cheapest count for
const TEMPO = 5;            // the worth of being to move
const WIDTH = 26, ROOT_WIDTH = 70;
const PER_TARGET = 3;       // balls considered for each point to move to

const SOFTNESS = Float64Array.from({ length: FAR + 1 }, (_, d) => Math.exp(-d / SOFT));

const keyCache = new Map();
function keysOf(g) {
  if (!keyCache.has(g.n)) {
    const rng = seededRng(1), k = 2 * (g.size + 1);
    keyCache.set(g.n, { z1: randomKeys(k, rng), z2: randomKeys(k, rng) });
  }
  return keyCache.get(g.n);
}

// Prices and cheapest paths for both players; `pricesOf(balls)` fills them in.
function pathFinder(g) {
  const { size, holes, NONE, side, flank, up, down, over, start } = g;
  const price = [null, new Int16Array(size + 1), new Int16Array(size + 1)];
  const through = [null, new Int16Array(size + 1), new Int16Array(size + 1)];   // the cheapest path by each point
  const near = new Int16Array(size + 1), far = new Int16Array(size + 1);
  const nextIn = new Int16Array(64 * (size + 1)), item = new Int16Array(nextIn.length);
  const head = new Int16Array(FAR + TOO_DEAR + 1);
  const ends = [null, [start[1], []], [start[2], []]];
  for (let p = 0; p < holes; p++) for (const q of [1, 2]) if (g.goal[q][p]) ends[q][1].push(p);
  const ready = new Int16Array(size + 1);   // what an empty point's missing supports cost

  function distances(balls, cost, from, dist) {
    dist.fill(FAR);
    head.fill(-1);
    let used = 0, last = 0;
    const reach = (q, d) => {
      dist[q] = d;
      item[used] = q; nextIn[used] = head[d]; head[d] = used++;
      if (d > last) last = d;
    };
    for (const p of from) if (cost[p] < FAR) reach(p, cost[p]);
    for (let d = 0; d <= last; d++) {
      // A bucket may grow while it is read (balls cost nothing).
      while (head[d] >= 0) {
        const e = head[d], p = item[e];
        head[d] = nextIn[e];
        if (dist[p] !== d) continue;
        const a = 4 * p, b = 8 * p;
        for (let k = 0; k < 12; k++) {
          const q = k < 4 ? side[a + k] : k < 8 ? up[a + k - 4] : down[a + k - 8];
          const c = cost[q];
          if (c >= FAR || d + c >= dist[q]) continue;
          if (k < 4 && balls[flank[b + 2 * k]] && balls[flank[b + 2 * k + 1]]) continue;
          reach(q, d + c);
        }
      }
    }
  }

  return {
    price, through,
    find(balls) {
      const [, one, two] = price;
      one[NONE] = two[NONE] = FAR;
      for (let p = 0; p < size; p++) {
        const b = balls[p];
        if (b) {
          const shut = balls[over[p]];
          one[p] = b === 1 && !shut ? 0 : FAR;
          two[p] = b === 2 && !shut ? 0 : FAR;
          ready[p] = 0;
        } else if (p < holes) one[p] = two[p] = ready[p] = STONE;
        else {
          const a = 4 * p;
          const c = RAISED + ready[down[a]] + ready[down[a + 1]] + ready[down[a + 2]] + ready[down[a + 3]];
          ready[p] = Math.min(c, FAR);
          one[p] = two[p] = c <= TOO_DEAR ? c : FAR;
        }
      }
      for (const q of [1, 2]) {
        distances(balls, price[q], ends[q][0], near);
        distances(balls, price[q], ends[q][1], far);
        const t = through[q], c = price[q];
        for (let p = 0; p < size; p++) t[p] = near[p] >= FAR || far[p] >= FAR ? FAR : Math.min(FAR, near[p] + far[p] - c[p]);
      }
    },
    // How far player q is from joining their edges: a soft minimum.
    distance(q) {
      const t = through[q], c = price[q];
      let sum = 0;
      for (let p = 0; p < size; p++) if (t[p] < FAR && c[p]) sum += SOFTNESS[t[p]];
      return sum > 0 ? -SOFT * Math.log(sum) : FAR / 4;
    },
  };
}

// A position to search from. Moves name columns (see rules.js): from and to,
// the same one twice for a ball added.
export function searchBoard(s) {
  const g = geometry(s.board.n), { z1, z2 } = keysOf(g), { size, holes } = g;
  const balls = s.balls.slice(), pile = s.pile.slice();
  const paths = pathFinder(g);
  let turn = s.turn, h1 = 0, h2 = 0, winner = 0, ready = false;
  const put = (p, v) => {
    const old = balls[p];
    if (old) { h1 ^= z1[2 * p + old - 1]; h2 ^= z2[2 * p + old - 1]; }
    if (v) { h1 ^= z1[2 * p + v - 1]; h2 ^= z2[2 * p + v - 1]; }
    balls[p] = v;
  };
  const TURN = 0x5bd1e995;
  const key = () => (turn === 1 ? h1 : h1 ^ TURN);
  for (let p = 0; p < size; p++) if (balls[p]) { h1 ^= z1[2 * p + balls[p] - 1]; h2 ^= z2[2 * p + balls[p] - 1]; }
  // The keys of the positions since a ball was last added, to spot repeats.
  const seen = s.history.map((text) => {
    let h = 0;
    for (let p = 0; p < size; p++) { const v = text.charCodeAt(p) - 48; if (v) h ^= z1[2 * p + v - 1]; }
    return text[size] === "1" ? h : h ^ TURN;
  });
  const undo = [];   // { from, to, drops, top, since }: points
  let since = 0;     // where in `seen` the positions since the last ball added begin

  function play(m) {
    const a = fromOf(m), b = toOf(m), mine = turn;
    if (a === b) {
      const to = g.first[b];
      undo.push({ from: -1, to, drops: null, since });
      put(to, mine);
      pile[mine]--;
      since = seen.length;
      if (connected(g, balls, mine)) winner = mine;
    } else {
      const from = topOf(g, balls, a), to = spaceOf(g, balls, b), drops = dropsFrom(g, balls, from);
      undo.push({ from, to, drops, since });
      let hole = from;
      for (const q of drops) { put(hole, balls[q]); hole = q; }
      put(hole, 0);
      if (connected(g, balls, 3 - mine)) winner = 3 - mine;
      put(to, mine);
      if (!winner && connected(g, balls, mine)) winner = mine;
    }
    turn = 3 - mine;
    seen.push(key());
    ready = false;
  }

  function unplay() {
    const u = undo.pop(), mine = 3 - turn;
    seen.pop();
    since = u.since;
    put(u.to, 0);
    if (u.from < 0) pile[mine]++;
    else {
      for (let i = u.drops.length - 1; i >= 0; i--) put(u.drops[i], balls[i ? u.drops[i - 1] : u.from]);
      put(u.from, mine);
    }
    turn = mine;
    winner = 0;
    ready = false;
  }

  const look = () => { if (!ready) { paths.find(balls); ready = true; } };

  // The candidates, by their rank (lowest first).
  const rank = new Int32Array(8192), codes = new Int32Array(8192);
  const perTarget = new Int16Array((size + 1) * PER_TARGET), perFrom = new Int16Array(perTarget.length), got = new Uint8Array(size + 1);
  function generate(out, at) {
    look();
    const mine = turn, own = paths.through[mine], enemy = paths.through[3 - mine];
    let ownBest = FAR, enemyBest = FAR, count = 0;
    for (let p = 0; p < size; p++) {
      if (own[p] < ownBest) ownBest = own[p];
      if (enemy[p] < enemyBest) enemyBest = enemy[p];
    }
    // How well a ball does on an empty point: on its own cheap paths, and in
    // the way of the enemy's.
    const worth = (p) => Math.min(own[p] - ownBest, 60) + Math.min(enemy[p] - enemyBest, 60);
    if (pile[mine]) for (let p = 0; p < holes; p++) if (!balls[p]) { rank[count] = 4 * worth(p); codes[count++] = p | p << 8; }
    got.fill(0);
    let fromNow = -1, loss = 0, dropping = false;
    eachMove(g, balls, mine, (p, q) => {
      if (p !== fromNow) {
        fromNow = p;
        const u = 4 * p;
        dropping = !!(balls[g.up[u]] || balls[g.up[u + 1]] || balls[g.up[u + 2]] || balls[g.up[u + 3]]);
        // What leaving its place gives up.
        loss = Math.max(0, 24 - (own[p] - ownBest)) + (p >= holes ? Math.max(0, 20 - (enemy[g.down[u]] < FAR ? 20 : 0)) : 0) - (dropping ? 8 : 0);
      }
      // Moving along the board is hardly ever better than adding a ball there.
      const r = 4 * worth(q) + 3 * loss + (q < holes && pile[mine] ? (dropping ? 20 : 60) : 0);
      const slot = q * PER_TARGET;
      let i = got[q];
      if (i < PER_TARGET) got[q]++;
      else if (r >= perTarget[slot + PER_TARGET - 1]) return;
      else i = PER_TARGET - 1;
      while (i > 0 && perTarget[slot + i - 1] > r) { perTarget[slot + i] = perTarget[slot + i - 1]; perFrom[slot + i] = perFrom[slot + i - 1]; i--; }
      perTarget[slot + i] = r; perFrom[slot + i] = p;
    });
    for (let q = 0; q < size; q++) for (let i = 0; i < got[q]; i++) {
      rank[count] = perTarget[q * PER_TARGET + i];
      codes[count++] = g.column[perFrom[q * PER_TARGET + i]] | g.column[q] << 8;
    }
    const width = Math.min(count, undo.length ? WIDTH : ROOT_WIDTH);
    for (let i = 0; i < width; i++) {
      let top = i;
      for (let j = i + 1; j < count; j++) if (rank[j] < rank[top]) top = j;
      const r = rank[top], c = codes[top];
      rank[top] = rank[i]; codes[top] = codes[i];
      rank[i] = r;
      out[at++] = c;
    }
    return at;
  }

  // A move that joins the edges at once, if a cheap path says there may be one.
  function winningMove() {
    look();
    const mine = turn, own = paths.through[mine];
    let found = 0;
    for (let p = 0; p < holes && pile[mine]; p++) {
      if (balls[p] || own[p] > STONE) continue;
      balls[p] = mine;
      const wins = connected(g, balls, mine);
      balls[p] = 0;
      if (wins) return p | p << 8;
    }
    let any = false;
    for (let p = 0; p < size && !any; p++) any = !balls[p] && own[p] <= RAISED && supported(g, balls, p);
    if (any) {
      eachMove(g, balls, mine, (p, q) => {
        if (found || own[q] > RAISED) return;
        const drops = dropsFrom(g, balls, p);
        lift(balls, p, drops);
        if (!connected(g, balls, 3 - mine)) {
          balls[q] = mine;
          if (connected(g, balls, mine)) found = g.column[p] | g.column[q] << 8;
          balls[q] = 0;
        }
        unlift(balls, p, drops, mine);
      });
    }
    return found;
  }

  return {
    balls, play, unplay, generate, winningMove,
    side: () => turn - 1,
    verdict(ply) {
      if (winner) return winner === turn ? won(ply) : lost(ply);
      const now = seen[seen.length - 1];
      for (let i = seen.length - 3; i >= since; i -= 2) if (seen[i] === now) return 0;
      return null;
    },
    score() {
      look();
      return clampScore(100 * (paths.distance(3 - turn) - paths.distance(turn) + TEMPO));
    },
    key1: key,
    key2: () => h2,
  };
}

// The AI's move as the game's: [to] or [from, to]. Black opens on one of their
// own edges, near its middle: in searches of every opening those came out the
// most even, and White may take over a strong one. White does so (`canSwap`) if
// the search favors Black.
export function chooseMove(s, { canSwap = false, rng = Math.random, ...limits } = {}) {
  const n = s.board.n;
  if (s.turn === 1 && s.balls.every((v) => !v)) {
    const row = n / 2 - 2 + Math.floor(rng() * 4);
    return [row * n + (rng() < 0.5 ? 0 : n - 1)];
  }
  const stats = {}, found = boardSearch(searchBoard(s), { ...limits, rng, stats });
  if (!found) return null;
  if (canSwap && stats.score < 0) return SWAP;
  return found[0] === found[1] ? [found[0]] : found;
}
