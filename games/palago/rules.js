// The tiles of Palago as a graph. Pure: no DOM.
//
// Every tile has white and blue corners in turn, so any two tiles side by side
// match, and the corners where three hexes meet are points of one color. A
// tile can be turned three ways: its two *tips* (circles) lie at opposite
// corners, o and o + 3, one of each color, and its two *straights* each join
// the other two corners of their color. So a tile links two of the three
// white points round it, and two of the three blue ones, and a group of a
// color is a set of linked points. A group is closed, a *creature*, when every
// hex round its points has a tile, and it wins if it has a straight, i.e. a
// link. A group's *freedoms* are the empty hexes round its points.
//
// Corners are numbered as in common/board/hex.js: 0 upper right, then clockwise
// (1 lower right, 2 bottom, ..., 5 top). Even corners are white.

export const WHITE = 1, BLUE = 2;
export const TILES = 48;
export const TURNS = 3;   // the ways to turn a tile

// The directions (DIRS6 in hex.js) of the two hexes beside corner k, and which
// corner of theirs it is.
const AROUND = [[0, 4, 1, 2], [0, 3, 5, 5], [5, 4, 4, 0], [4, 5, 3, 1], [3, 0, 2, 2], [2, 1, 1, 3]];

// The corner that corner k is linked to on a tile turned by o, or -1 for a tip.
const LINK = [0, 1, 2].map((o) => [0, 1, 2, 3, 4, 5].map((k) => {
  if (k % 3 === o) return -1;
  const tip = (k - o) % 2 === 0 ? o : o + 3;
  return (k % 2 ? 9 : 6) - tip - k;
}));

// The points of a board of hexes:
//   near[6c + d]:   the hex beside hex c in direction d, or -1
//   point[6c + k]:  the point at corner k of hex c
//   hexes[3p + i], corner[3p + i]: the three hexes round point p (-1: off the
//                   board), and which corner of each p is
//   blue[p]:        1 for a blue point
export function geometry(board) {
  const size = board.size;
  const near = new Int32Array(6 * size), point = new Int32Array(6 * size).fill(-1);
  for (let c = 0; c < size; c++) for (let d = 0; d < 6; d++) near[6 * c + d] = board.step(c, d);
  const hexes = [], corner = [], blue = [];
  for (let c = 0; c < size; c++) {
    for (let k = 0; k < 6; k++) {
      if (point[6 * c + k] >= 0) continue;
      const p = blue.length, [d1, k1, d2, k2] = AROUND[k];
      blue.push(k % 2);
      for (const [hex, at] of [[c, k], [near[6 * c + d1], k1], [near[6 * c + d2], k2]]) {
        hexes.push(hex);
        corner.push(at);
        if (hex >= 0) point[6 * hex + at] = p;
      }
    }
  }
  return { size, near, point, hexes: Int32Array.from(hexes), corner: Int8Array.from(corner), blue: Uint8Array.from(blue), points: blue.length };
}

const MAX_GROUPS = 8 * TILES;   // a tile makes at most 4 groups, with room to spare

// Tiles on the plane with their groups, kept up as tiles are placed and taken
// back (last first). Each point that touches a tile has a group; `alive`
// groups are those of the position now, the others were merged into later ones
// and come back when the tile that did so is taken back.
export class Position {
  constructor(g) {
    this.g = g;
    this.tile = new Int8Array(g.size);         // 0, or how the tile is turned plus 1
    this.placed = new Int32Array(TILES);
    this.count = 0;
    this.group = new Int32Array(g.points);     // by point; 0: none
    this.groups = 1;                           // the next group's number
    this.alive = new Uint8Array(MAX_GROUPS);
    this.blue = new Uint8Array(MAX_GROUPS);
    this.links = new Int16Array(MAX_GROUPS);   // straights
    this.freedoms = new Int16Array(MAX_GROUPS);
    this.first = new Int32Array(MAX_GROUPS);   // two of its freedoms (-1: none)
    this.second = new Int32Array(MAX_GROUPS);
    this.seen = new Int32Array(g.size);        // hexes counted for group number `stamp`
    this.stamp = 0;
    this.stack = new Int32Array(4 * TILES);
    // What each tile changed: points and their groups before, and the counts.
    this.log = new Int32Array(1 << 16);
    this.logged = 0;
    this.marks = [];
  }

  clear() {
    while (this.count) this.takeBack();
  }

  // Put a tile on empty hex c, turned by o. Returns the colors with a creature
  // completed by it, as bits (WHITE | BLUE).
  place(c, o) {
    const { g, group, alive } = this, { point } = g;
    this.marks.push(this.logged, this.groups);
    this.tile[c] = o + 1;
    this.placed[this.count++] = c;
    const from = this.groups;
    for (let k = 0; k < 6; k++) alive[group[point[6 * c + k]]] = 0;
    let done = 0;
    for (let k = 0; k < 6; k++) {
      const p = point[6 * c + k];
      if (group[p] < from) done |= this.flood(p);
    }
    return done;
  }

  takeBack() {
    const { g, group, alive, log, marks } = this, c = this.placed[--this.count];
    const groups = marks.pop(), logged = marks.pop();
    while (this.logged > logged) { this.logged -= 2; group[log[this.logged]] = log[this.logged + 1]; }
    this.groups = groups;
    this.tile[c] = 0;
    for (let k = 0; k < 6; k++) { const n = group[g.point[6 * c + k]]; if (n) alive[n] = 1; }
  }

  // Give point p's group, all it is linked to, a new number.
  flood(p) {
    const { g, tile, group, log, stack, seen } = this, n = this.groups++, stamp = ++this.stamp;
    let top = 0, ends = 0, free = 0, first = -1, second = -1;
    const join = (q) => { log[this.logged++] = q; log[this.logged++] = group[q]; group[q] = n; stack[top++] = q; };
    join(p);
    while (top) {
      const q = stack[--top];
      for (let i = 3 * q; i < 3 * q + 3; i++) {
        const c = g.hexes[i];
        if (c >= 0 && tile[c]) {
          const k = LINK[tile[c] - 1][g.corner[i]];
          if (k < 0) continue;
          ends++;
          const r = g.point[6 * c + k];
          if (group[r] !== n) join(r);
        } else if (c < 0) {
          free++;   // the edge of the board never closes
        } else if (seen[c] !== stamp) {
          seen[c] = stamp;
          free++;
          if (first < 0) first = c; else if (second < 0) second = c;
        }
      }
    }
    this.alive[n] = 1;
    this.blue[n] = g.blue[p];
    this.links[n] = ends / 2;
    this.freedoms[n] = free;
    this.first[n] = first;
    this.second[n] = second;
    return !free && ends ? (g.blue[p] ? BLUE : WHITE) : 0;
  }

  // The empty hexes beside a tile (every hex, for the first tile: just `start`).
  frontier(start) {
    if (!this.count) return [start];
    const { g, tile, seen } = this, stamp = ++this.stamp, out = [];
    for (let i = 0; i < this.count; i++) {
      for (let j = 6 * this.placed[i]; j < 6 * this.placed[i] + 6; j++) {
        const c = g.near[j];
        if (c >= 0 && !tile[c] && seen[c] !== stamp) { seen[c] = stamp; out.push(c); }
      }
    }
    return out;
  }

  // Straights in the color's largest group.
  largest(player) {
    let best = 0;
    for (let n = 1; n < this.groups; n++) {
      if (this.alive[n] && this.blue[n] === player - 1 && this.links[n] > best) best = this.links[n];
    }
    return best;
  }

  // The points of the color's creatures, by point: 1.
  creatures(player) {
    const out = new Set();
    for (let p = 0; p < this.g.points; p++) {
      const n = this.group[p];
      if (n && this.blue[n] === player - 1 && !this.freedoms[n] && this.links[n]) out.add(p);
    }
    return out;
  }
}

// The winner when a tile of `mover` completes creatures of the colors `done`
// (as Position.place returns them): both at once lose for the mover.
export const winnerOf = (done, mover) => (done === (WHITE | BLUE) ? 3 - mover : done);

// What the tiles running out means: the winner, or 0 for a draw.
export function runOut(position, rule) {
  if (rule !== "largest") return 0;
  const w = position.largest(WHITE), b = position.largest(BLUE);
  return w > b ? WHITE : b > w ? BLUE : 0;
}
