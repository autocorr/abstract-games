// Causeway's evaluation for the AI: the chance that Black wins, judged from
// the position alone. Pure: no DOM.
//
// Each term is a count for the side that has just moved less the same count
// for the other side. Its weight is a quadratic in the share of the board
// still filled: early on hardly anything tells who will win, and late on the
// lead in stones, and who can take the locked ones, tells nearly all. On the
// 60-cell board a small network adds a correction (networks.js). The weights
// are logistic fits to the results and searches of self-play on 60 cells, one
// set for each reach of the step after a capture (see game.js).

import { HIDDEN, NETWORKS } from "./networks.js";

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
//   nearby   locked enemy stones a spare stone could step next to
//   inHand   stones on no chain with another beside them to capture
//   moved    having just moved
const WEIGHTS = {   // 1, t, t^2 (t: stones left / cells)
  1: [
    /* inChain */ [2.3436, -5.4330, 3.7614],
    /* loose   */ [-0.1623, 1.3514, -0.8672],
    /* locked  */ [1.7079, -6.2236, 5.5846],
    /* attacks */ [1.0482, -2.8757, 1.8968],
    /* targets */ [-1.3084, 3.1707, -1.6418],
    /* chain   */ [-0.0430, 0.4273, -0.4350],
    /* edge    */ [0.1632, -0.3436, 0.1202],
    /* centre  */ [0.2516, -0.5442, 0.3450],
    /* menders */ [0.8548, -1.8870, 0.9276],
    /* nearby  */ [0.7209, -1.8346, 1.0758],
    /* inHand  */ [0.5864, -1.4233, 0.8544],
    /* moved   */ [0.1198, -2.3902, 2.0857],
  ],
  2: [
    /* inChain */ [1.7200, -3.4552, 2.6174],
    /* loose   */ [-0.1188, 1.8381, -1.2143],
    /* locked  */ [1.4444, -6.3665, 6.5904],
    /* attacks */ [0.6121, -1.7987, 1.2487],
    /* targets */ [-0.2921, -0.7878, 2.2205],
    /* chain   */ [-0.2629, 0.9011, -0.7001],
    /* edge    */ [0.1152, -0.2098, 0.0345],
    /* centre  */ [0.2888, -0.6621, 0.4478],
    /* menders */ [2.8951, -9.6683, 8.0880],
    /* nearby  */ [0.4862, -2.4793, 2.8534],
    /* inHand  */ [1.6833, -5.3739, 4.1869],
    /* moved   */ [-0.2025, -1.2360, 1.1082],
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
    // The board mirrored in a diagonal, which swaps the colors' rows: White's view for the network.
    mirror: Int16Array.from(board.cells, (c) => board.cells.findIndex((d) => d.x === c.y + 1 && d.y === c.x - 1)),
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
// lead in stones on the shortest chains, over both directions, or null if no
// chain stands.
function surveyAll(board, cells, l, p) {
  l.needed.fill(0);
  let lead = 0, stands = false;
  [NEEDS_NS, NEEDS_WE].forEach((bit, i) => {
    const v = survey(board, cells, l, l.spans[i], bit, p);
    // No chain this way: only the other way counts.
    if (v === null) for (let id = 0; id < cells.length; id++) l.needed[id] |= bit;
    else { lead += v; stands = true; }
  });
  return stands ? lead : null;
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

// The networks' inputs, decoded when first used.
const inputs = {};
function inputsOf(reach) {
  return inputs[reach] ||= Int8Array.from(atob(NETWORKS[reach].inputs), (ch) => ch.charCodeAt(0));
}

const sums = new Float64Array(HIDDEN);
function correction(board, cells, l, moved, reach) {
  const { bias, out } = NETWORKS[reach], rows = inputsOf(reach), { size } = board;
  sums.set(bias);
  for (let id = 0; id < size; id++) {
    const v = cells[id];
    if (!v) continue;
    const row = (v === moved ? 0 : size) + (moved === BLACK ? id : l.mirror[id]);
    for (let h = 0, at = row * HIDDEN; h < HIDDEN; h++) sums[h] += rows[at + h];
    if (l.needed[id] === 3) for (let h = 0, at = (row + 2 * size) * HIDDEN; h < HIDDEN; h++) sums[h] += rows[at + h];
  }
  let z = 0;
  for (let h = 0; h < HIDDEN; h++) if (sums[h] > 0) z += sums[h] * out[h];
  return z;
}

// The chance that Black wins an unfinished game, `moved` having just ended a
// turn; null if no chain stands.
export function blackChance(board, cells, moved, reach) {
  const l = layoutOf(board), { needed, edge, centre, joined } = l, { neighbours } = board;
  const chain = surveyAll(board, cells, l, moved);
  if (chain === null) return null;
  markJoined(board, cells, l);
  let left = 0, on = 0, loose = 0, locked = 0, attacks = 0, targets = 0, edges = 0, middle = 0, menders = 0, nearby = 0, inHand = 0;
  for (let id = 0; id < cells.length; id++) {
    const v = cells[id];
    if (!v) continue;
    const sign = v === moved ? 1 : -1, isLocked = needed[id] === 3, around = neighbours[id];
    left++;
    let attacked = false, neighbour = false, mends = false, near = false;
    for (const n of around) {
      if (cells[n]) {
        neighbour = true;
        if (cells[n] !== v && needed[n] !== 3) attacked = true;   // a spare enemy stone can take this one
      } else {
        for (const m of neighbours[n]) {
          if (!cells[m]) continue;
          if (needed[m] === 3) mends = true;
          else if (cells[m] !== v) near = true;
        }
      }
    }
    if (mends && !isLocked) menders += sign;
    if (!joined[id]) {
      loose += sign;
      if (neighbour) inHand += sign;
      continue;
    }
    on += sign;
    if (isLocked) locked += sign;
    if (edge[id]) edges += sign;
    if (centre[id]) middle += sign;
    if (attacked) attacks -= sign;
    if (attacked && isLocked) targets -= sign;
    if (near && isLocked && !attacked) nearby -= sign;
  }
  const t = left / cells.length, weights = WEIGHTS[reach];
  let z = board.size === 60 ? correction(board, cells, l, moved, reach) : 0;
  [on, loose, locked, attacks, targets, chain, edges, middle, menders, nearby, inHand, 1]
    .forEach((x, i) => { const [a, b, c] = weights[i]; z += x * (a + t * (b + t * c)); });
  const p = 1 / (1 + Math.exp(-z));
  return moved === BLACK ? p : 1 - p;
}
