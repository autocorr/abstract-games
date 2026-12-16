// Fast playouts for Rosette. Pure: no DOM.
//
// Groups are kept incrementally, as Go programs keep them: each stone points
// at its group's head (`head`), the stones of a group form a circular list
// (`next`), and the head holds the group's size, pseudo-liberties (`plibs`:
// stone-to-vacant-point adjacencies, counted once per pair, which are zero
// exactly when the group has no liberty) and whether it holds a rosette
// (rosettes are permanent, as such a group is never captured).
//
// Policy: random placements, skipping suicides and never filling a point
// whose neighbours are all the mover's stones (an eye); a simple ko rule
// stands in for superko. In reply to a move that leaves enemy stones in
// atari, the playout usually takes them. A player passes with no other
// move; the playout stops after two passes or a cap on its length, and the
// caller scores it. `owners` records who first played each point (RAVE).

const CAPTURE_REPLY = 0.9;

// Per-board scratch arrays, reused by every playout on the board.
function scratch(board) {
  if (!board.playout) {
    const n = board.size;
    board.playout = {
      head: new Int32Array(n), next: new Int32Array(n), size: new Int32Array(n),
      plibs: new Int32Array(n), rosette: new Uint8Array(n),
      empty: new Int32Array(n), where: new Int32Array(n),
      libSeen: new Int32Array(n), stamp: 0,
    };
  }
  return board.playout;
}

// Play from s (mutating s.cells and s.turn) until two passes in a row, or
// `cap` plies; returns { owners, turn } where turn is who would move next.
export function randomFill(s, rng, cap) {
  const { board, cells } = s;
  const nbrs = board.neighbours, hexes = board.hexes, hexesOf = board.hexesOf;
  const n = cells.length;
  const w = scratch(board);
  const { head, next, size, plibs, rosette, empty, where, libSeen } = w;
  const owners = cells.slice();

  // Vacant points, as a list with positions for O(1) removal.
  let ne = 0;
  const addEmpty = (id) => { where[id] = ne; empty[ne++] = id; };
  const removeEmpty = (id) => {
    const i = where[id], last = empty[--ne];
    empty[i] = last; where[last] = i;
  };

  const completes = (t, p) => {
    for (const k of hexesOf[t]) {
      let all = true;
      for (const c of hexes[k]) if (cells[c] !== p) { all = false; break; }
      if (all) return true;
    }
    return false;
  };

  // Build the groups of the starting position.
  for (let id = 0; id < n; id++) head[id] = -1;
  for (let id = 0; id < n; id++) {
    if (!cells[id]) { addEmpty(id); continue; }
    if (head[id] >= 0) continue;
    const p = cells[id];
    head[id] = id; next[id] = id;
    let count = 1, libs = 0, ros = 0;
    const stack = [id];
    let tail = id;
    while (stack.length) {
      const c = stack.pop();
      if (!ros && completes(c, p)) ros = 1;
      for (const m of nbrs[c]) {
        if (!cells[m]) libs++;
        else if (cells[m] === p && head[m] < 0) {
          head[m] = id;
          next[m] = next[tail]; next[tail] = m; tail = m;
          count++;
          stack.push(m);
        }
      }
    }
    size[id] = count; plibs[id] = libs; rosette[id] = ros;
  }

  const removeGroup = (g) => {
    let c = g;
    do { cells[c] = 0; c = next[c]; } while (c !== g);
    c = g;
    do {
      const nx = next[c];
      head[c] = -1;
      addEmpty(c);
      for (const m of nbrs[c]) if (cells[m]) plibs[head[m]]++;
      c = nx;
    } while (c !== g);
  };

  const merge = (a, b) => {   // b's stones join a
    let c = b;
    do { head[c] = a; c = next[c]; } while (c !== b);
    const na = next[a];
    next[a] = next[b]; next[b] = na;
    size[a] += size[b]; plibs[a] += plibs[b];
    if (rosette[b]) rosette[a] = 1;
  };

  // Place p at t; returns the stones taken and the single stone taken.
  let single = -1;
  const place = (t, p) => {
    const q = 3 - p;
    cells[t] = p;
    removeEmpty(t);
    if (!owners[t]) owners[t] = p;
    head[t] = t; next[t] = t; size[t] = 1; plibs[t] = 0; rosette[t] = 0;
    for (const m of nbrs[t]) {
      if (!cells[m]) plibs[t]++;
      else plibs[head[m]]--;
    }
    let g = t;
    for (const m of nbrs[t]) {
      if (cells[m] !== p || head[m] === g) continue;
      const h = head[m];
      if (size[h] >= size[g]) { merge(h, g); g = h; } else merge(g, h);
    }
    if (!rosette[g] && completes(t, p)) rosette[g] = 1;
    let taken = 0;
    single = -1;
    for (const m of nbrs[t]) {
      if (cells[m] !== q) continue;
      const h = head[m];
      if (plibs[h] || rosette[h]) continue;
      taken += size[h];
      single = h;
      removeGroup(h);
    }
    return taken;
  };

  // Is t a legal non-eye point for p?
  const ok = (t, p, ko) => {
    if (t === ko) return false;
    let own = 0, count = 0;
    for (const m of nbrs[t]) {
      count++;
      if (!cells[m]) return true;
      if (cells[m] === p) own++;
    }
    if (own === count) return false;   // an eye
    // Captures an enemy group whose only liberty pairs are with t?
    for (const m of nbrs[t]) {
      if (cells[m] === p) continue;
      const h = head[m];
      if (rosette[h]) continue;
      let pairs = 0;
      for (const k of nbrs[t]) if (cells[k] && head[k] === h) pairs++;
      if (plibs[h] === pairs) return true;
    }
    // A liberty left for the joined group, or a rosette?
    for (const m of nbrs[t]) {
      if (cells[m] !== p) continue;
      const h = head[m];
      if (rosette[h]) return true;
      let pairs = 0;
      for (const k of nbrs[t]) if (cells[k] && head[k] === h) pairs++;
      if (plibs[h] > pairs) return true;
    }
    cells[t] = p;
    const r = completes(t, p);
    cells[t] = 0;
    return r;
  };

  // The one liberty of the enemy group at m, if it has exactly one.
  const atariLiberty = (h) => {
    if (plibs[h] > 6) return -1;
    const st = ++w.stamp;
    let lib = -1, c = h;
    do {
      for (const m of nbrs[c]) {
        if (cells[m] || libSeen[m] === st) continue;
        libSeen[m] = st;
        if (lib >= 0) return -1;
        lib = m;
      }
      c = next[c];
    } while (c !== h);
    return lib;
  };

  let passes = s.passes, ko = -1, last = s.last ? s.last.placed : -1, turn = s.turn;
  for (let ply = 0; ply < cap && passes < 2; ply++) {
    const p = turn, q = 3 - p;
    let t = -1;
    if (last >= 0 && cells[last] === q && rng() < CAPTURE_REPLY) {
      for (const m of [last, ...nbrs[last]]) {
        if (cells[m] !== q || rosette[head[m]]) continue;
        const lib = atariLiberty(head[m]);
        if (lib >= 0 && ok(lib, p, ko)) { t = lib; break; }
      }
    }
    for (let k = ne; t < 0 && k > 0; k--) {
      const i = Math.floor(rng() * k);
      const c = empty[i];
      if (ok(c, p, ko)) t = c;
      else {   // move it past the candidates still to try
        const d = empty[k - 1];
        empty[i] = d; where[d] = i;
        empty[k - 1] = c; where[c] = k - 1;
      }
    }
    if (t < 0) { passes++; ko = -1; last = -1; }
    else {
      const taken = place(t, p);
      // A lone stone that took a lone stone and has that point as its one liberty: ko.
      ko = taken === 1 && size[head[t]] === 1 && plibs[head[t]] === 1 ? single : -1;
      passes = 0;
      last = t;
    }
    turn = q;
  }
  s.turn = turn;
  return owners;
}
