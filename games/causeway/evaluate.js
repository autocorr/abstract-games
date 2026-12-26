// Causeway's evaluation for the AI: the chance that Black wins, judged from
// the position alone. Pure: no DOM.
//
// Each term is a count for the side that has just moved less the same count
// for the other side. Its weight is a quadratic in the share of the board
// still filled: early on hardly anything tells who will win, and late on the
// lead in stones, and who can take the locked ones, tells nearly all. The
// weights are a logistic fit to the results of self-play on all four sizes.

const BLACK = 1;

//               1        t        t^2      (t: stones left / cells)
const WEIGHTS = [
  /* stones  */ [1.298, -2.911, 1.732],     // stones on the board
  /* locked  */ [1.958, -5.692, 4.576],     // stones every chain needs
  /* attacks */ [1.179, -3.661, 2.581],     // enemy stones next to a spare stone
  /* targets */ [3.902, -10.417, 8.166],    // locked ones among those
  /* chain   */ [0.761, -1.870, 1.258],     // stones on the shortest chains
  /* edge    */ [0.491, -1.151, 0.713],     // stones on the board's edge
  /* centre  */ [-0.030, 0.311, -0.224],    // stones in the middle of the board
  /* moved   */ [0.151, -1.524, 1.228],     // having just moved
];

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
  // The middle: more than n / 2 steps from every edge cell.
  const n = board.spans[0][0].size, steps = new Int8Array(size).fill(-1);
  const queue = [];
  edge.forEach((e, id) => { if (e) { steps[id] = 0; queue.push(id); } });
  for (const id of queue) for (const m of board.neighbours[id]) if (steps[m] < 0) { steps[m] = steps[id] + 1; queue.push(m); }
  l = {
    spans, edge,
    centre: Uint8Array.from(steps, (d) => (d > n >> 1 ? 1 : 0)),
    layer: new Int16Array(size), from: new Int16Array(size), queue: new Int16Array(size), stack: new Int16Array(size),
    at: new Int16Array(size), seen: new Uint8Array(size), needed: new Uint8Array(size), on: new Uint8Array(size),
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

// The ids of the stones that cannot leave.
export function lockedStones(board, cells) {
  const l = layoutOf(board);
  surveyAll(board, cells, l, BLACK);
  return [...cells.keys()].filter((id) => cells[id] && l.needed[id] === 3);
}

// The chance that Black wins an unfinished game, `moved` having just moved.
export function blackChance(board, cells, moved) {
  const l = layoutOf(board), { needed, edge, centre } = l, { neighbours } = board;
  const chain = surveyAll(board, cells, l, moved);
  let left = 0, stones = 0, locked = 0, attacks = 0, targets = 0, edges = 0, middle = 0;
  for (let id = 0; id < cells.length; id++) {
    const v = cells[id];
    if (!v) continue;
    const sign = v === moved ? 1 : -1, isLocked = needed[id] === 3;
    left++;
    stones += sign;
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
  const w = ([a, b, c]) => a + t * (b + t * c);
  const z = stones * w(WEIGHTS[0]) + locked * w(WEIGHTS[1]) + attacks * w(WEIGHTS[2]) + targets * w(WEIGHTS[3])
    + chain * w(WEIGHTS[4]) + edges * w(WEIGHTS[5]) + middle * w(WEIGHTS[6]) + w(WEIGHTS[7]);
  const p = 1 / (1 + Math.exp(-z));
  return moved === BLACK ? p : 1 - p;
}
