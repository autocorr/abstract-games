// Honeycomb points boards: stones go on the corners of pointy-topped
// hexagons (Projection, Rosette). Pure: no DOM.
//
// Points are adjacent along the hexagons' edges, so each has three
// neighbours (two on the edge of the board). Seen another way, the points
// are the triangles of a triangular grid with edge adjacency (the hexagons'
// centres are the triangles' corners), and those triangles are the cells:
// invisible click targets. The board is drawn in the "points" style: the
// hexagons' edges as grid lines (board.lines) over a surface, board.frame,
// the hexagons' outline pushed out by a margin.
//
// Hexagons have circumradius 1, so neighbouring points are 1 apart. A
// point is a hexagon's top corner when its y is 1.5 r - 1 (2y = 1 mod 3),
// and a bottom corner when it is 1.5 r + 1 (2y = 2 mod 3).
//
// Ids run in reading order (top row first, left to right). Names: a column
// letter for each distinct x and a row number for each distinct y, rows
// counted from the bottom.
//
// The board also carries:
//   hexes:      per hexagon, its six corner ids, clockwise from the top
//   hexesOf:    per point, the indices in `hexes` of the hexagons it is a corner of
//   steps[id]:  the three unit steps [dx, dy] from the point toward its
//               neighbours (on the board or not)
//   pointAt(x, y): the id of the point at (x, y), or -1

import { makeBoard, extendView, pointKey, gridName } from "./graph.js";

const SQRT3 = Math.sqrt(3);
const unit = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
// From a hexagon's top corner, the neighbours lie up, down-right and
// down-left; from a bottom corner, down, up-right and up-left. (y is down.)
const DIRS = { top: [-90, 30, 150].map(unit), bottom: [90, -30, 210].map(unit) };
const kind = (y) => ((((Math.round(2 * y) % 3) + 3) % 3) === 1 ? "top" : "bottom");

// The centre of the pointy-topped hexagon at axial (q, r).
export const hexCentre = (q, r) => ({ x: SQRT3 * (q + r / 2), y: 1.5 * r });

// Centres of a hexagon of hexagons with `side` hexagons along each edge.
export function hexHexCentres(side) {
  const m = side - 1, out = [];
  for (let r = -m; r <= m; r++) {
    for (let q = -m; q <= m; q++) if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= m) out.push(hexCentre(q, r));
  }
  return out;
}

// Corners of a hexagon, clockwise from the top.
export const hexCorners = ({ x, y }) => [-90, -30, 30, 90, 150, 210].map((a) => {
  const [dx, dy] = unit(a);
  return [x + dx, y + dy];
});

// The surface under the points: the hexagons' outline pushed out by `m`,
// with rounded convex corners and mitred reflex ones.
function frameOutline(hexes, m) {
  const edges = new Map();   // edge key -> [a, b, hexes...]
  for (const h of hexes) {
    const cs = hexCorners(h);
    for (let k = 0; k < 6; k++) {
      const a = cs[k], b = cs[(k + 1) % 6];
      const ka = pointKey(a), kb = pointKey(b), key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
      if (edges.has(key)) edges.get(key).push(h); else edges.set(key, [a, b, h]);
    }
  }
  // Outer edges (of one hexagon), each from a to b clockwise round its
  // hexagon, and so clockwise round the board.
  const from = new Map();
  for (const e of edges.values()) if (e.length === 3) from.set(pointKey(e[0]), e);
  const loop = [];
  const start = from.values().next().value;
  for (let e = start; ; ) {
    loop.push(e);
    e = from.get(pointKey(e[1]));
    if (e === start) break;
  }
  const normal = ([a, b, h]) => {
    const mx = (a[0] + b[0]) / 2 - h.x, my = (a[1] + b[1]) / 2 - h.y, l = Math.hypot(mx, my);
    return [mx / l, my / l];
  };
  const out = [];
  loop.forEach((e, i) => {
    const f = loop[(i + 1) % loop.length], [px, py] = e[1];
    const n1 = normal(e), n2 = normal(f);
    if (e[2] === f[2]) {   // a convex corner: an arc about it
      const a1 = Math.atan2(n1[1], n1[0]), a2 = Math.atan2(n2[1], n2[0]);
      let da = a2 - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      for (let s = 0; s <= 6; s++) out.push([px + m * Math.cos(a1 + (da * s) / 6), py + m * Math.sin(a1 + (da * s) / 6)]);
    } else {               // a reflex corner: the mitre point
      const k = m / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
      out.push([px + k * (n1[0] + n2[0]), py + k * (n1[1] + n2[1])]);
    }
  });
  return out;
}

// The board of the corners of `hexes` (centres, as from hexCentre), with a
// surface reaching `margin` past the outer points.
export function honeycombBoard(hexes, { margin = 0.6 } = {}) {
  const seen = new Map(), raw = [];
  for (const h of hexes) {
    for (const p of hexCorners(h)) {
      const k = pointKey(p);
      if (!seen.has(k)) { seen.set(k, raw.length); raw.push(p); }
    }
  }
  raw.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const at = new Map(raw.map((p, id) => [pointKey(p), id]));
  const pointAt = (x, y) => at.get(pointKey([x, y])) ?? -1;
  const centres = new Set(hexes.map((h) => pointKey([h.x, h.y])));

  const xs = [...new Set(raw.map(([x]) => Math.round((2 * x) / SQRT3)))].sort((a, b) => a - b);
  const ys = [...new Set(raw.map(([, y]) => Math.round(2 * y)))].sort((a, b) => b - a);

  const specs = raw.map(([x, y]) => {
    const dirs = DIRS[kind(y)];
    // The cell: the triangle of the three hexagon centres round the point,
    // with centres off the board pulled halfway in so cells stay on the frame.
    const poly = dirs.map(([dx, dy]) => (centres.has(pointKey([x - dx, y - dy])) ? [x - dx, y - dy] : [x - dx / 2, y - dy / 2]));
    const col = xs.indexOf(Math.round((2 * x) / SQRT3)), row = ys.indexOf(Math.round(2 * y));
    return { x, y, poly, coord: { col, row }, tags: { name: gridName(col, row) } };
  });
  const neighbours = specs.map(({ x, y }) =>
    DIRS[kind(y)].map(([dx, dy]) => pointAt(x + dx, y + dy)).filter((n) => n >= 0).sort((a, b) => a - b));
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  board.style = "points";
  board.pointAt = pointAt;
  board.steps = specs.map(({ y }) => DIRS[kind(y)]);
  board.hexes = hexes.map((h) => hexCorners(h).map(([x, y]) => pointAt(x, y)));
  board.hexesOf = specs.map(() => []);
  board.hexes.forEach((ids, k) => { for (const id of ids) board.hexesOf[id].push(k); });

  // Grid lines: the hexagons' edges.
  board.lines = [];
  board.cells.forEach((c) => {
    for (const n of board.neighbours[c.id]) if (n > c.id) board.lines.push([c.x, c.y, board.cells[n].x, board.cells[n].y]);
  });
  board.frame = frameOutline(hexes, margin);
  return extendView(board, board.frame);
}
