// Tumbleweed positions with line of sight kept up to date as stacks change.
// Pure: no DOM. Shared by the rules (game.js), the AI (ai.js) and the
// training script (.tools/scripts/train_tumbleweed.mjs).
//
// The approach follows Anton Tobi's atariBot (tumbleweed.antontobi.com):
// every cell keeps, for each of the six directions, the color of the first
// stack it sees that way, and how many of its six lines end at each color.
// A placement only walks the lines through the changed cell, so a move
// costs a few dozen steps instead of a full recount. The board is ringed by
// wall cells (neutral, height 7) so that every line ends at a stack.
//
// Colors: EMPTY 0, RED 1, WHITE 2 (the players' numbers), NEUTRAL 3 (the
// neutral stack, and the walls).

import { DIRS6 } from "../../common/board/hex.js";

export const EMPTY = 0, RED = 1, WHITE = 2, NEUTRAL = 3;
const WALL_HEIGHT = 7;
const opp = (d) => (d + 3) % 6;

// ---- geometry ---------------------------------------------------------------

// Cells of a hexagon `side` cells on a side, in the order hexHexBoard()
// numbers them (ids 0..size-1), then the ring of walls around it.
//   step[id * 6 + d]: the neighbor in direction d (DIRS6), or -1
//   nb[id]: 0 for an inner cell (six neighbors), 1 an edge cell (four),
//           2 a corner (three)
const geometries = new Map();
export function geometry(side) {
  if (geometries.has(side)) return geometries.get(side);
  const m = side - 1;
  const dist = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  const coords = [];
  for (let r = -m; r <= m; r++) for (let q = -m; q <= m; q++) if (dist(q, r) <= m) coords.push([q, r]);
  const size = coords.length;
  for (let r = -side; r <= side; r++) for (let q = -side; q <= side; q++) if (dist(q, r) === side) coords.push([q, r]);
  const total = coords.length;
  const index = new Map(coords.map(([q, r], id) => [`${q},${r}`, id]));
  const step = new Int16Array(total * 6).fill(-1);
  const nb = new Uint8Array(size);
  coords.forEach(([q, r], id) => {
    DIRS6.forEach(([dq, dr], d) => {
      const n = index.get(`${q + dq},${r + dr}`);
      if (n !== undefined) step[id * 6 + d] = n;
    });
    if (id < size && m > 0 && dist(q, r) === m) nb[id] = q * r * (q + r) ? 1 : 2;
  });
  const geo = { side, size, total, step, nb, center: index.get("0,0"), coords };
  geometries.set(side, geo);
  return geo;
}

// ---- positions --------------------------------------------------------------

export class Position {
  constructor(geo) {
    this.geo = geo;
    const t = geo.total;
    this.color = new Uint8Array(t);
    this.height = new Uint8Array(t);
    this.seen = new Uint8Array(t * 6);   // [id * 6 + d]: first color seen in direction d
    this.cnt = new Uint8Array(t * 4);    // [id * 4 + color]: lines ending at that color
  }

  // The empty board with the neutral stack of two in the center.
  reset() {
    const { size, total, center } = this.geo;
    this.color.fill(EMPTY, 0, size).fill(NEUTRAL, size, total);
    this.height.fill(0, 0, size).fill(WALL_HEIGHT, size, total);
    this.seen.fill(NEUTRAL);
    this.cnt.fill(0);
    for (let id = 0; id < total; id++) this.cnt[id * 4 + NEUTRAL] = 6;
    this.set(center, NEUTRAL, 2);
    return this;
  }

  copyFrom(p) {
    this.color.set(p.color);
    this.height.set(p.height);
    this.seen.set(p.seen);
    this.cnt.set(p.cnt);
    return this;
  }

  clone() {
    return new Position(this.geo).copyFrom(this);
  }

  // How many of `id`'s lines end at a stack of `c`.
  sight(id, c) {
    return this.cnt[id * 4 + c];
  }

  // Put a stack of color `c` and height `h` on `id` (EMPTY, 0 clears it).
  // For each direction d, the cells behind `id` (looking towards it along
  // d) now see `c` that way, or what `id` sees if it is emptied; walk back
  // along them until a stack, which also looks through.
  set(id, c, h) {
    const { color, seen, cnt } = this;
    const step = this.geo.step;
    color[id] = c;
    this.height[id] = h;
    for (let d = 0; d < 6; d++) {
      const back = opp(d);
      let j = step[id * 6 + back];
      const was = seen[j * 6 + d];
      const now = c === EMPTY ? seen[id * 6 + d] : c;
      if (was === now) continue;
      for (;;) {
        seen[j * 6 + d] = now;
        cnt[j * 4 + was]--;
        cnt[j * 4 + now]++;
        if (color[j] !== EMPTY) break;
        j = step[j * 6 + back];
      }
    }
  }

  // Whether `me` may place on `id`: they see more of their stacks than its
  // height, and, with `restrict`, at least as many as the opponent sees.
  legal(id, me, restrict) {
    const f = this.cnt[id * 4 + me];
    return f > this.height[id] && (!restrict || f >= this.cnt[id * 4 + 3 - me]);
  }

  // Place a stack of `me` on `id` (assumed legal): its height is the number
  // of `me`'s stacks in sight.
  place(id, me) {
    this.set(id, me, this.cnt[id * 4 + me]);
  }

  // Who holds each cell now: the stack's color, or for an empty cell the
  // player who sees more stacks of theirs (0 for a tie); a neutral stack
  // counts for nobody. -> [red cells, white cells]
  counts() {
    const { color, cnt } = this;
    let red = 0, white = 0;
    for (let id = 0; id < this.geo.size; id++) {
      const c = color[id];
      if (c === RED) red++;
      else if (c === WHITE) white++;
      else if (c === EMPTY) {
        const r = cnt[id * 4 + RED], w = cnt[id * 4 + WHITE];
        if (r > w) red++;
        else if (w > r) white++;
      }
    }
    return [red, white];
  }

  // The owner of each cell by counts(): 1, 2, or 0.
  owners() {
    const { color, cnt } = this;
    const out = new Uint8Array(this.geo.size);
    for (let id = 0; id < out.length; id++) {
      const c = color[id];
      if (c === RED || c === WHITE) out[id] = c;
      else if (c === EMPTY) {
        const r = cnt[id * 4 + RED], w = cnt[id * 4 + WHITE];
        out[id] = r > w ? RED : w > r ? WHITE : 0;
      }
    }
    return out;
  }
}

// ---- settled cells ----------------------------------------------------------

// The test for a settled board (atariBot's "secure points"). For player
// `me`: on a copy of the position, the opponent places on every cell they
// can that is not their own, over and over while `me` passes, then
// reinforces each of their stacks once; then `me` places on every cell they
// can. Placements in the test are only where the placer sees at least as
// many stacks as the other player. The cells `me` then holds are settled
// for `me`. -> Uint8Array, 1 where settled for `me`
function securedBy(p, me, scratch) {
  const q = scratch.copyFrom(p);
  const op = 3 - me, n = p.geo.size;
  const sweep = (who) => {
    for (let progress = true; progress;) {
      progress = false;
      for (let id = 0; id < n; id++) {
        if (q.color[id] !== who && q.legal(id, who, true)) {
          q.place(id, who);
          progress = true;
        }
      }
    }
  };
  sweep(op);
  for (let id = 0; id < n; id++) if (q.color[id] === op && q.legal(id, op, false)) q.place(id, op);
  sweep(me);
  const out = new Uint8Array(n);
  for (let id = 0; id < n; id++) out[id] = q.color[id] === me ? 1 : 0;
  return out;
}

// If every cell is settled for exactly one player, the owner of each cell
// (1 or 2); otherwise null. An empty cell no stack sees can never be
// filled, so it is checked first, which settles most early positions fast.
export function settledOwners(p, scratch = new Position(p.geo)) {
  const n = p.geo.size;
  for (let id = 0; id < n; id++) {
    if (p.color[id] === EMPTY && !p.cnt[id * 4 + RED] && !p.cnt[id * 4 + WHITE]) return null;
  }
  const red = securedBy(p, RED, scratch);
  const white = securedBy(p, WHITE, scratch);
  const out = new Uint8Array(n);
  for (let id = 0; id < n; id++) {
    if (red[id] === white[id]) return null;
    out[id] = red[id] ? RED : WHITE;
  }
  return out;
}
