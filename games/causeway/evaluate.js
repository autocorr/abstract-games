// Causeway's evaluation for the AI: the chance that Black wins, judged from
// the position alone. Pure: no DOM.
//
// Each term is a count for the side that has just moved less the same count
// for the other side. Its weight is a quadratic in the share of the board
// still filled: early on hardly anything tells who will win, and late on the
// lead in stones, and who can take the locked ones, tells nearly all. The
// weights are logistic fits to the results of self-play on 60 cells.

const BLACK = 1;

// The terms, each a lead in:
//   inChain  stones joined to a chain
//   loose    stones that are not
//   locked   stones every chain needs
//   attacks  enemy stones on chains, next to a spare stone
//   targets  locked ones among those
//   chain    stones on the shortest chains
//   edge     joined stones on the board's edge
//   centre   joined stones two steps or more from it
//   menders  spare stones a step from a cell beside a locked stone
//   moved    having just moved
// One set of weights for each reach of the step after a capture (see game.js).
// Where stones move freely, one off the chains is worth far more.
const WEIGHTS = {   // 1, t, t^2 (t: stones left / cells)
  step: [
    /* inChain */ [2.024, -4.237, 2.604],
    /* loose   */ [-0.166, 1.785, -1.530],
    /* locked  */ [0.948, -3.558, 3.124],
    /* attacks */ [0.802, -2.256, 1.517],
    /* targets */ [-0.609, 0.859, 0.163],
    /* chain   */ [0.093, 0.122, -0.267],
    /* edge    */ [0.301, -0.791, 0.449],
    /* centre  */ [0.314, -0.784, 0.641],
    /* menders */ [1.242, -2.694, 1.194],
    /* moved   */ [-0.080, -1.438, 1.428],
  ],
  double: [
    /* inChain */ [1.706, -2.925, 2.108],
    /* loose   */ [0.001, 2.069, -1.648],
    /* locked  */ [0.805, -3.185, 3.040],
    /* attacks */ [0.564, -1.609, 1.100],
    /* targets */ [-0.459, -0.128, 1.550],
    /* chain   */ [-0.389, 1.168, -0.835],
    /* edge    */ [-0.038, 0.302, -0.319],
    /* centre  */ [0.247, -0.495, 0.374],
    /* menders */ [2.053, -6.301, 4.896],
    /* moved   */ [-0.250, -1.176, 1.005],
  ],
  line: [
    /* inChain */ [1.866, -4.011, 2.627],
    /* loose   */ [1.458, -2.632, 1.498],
    /* locked  */ [0.863, -4.210, 4.409],
    /* attacks */ [0.448, -1.393, 1.010],
    /* targets */ [-0.436, 0.151, 0.879],
    /* chain   */ [-0.545, 1.393, -0.893],
    /* edge    */ [0.451, -1.241, 0.748],
    /* centre  */ [0.527, -1.187, 0.669],
    /* menders */ [1.051, -3.338, 2.630],
    /* moved   */ [-0.164, -0.736, 0.774],
  ],
  path: [
    /* inChain */ [4.591, -6.779, 2.689],
    /* loose   */ [7.309, -14.493, 8.012],
    /* locked  */ [-1.527, 2.518, -0.305],
    /* attacks */ [-0.535, 1.731, -1.347],
    /* targets */ [-0.145, -0.269, 0.704],
    /* chain   */ [-0.328, 0.376, -0.026],
    /* edge    */ [0.127, -0.441, 0.270],
    /* centre  */ [0.225, -0.649, 0.389],
    /* menders */ [0.436, -1.939, 1.867],
    /* moved   */ [0.651, -5.387, 4.706],
  ],
};

const NEEDS_NS = 1, NEEDS_WE = 2;

// Per board: which sides and zone each cell is in, and scratch space.
const layouts = new WeakMap();
function layoutOf(board) {
  let l = layouts.get(board);
  if (l) return l;
  const { size } = board;
  const mask = (ids) => Uint8Array.from({ length: size }, (_, id) => (ids.has(id) ? 1 : 0));
  const spans = board.spans.map(([a, b]) => ({ starts: [...a], isGoal: mask(b) }));
  const edge = mask(new Set(board.spans.flat().flatMap((side) => [...side])));
  // The middle: two steps or more from every edge cell.
  const steps = new Int8Array(size).fill(-1);
  const queue = [];
  edge.forEach((e, id) => { if (e) { steps[id] = 0; queue.push(id); } });
  for (const id of queue) for (const m of board.neighbours[id]) if (steps[m] < 0) { steps[m] = steps[id] + 1; queue.push(m); }
  l = {
    spans, edge,
    centre: Uint8Array.from(steps, (d) => (d > 1 ? 1 : 0)),
    layer: new Int16Array(size), from: new Int16Array(size), queue: new Int16Array(size), stack: new Int16Array(size),
    at: new Int16Array(size), seen: new Uint8Array(size), needed: new Uint8Array(size), on: new Uint8Array(size),
    joined: new Uint8Array(size), group: new Int16Array(size),
  };
  layouts.set(board, l);
  return l;
}

// One pair of sides: marks in `needed` (with `bit`) the stones that every
// chain joining them needs, and returns the lead in stones on the shortest
// such chains of player p; or null if no chain joins them.
function survey(board, cells, l, { starts, isGoal }, bit, p) {
  const { neighbours } = board, { layer, from, queue, stack, at, seen, needed, on } = l;
  // Breadth first from one side; the first goal reached ends a shortest chain.
  layer.fill(-1);
  let tail = 0, goal = -1;
  for (const id of starts) if (cells[id]) { layer[id] = 0; from[id] = -1; queue[tail++] = id; }
  for (let i = 0; i < tail; i++) {
    const id = queue[i];
    if (isGoal[id]) { goal = id; break; }
    for (const n of neighbours[id]) if (cells[n] && layer[n] < 0) { layer[n] = layer[id] + 1; from[n] = id; queue[tail++] = n; }
  }
  if (goal < 0) return null;
  const last = layer[goal];

  // The stones on any shortest chain: back through the layers.
  let lead = 0;
  on.fill(0);
  for (let i = tail - 1; i >= 0; i--) {
    const id = queue[i];
    if (layer[id] > last) continue;
    let is = layer[id] === last && isGoal[id];
    if (!is && layer[id] < last) for (const n of neighbours[id]) if (on[n] && layer[n] === layer[id] + 1) { is = 1; break; }
    if (is) { on[id] = 1; lead += cells[id] === p ? 1 : -1; }
  }

  // Walk one shortest chain from its start. `far` is the furthest place along
  // it reached so far by a detour; a stone no detour has passed is needed.
  at.fill(-1);
  for (let id = goal; id >= 0; id = from[id]) at[id] = layer[id];
  seen.fill(0);
  let far = 0, top = 0;
  const visit = (id) => {
    if (at[id] >= 0) { if (at[id] > far) far = at[id]; }
    else if (!seen[id]) { seen[id] = 1; stack[top++] = id; }
  };
  const detour = () => {
    while (top) {
      const id = stack[--top];
      if (isGoal[id]) far = last + 1;
      for (const n of neighbours[id]) if (cells[n]) visit(n);
    }
  };
  for (const id of starts) if (cells[id]) visit(id);
  detour();
  // The chain's stones in order, reusing the queue.
  for (let id = goal; id >= 0; id = from[id]) queue[layer[id]] = id;
  for (let i = 0; i <= last; i++) {
    const id = queue[i];
    if (far <= i) needed[id] |= bit;
    if (isGoal[id]) far = last + 1;
    for (const n of neighbours[id]) if (cells[n]) visit(n);
    detour();
  }
  return lead;
}

// Marks l.needed with 3 for each stone that cannot leave; returns player p's
// lead in stones on the shortest chains, over both directions.
function surveyAll(board, cells, l, p) {
  l.needed.fill(0);
  let lead = 0;
  [NEEDS_NS, NEEDS_WE].forEach((bit, i) => {
    const v = survey(board, cells, l, l.spans[i], bit, p);
    // No chain this way: only the other way counts.
    if (v === null) for (let id = 0; id < cells.length; id++) l.needed[id] |= bit;
    else lead += v;
  });
  return lead;
}

// The ids of the stones that every chain needs.
export function lockedStones(board, cells) {
  const l = layoutOf(board);
  surveyAll(board, cells, l, BLACK);
  return [...cells.keys()].filter((id) => cells[id] && l.needed[id] === 3);
}

// Marks l.joined with 1 for each stone whose group joins two opposite sides.
function markJoined(board, cells, l) {
  const { joined, group } = l, { spans, neighbours } = board;
  const seen = l.seen.fill(0);
  joined.fill(0);
  for (const [side] of spans) for (const start of side) {
    if (!cells[start] || seen[start]) continue;
    let size = 0;
    seen[start] = 1;
    group[size++] = start;
    for (let i = 0; i < size; i++) for (const n of neighbours[group[i]]) if (cells[n] && !seen[n]) { seen[n] = 1; group[size++] = n; }
    const touches = (side) => { for (let i = 0; i < size; i++) if (side.has(group[i])) return true; return false; };
    if (spans.some(([a, b]) => touches(a) && touches(b))) for (let i = 0; i < size; i++) joined[group[i]] = 1;
  }
}

// The chance that Black wins an unfinished game, `moved` having just ended a turn.
export function blackChance(board, cells, moved, reach) {
  const weights = WEIGHTS[reach];
  const l = layoutOf(board), { needed, edge, centre, joined } = l, { neighbours } = board;
  const chain = surveyAll(board, cells, l, moved);
  markJoined(board, cells, l);
  let left = 0, on = 0, loose = 0, locked = 0, attacks = 0, targets = 0, edges = 0, middle = 0, menders = 0;
  for (let id = 0; id < cells.length; id++) {
    const v = cells[id];
    if (!v) continue;
    const sign = v === moved ? 1 : -1, isLocked = needed[id] === 3;
    left++;
    if (!isLocked && neighbours[id].some((e) => !cells[e] && neighbours[e].some((n) => cells[n] && needed[n] === 3))) menders += sign;
    if (!joined[id]) { loose += sign; continue; }
    on += sign;
    if (isLocked) locked += sign;
    if (edge[id]) edges += sign;
    if (centre[id]) middle += sign;
    for (const n of neighbours[id]) {
      if (cells[n] && cells[n] !== v && needed[n] !== 3) {   // a spare enemy stone can take this one
        attacks -= sign;
        if (isLocked) targets -= sign;
        break;
      }
    }
  }
  const t = left / cells.length;
  const z = [on, loose, locked, attacks, targets, chain, edges, middle, menders, 1]
    .reduce((sum, x, i) => sum + x * (weights[i][0] + t * (weights[i][1] + t * weights[i][2])), 0);
  const p = 1 / (1 + Math.exp(-z));
  return moved === BLACK ? p : 1 - p;
}
