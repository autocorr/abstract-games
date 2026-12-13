// Rhombus tilings of the regular decagon with 5-fold rotational symmetry.
// Pure: no DOM.
//
// A decagon of side k, its sides unit steps in the ten directions z^m
// (z = e^(i pi/5)), is tiled by 10 k^2 unit rhombi: 5 k^2 thick ones (72 and
// 108 degree corners: edge directions two or three steps apart) and 5 k^2
// thin ones (36 and 144 degrees: one or four steps apart). k = 2, 3, 4 give
// boards of 40, 90 and 160 cells.
//
// Points are exact: integer coordinates in the basis 1, z, z^2, z^3 of
// Z[z] (z^4 = -1 + z - z^2 + z^3), centred on the decagon's centre. The
// tiles meet edge to edge, so each vertex has ten 36-degree sectors, each
// filled by exactly one tile corner (or lying outside the decagon).
//
// The search fills the lowest vertex (then leftmost) that is partly filled:
// its first empty sector counterclockwise after a filled one is bounded by
// a full edge, so the tile that fills it has a corner there and an edge
// along that direction; it spans t = 1..4 sectors. Each tile is placed with
// its four turns by 72 degrees about the centre, so every tiling found is
// 5-fold symmetric (the centre is then a vertex of five thick or ten thin
// rhombi). The choices t, in order, are the tiling's code: replaying them
// rebuilds it without any search.

const mulZ = ([a0, a1, a2, a3]) => [-a3, a0 + a3, a1 - a3, a2 + a3];
// The complex conjugate (a mirror across the horizontal axis):
// conj(z) = 1 - z + z^2 - z^3, conj(z^2) = -z^3, conj(z^3) = -z^2.
const conj = ([a0, a1, a2, a3]) => [a0 + a1, -a1, a1 - a3, -a1 - a2];
const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2], p[3] + q[3]];
const key = (p) => p.join(",");

const DIR = [[1, 0, 0, 0]];
for (let m = 1; m < 10; m++) DIR.push(mulZ(DIR[m - 1]));
const ZF = [0, 1, 2, 3].map((j) => [Math.cos((j * Math.PI) / 5), Math.sin((j * Math.PI) / 5)]);

// A point's position in the plane (y up).
export function toXY(p) {
  let x = 0, y = 0;
  for (let j = 0; j < 4; j++) { x += p[j] * ZF[j][0]; y += p[j] * ZF[j][1]; }
  return [x, y];
}

const FULL = 0x3ff;
const span = (from, n) => {
  let x = 0;
  for (let i = 0; i < n; i++) x |= 1 << ((from + i) % 10);
  return x;
};
// Sectors filled at the four corners of the rhombus with edges z^m, z^(m+t).
const cornerMasks = (m, t) => [span(m, t), span(m + t, 5 - t), span(m + 5, t), span(m + t + 5, 5 - t)];
function corners(p, m, t) {
  const a = DIR[m], b = DIR[(m + t) % 10];
  return [p, add(p, a), add(add(p, a), b), add(p, b)];
}

// Separating-axis test: whether two convex polygons overlap with positive area.
function overlap(A, B) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
      const nx = ay - by, ny = bx - ax;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (const [x, y] of A) { const d = nx * x + ny * y; if (d < amin) amin = d; if (d > amax) amax = d; }
      for (const [x, y] of B) { const d = nx * x + ny * y; if (d < bmin) bmin = d; if (d > bmax) bmax = d; }
      if (amax <= bmin + 1e-7 || bmax <= amin + 1e-7) return false;
    }
  }
  return true;
}

// The search state for a decagon of side k.
class Tiler {
  constructor(k) {
    this.k = k;
    this.sectors = new Map();   // vertex key -> mask of filled sectors
    this.points = new Map();    // vertex key -> point
    this.tiles = [];            // { corners, t, poly }
    this.code = [];
    // Walk the boundary counterclockwise from its lower left corner,
    // -k (z + z^3); a vertex's sectors from the outgoing step round to the
    // incoming one (reversed) are inside.
    const walk = [];
    let p = [0, -k, 0, -k];
    for (let m = 0; m < 10; m++) for (let i = 0; i < k; i++) { walk.push({ p, m }); p = add(p, DIR[m]); }
    walk.forEach(({ p, m }, i) => {
      const mIn = walk[(i + walk.length - 1) % walk.length].m;
      let mask = FULL;
      for (let s = m; s !== (mIn + 5) % 10; s = (s + 1) % 10) mask &= ~(1 << s);
      this.sectors.set(key(p), mask);
      this.points.set(key(p), p);
    });
    this.outline = [];
    p = [0, -k, 0, -k];
    for (let m = 0; m < 10; m++) { this.outline.push(toXY(p)); p = add(p, DIR[m].map((v) => v * k)); }
  }

  inside([x, y]) {
    const o = this.outline;
    for (let i = 0; i < 10; i++) {
      const [ax, ay] = o[i], [bx, by] = o[(i + 1) % 10];
      if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < -1e-7) return false;
    }
    return true;
  }

  // The next vertex and direction to fill, or null when the tiling is done.
  next() {
    let best = null, bx = 0, by = Infinity;
    for (const [k, mask] of this.sectors) {
      if (mask === FULL) continue;
      const [x, y] = toXY(this.points.get(k));
      if (y < by - 1e-9 || (y < by + 1e-9 && x < bx)) { best = k; bx = x; by = y; }
    }
    if (best === null) return null;
    const mask = this.sectors.get(best);
    for (let i = 0; i < 10; i++) {
      if ((mask >> i) & 1 && !((mask >> ((i + 1) % 10)) & 1)) {
        return { p: this.points.get(best), m: (i + 1) % 10, mask };
      }
    }
    throw new Error("no filled sector at a frontier vertex");
  }

  // Place the rhombus at (p, m, t) and its four turns; false (and nothing
  // changed) if they do not fit. check: test overlaps (a replay skips it).
  place(p, m, t, check = true) {
    const undo = [];
    const added = [];
    let q = p, mm = m;
    for (let r = 0; r < 5; r++, q = mulZ(mulZ(q)), mm = (mm + 2) % 10) {
      const cs = corners(q, mm, t), ms = cornerMasks(mm, t), poly = cs.map(toXY);
      let ok = !check || poly.every((pt) => this.inside(pt));
      for (let i = 0; ok && i < 4; i++) if ((this.sectors.get(key(cs[i])) ?? 0) & ms[i]) ok = false;
      if (ok && check) {
        for (const T of this.tiles) {
          if (Math.hypot(T.poly[0][0] - poly[0][0], T.poly[0][1] - poly[0][1]) < 2.1 && overlap(T.poly, poly)) { ok = false; break; }
        }
      }
      if (!ok) { this.undo([undo, added.length]); return null; }
      for (let i = 0; i < 4; i++) {
        const k = key(cs[i]);
        undo.push([k, this.sectors.get(k)]);
        this.sectors.set(k, (this.sectors.get(k) ?? 0) | ms[i]);
        this.points.set(k, cs[i]);
      }
      const T = { corners: cs, t, poly };
      this.tiles.push(T);
      added.push(T);
    }
    this.code.push(t);
    return [undo, added.length];
  }

  undo([changes, n]) {
    for (let i = changes.length - 1; i >= 0; i--) {
      const [k, v] = changes[i];
      if (v === undefined) this.sectors.delete(k);
      else this.sectors.set(k, v);
    }
    this.tiles.length -= n;
    if (n === 5) this.code.pop();
  }
}

// Every way to fill the next sector: t = 1..4 sectors, while they are empty.
function choices(mask, m) {
  const out = [];
  for (let t = 1; t <= 4 && !((mask >> ((m + t - 1) % 10)) & 1); t++) out.push(t);
  return out;
}

// Visit every 5-fold symmetric tiling of the decagon of side k (as a Tiler,
// whose code and tiles are complete), in the order given by `order` (a
// function shuffling the choices at each step; default ascending). Stops
// when visit returns true.
export function searchTilings(k, visit, order = (ts) => ts) {
  const tiler = new Tiler(k);
  const rec = () => {
    const n = tiler.next();
    if (!n) return visit(tiler);
    for (const t of order(choices(n.mask, n.m))) {
      const u = tiler.place(n.p, n.m, t);
      if (!u) continue;
      if (rec()) return true;
      tiler.undo(u);
    }
    return false;
  };
  rec();
}

// Rebuild a tiling from its code (a string of digits 1-4).
export function replayTiling(k, code) {
  const tiler = new Tiler(k);
  for (const c of code) {
    const n = tiler.next();
    if (!n || !tiler.place(n.p, n.m, +c, false)) throw new Error(`bad decagon code ${code}`);
  }
  if (tiler.next()) throw new Error(`incomplete decagon code ${code}`);
  return tiler;
}

// The tiles' corners under each of the decagon's 20 symmetries (turns by 36
// degrees, with and without a mirror), as sorted strings.
function images(tiles) {
  const out = [];
  for (const f of [false, true]) {
    for (let r = 0; r < 10; r++) {
      const map = (p) => {
        let x = f ? conj(p) : p;
        for (let i = 0; i < r; i++) x = mulZ(x);
        return key(x);
      };
      out.push(tiles.map((T) => T.corners.map(map).sort().join(";")).sort().join("|"));
    }
  }
  return out;
}

// The tiling's canonical form (equal for tilings that differ only by a turn
// or a mirror), and its symmetry: "D10" (all 20 symmetries), "D5" (mirror
// symmetric) or "C5" (turns by 72 degrees only).
export function classify(tiles) {
  const imgs = images(tiles);
  const id = imgs[0];
  const canonical = imgs.reduce((a, b) => (b < a ? b : a));
  const sym = imgs[1] === id ? "D10" : imgs.slice(10).includes(id) ? "D5" : "C5";
  return { canonical, sym };
}

// The rhombi as plane polygons (y down, for SVG), each with its type.
export function tilingCells(tiler) {
  return tiler.tiles.map((T) => ({
    poly: T.poly.map(([x, y]) => [x, -y]),
    thick: T.t === 2 || T.t === 3,
  }));
}
