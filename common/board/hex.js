// Hexagonal grids: rhombus boards (as in Hex), hex-hex boards (a hexagon of
// hexagons) and triangles (as in Y). Cells are pointy-topped. Pure: no DOM.
//
// Cells have axial coord { q, r }; r grows downwards and q to the right.
// Tags:
//   tri:   0-2, the regular 3-colouring in which no two neighbours match
//   edges: the board sides the cell lies on (corners lie on two)
//          rhombus: "N" (r = 0), "S" (r = n-1), "W" (q = 0), "E" (q = n-1)
//          hex-hex: side index d (0-5) between directions d and d+1
//          triangle: "W" (left), "E" (right), "S" (bottom)
//   name:  "a1"-style: column letter from q, row number from r (top row 1);
//          on a triangle the letter counts from the row's left end
//
// The board also gets dirs/at/step (see graph.js). dirs are the 6 neighbour
// steps going round from east, so opposite(board, d) = (d + 3) % 6:
//   0 E, 1 NE, 2 NW, 3 W, 4 SW, 5 SE

import { makeBoard, attachGrid, rotatePoint, gridName } from "./graph.js";

export const DIRS6 = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const SQRT3 = Math.sqrt(3);

function hexCell(q, r, tags) {
  const x = SQRT3 * (q + r / 2), y = 1.5 * r;
  const poly = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 30);
    poly.push([x + Math.cos(a), y + Math.sin(a)]);
  }
  return { x, y, poly, coord: { q, r }, tags: { tri: (((q - r) % 3) + 3) % 3, ...tags } };
}

// `rotate` (degrees, clockwise on screen) turns the drawing only; coords,
// directions and tags are unchanged.
function finish(specs, rotate = 0) {
  if (rotate) {
    for (const spec of specs) {
      [spec.x, spec.y] = rotatePoint([spec.x, spec.y], rotate);
      spec.poly = spec.poly.map((p) => rotatePoint(p, rotate));
    }
  }
  const board = makeBoard(specs);
  board.rotate = rotate;
  return attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
}

// n x n rhombus, as used by Hex. With rotate = -30 the long diagonal (between
// the acute corners) is horizontal, so the board is drawn as a diamond.
export function rhombusBoard(n, { rotate = 0 } = {}) {
  const specs = [];
  for (let r = 0; r < n; r++) {
    for (let q = 0; q < n; q++) {
      const edges = [];
      if (r === 0) edges.push("N");
      if (r === n - 1) edges.push("S");
      if (q === 0) edges.push("W");
      if (q === n - 1) edges.push("E");
      specs.push(hexCell(q, r, { edges, name: gridName(q, r) }));
    }
  }
  const board = finish(specs, rotate);
  board.shape = "rhombus";
  board.n = n;
  return board;
}

// Hexagon with `side` cells along each edge (side 1 is a single cell).
export function hexHexBoard(side, { rotate = 0 } = {}) {
  const m = side - 1;
  const inside = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= m;
  const specs = [];
  for (let r = -m; r <= m; r++) {
    for (let q = -m; q <= m; q++) {
      if (!inside(q, r)) continue;
      const off = DIRS6.map(([dq, dr]) => !inside(q + dq, r + dr));
      const edges = [];
      for (let d = 0; d < 6; d++) if (off[d] && off[(d + 1) % 6]) edges.push(d);
      specs.push(hexCell(q, r, { edges, name: gridName(q + m, r + m) }));
    }
  }
  const board = finish(specs, rotate);
  board.shape = "hexhex";
  board.side = side;
  return board;
}

// Triangle with `n` cells along each side, apex up: row r (from 0 at the
// top) has r + 1 cells. A cell j places from the left of row r has axial
// coord { q: j - r, r }, so the rows are centred. coord.d holds its distances
// in rows from the three sides: [W, E, S] = [j, r - j, n - 1 - r], which
// always sum to n - 1.
export function triangleBoard(n, { rotate = 0 } = {}) {
  const specs = [];
  for (let r = 0; r < n; r++) {
    for (let j = 0; j <= r; j++) {
      const d = [j, r - j, n - 1 - r];
      const edges = ["W", "E", "S"].filter((_, k) => d[k] === 0);
      const spec = hexCell(j - r, r, { edges, name: gridName(j, r) });
      spec.coord.d = d;
      specs.push(spec);
    }
  }
  const board = finish(specs, rotate);
  board.shape = "triangle";
  board.n = n;
  return board;
}

// Outer edges of a rhombus board grouped by side, for drawing each player's
// goal edges: { N: [[[x1, y1], [x2, y2]], ...], S, W, E }. A corner cell's
// edges are split between its two sides by the direction they face.
export function rhombusSides(board) {
  // Direction indices (see DIRS6) facing out of each side.
  const facing = { N: [1, 2], S: [4, 5], E: [0, 1], W: [3, 4] };
  const out = { N: [], S: [], W: [], E: [] };
  for (const c of board.cells) {
    for (let k = 0; k < 6; k++) {
      const a = c.poly[k], b = c.poly[(k + 1) % 6];
      const angle = Math.atan2((a[1] + b[1]) / 2 - c.y, (a[0] + b[0]) / 2 - c.x) - (board.rotate * Math.PI) / 180;
      const d = ((Math.round(-angle / (Math.PI / 3)) % 6) + 6) % 6;
      if (board.step(c.id, d) >= 0) continue;   // shared with a neighbour
      for (const side of c.tags.edges) if (facing[side].includes(d)) out[side].push([a, b]);
    }
  }
  return out;
}

// A frame around a rhombus board, as on a Hex board: a band along each side
// out to a straight line `margin` (in multiples of board.unit) past the
// outermost cell corners, filling the notches of the zigzag edge, with
// neighbouring sides meeting on the board's diagonals. Each side is a
// triangle from its two outer corners to the centre, meant to be drawn under
// the cells, which hide all but the band. -> { N: [[x, y] x 3], S, W, E }
export function rhombusFrame(board, margin) {
  const cx = board.cells.reduce((s, c) => s + c.x, 0) / board.size;
  const cy = board.cells.reduce((s, c) => s + c.y, 0) / board.size;
  const geo = {};
  for (const [side, segs] of Object.entries(rhombusSides(board))) {
    // The side's direction joins its two farthest-apart corners; n faces out.
    const pts = segs.flat();
    let a = pts[0], b = pts[0], best = 0;
    for (const p of pts) for (const q of pts) {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d > best) { best = d; a = p; b = q; }
    }
    let n = [(a[1] - b[1]) / best, (b[0] - a[0]) / best];
    if (((a[0] + b[0]) / 2 - cx) * n[0] + ((a[1] + b[1]) / 2 - cy) * n[1] < 0) n = [-n[0], -n[1]];
    const reach = Math.max(...pts.map((p) => p[0] * n[0] + p[1] * n[1])) + margin * board.unit;
    geo[side] = { n, reach };
  }
  // The point on both sides' outer lines.
  const corner = (s, t) => {
    const A = geo[s], B = geo[t];
    const det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
    return [(A.reach * B.n[1] - B.reach * A.n[1]) / det, (A.n[0] * B.reach - B.n[0] * A.reach) / det];
  };
  const NW = corner("N", "W"), NE = corner("N", "E"), SW = corner("S", "W"), SE = corner("S", "E");
  const mid = [(NW[0] + SE[0]) / 2, (NW[1] + SE[1]) / 2];
  return { N: [NW, NE, mid], E: [NE, SE, mid], S: [SE, SW, mid], W: [SW, NW, mid] };
}

// A frame around a hex-hex board: a band along each side out to a straight
// line `margin` (in multiples of board.unit) past the outermost cell corners.
// Side d (as in tags.edges) runs between the corner cells in directions d and
// d + 1 from the centre. Each side is a triangle from its two outer corners to
// the centre, meant to be drawn under the cells, which hide all but the band.
// -> [[[x, y] x 3] x 6], indexed by side.
export function hexHexFrame(board, margin) {
  const m = board.side - 1;
  const corner = DIRS6.map(([dq, dr]) => board.cells[board.at(m * dq, m * dr)]);
  const centre = board.cells[board.at(0, 0)];
  const pts = board.cells.flatMap((c) => c.poly);
  const lines = DIRS6.map((_, d) => {
    const a = corner[d], b = corner[(d + 1) % 6];
    let n = [(a.x + b.x) / 2 - centre.x, (a.y + b.y) / 2 - centre.y];
    const len = Math.hypot(n[0], n[1]) || 1;
    n = [n[0] / len, n[1] / len];
    const reach = Math.max(...pts.map((p) => (p[0] - centre.x) * n[0] + (p[1] - centre.y) * n[1])) + margin * board.unit;
    return { n, reach };
  });
  // Where the outer lines of sides s and t meet.
  const meet = (s, t) => {
    const A = lines[s], B = lines[t];
    const det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
    return [centre.x + (A.reach * B.n[1] - B.reach * A.n[1]) / det, centre.y + (A.n[0] * B.reach - B.n[0] * A.reach) / det];
  };
  return DIRS6.map((_, d) => [meet((d + 5) % 6, d), meet(d, (d + 1) % 6), [centre.x, centre.y]]);
}
