// The Polypods board: points of the snub square grid, where each point is
// a corner of three triangles and two squares. Pure: no DOM.
//
// The grid is a square grid with every column shifted up or down and every
// row left or right in turn, so that alternate squares lean one way and the
// rest become pairs of triangles. Points one edge apart are neighbors: five
// for a point inside the board. A size n board has n columns and n rows, less
// the corners that would have only two neighbors: with n even two opposite
// ones, as on the designer's sheet (8 x 8 less A8 and H1). An odd n would
// lose three and be lopsided, so the game doesn't offer it.
//
// Drawn in the "points" style: board.lines, over board.frame (the outline
// pushed out by a margin). The cells are the grid's dual, pentagons round the
// points, and serve as click targets. The board also carries:
//   triangles:   the corners of each triangle, for tinting
//   adjacent:    adjacent[a * size + b] is 1 if a and b are neighbors

import { makeBoard, extendView, offsetOutline, gridName } from "../../common/board/graph.js";

const LONG = Math.cos(Math.PI / 12), SHORT = Math.sin(Math.PI / 12);
const FRAME_MARGIN = 0.75;
const STEPS = [-1, 0, 1].flatMap((dc) => [-1, 0, 1].map((dr) => [dc, dr])).filter(([dc, dr]) => dc || dr);

const odd = (k) => k & 1;
// The point in a column and a row, rows counted from the top.
const pointOf = (c, r) => [LONG * c + SHORT * odd(r), LONG * r + SHORT * odd(c)];
const near = ([ax, ay], [bx, by]) => Math.abs(Math.hypot(ax - bx, ay - by) - 1) < 1e-6;
const mean = (points) => [0, 1].map((k) => points.reduce((a, p) => a + p[k], 0) / points.length);

// The five neighbors [c, r] of a point on the endless grid, in angular order.
function around(c, r) {
  const p = pointOf(c, r), angle = ([x, y]) => Math.atan2(y - p[1], x - p[0]);
  return STEPS.map(([dc, dr]) => [c + dc, r + dr])
    .filter((q) => near(p, pointOf(...q)))
    .sort((a, b) => angle(pointOf(...a)) - angle(pointOf(...b)));
}

// The pentagon round a point: the centers of its triangles and squares.
function pentagon(c, r) {
  const p = pointOf(c, r), ns = around(c, r).map((q) => pointOf(...q));
  return ns.map((a, k) => {
    const b = ns[(k + 1) % ns.length];
    return near(a, b) ? mean([p, a, b]) : mean([a, b]);
  });
}

export function snubBoard(n) {
  const inside = ([c, r]) => c >= 0 && r >= 0 && c < n && r < n;
  const spots = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (around(c, r).filter(inside).length > 2) spots.push([c, r]);
  }
  const ids = new Map(spots.map((q, id) => [q.join(), id]));
  const neighbours = spots.map((q) =>
    around(...q).map((o) => ids.get(o.join())).filter((id) => id !== undefined).sort((a, b) => a - b));
  const board = makeBoard(spots.map(([c, r]) => {
    const [x, y] = pointOf(c, r), row = n - 1 - r;
    return { x, y, poly: pentagon(c, r), coord: { col: c, row }, tags: { name: gridName(c, row) } };
  }), { neighbours, pad: 0.05 });
  board.style = "points";

  board.adjacent = new Uint8Array(board.size * board.size);
  board.lines = [];
  board.triangles = [];
  const at = (id) => [board.cells[id].x, board.cells[id].y];
  neighbours.forEach((ns, a) => {
    for (const b of ns) {
      board.adjacent[a * board.size + b] = 1;
      if (b < a) continue;
      board.lines.push([...at(a), ...at(b)]);
      for (const c of ns) if (c > b && neighbours[b].includes(c)) board.triangles.push([a, b, c].map(at));
    }
  });
  board.rim = rim(board);
  board.frame = offsetOutline(board.rim.map(at), FRAME_MARGIN);
  return extendView(board, board.frame);
}

// The points round the edge of the board, in order: from the leftmost point,
// always the next line round from the one just taken.
function rim({ cells, neighbours }) {
  const start = cells.reduce((a, c) => (c.x < a.x ? c : a)).id, out = [];
  let id = start, back = Math.PI;   // the direction of the point before
  do {
    out.push(id);
    let best = -1, least = Infinity, angle = 0;
    for (const n of neighbours[id]) {
      const a = Math.atan2(cells[n].y - cells[id].y, cells[n].x - cells[id].x);
      let turn = (a - back) % (2 * Math.PI);
      while (turn < 1e-9) turn += 2 * Math.PI;
      if (turn < least) { least = turn; best = n; angle = a; }
    }
    id = best;
    back = angle + Math.PI;
  } while (id !== start);
  return out;
}
