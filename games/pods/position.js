// Pods: the rules on plain arrays, for the game and its AI. Pure: no DOM.
//
// cells[id] is 0 (empty), 1 (Black) or 2 (White); neighbours is the
// board's adjacency lists.

// How many stones of player p are next to a space.
function count(neighbours, cells, id, p) {
  let own = 0;
  for (const j of neighbours[id]) if (cells[j] === p) own++;
  return own;
}

// Player p may place on an empty space with more of p's stones next to it
// than of the opponent's.
export function canPlace(neighbours, cells, id, p) {
  if (cells[id]) return false;
  let lead = 0;
  for (const j of neighbours[id]) if (cells[j]) lead += cells[j] === p ? 1 : -1;
  return lead > 0;
}

export function placements(neighbours, cells, p) {
  const out = [];
  for (let id = 0; id < cells.length; id++) if (canPlace(neighbours, cells, id, p)) out.push(id);
  return out;
}

// Whether a stone of p, already lifted off `cells`, may dive from a to its
// empty neighbor b: some stone is next to both, and at b the opponent's stones
// don't outnumber p's, the diver included.
function canDive(neighbours, cells, a, b, p) {
  let lead = 1, shared = false;
  for (const j of neighbours[b]) {
    if (!cells[j]) continue;
    lead += cells[j] === p ? 1 : -1;
    if (!shared && neighbours[a].includes(j)) shared = true;
  }
  return shared && lead >= 0;
}

// The spaces the stone on `from` can migrate to, as a Map from each to the
// space before it on a shortest path. `cells` is unchanged on return.
export function migrations(neighbours, cells, from) {
  const p = cells[from], before = new Map([[from, -1]]), queue = [from];
  cells[from] = 0;
  for (let k = 0; k < queue.length; k++) {
    const a = queue[k];
    for (const b of neighbours[a]) {
      if (cells[b] || before.has(b) || !canDive(neighbours, cells, a, b, p)) continue;
      before.set(b, a);
      queue.push(b);
    }
  }
  cells[from] = p;
  before.delete(from);
  return before;
}

// The path of a migration, both ends included, or null if there is none.
export function migrationPath(neighbours, cells, from, to) {
  const before = migrations(neighbours, cells, from);
  if (!before.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(before.get(path[0]));
  return path;
}

// The spaces p's stones stand on or could ever enter if the opponent's stones
// stayed where they are, as a Uint8Array of flags. It grows p's stones over
// every space they can enter, keeping those already there, which can only
// overstate p's reach: a space left out is out of p's reach for certain.
export function reach(neighbours, cells, p) {
  const own = cells.slice(), queue = [];
  const q = 3 - p;
  const enters = (id) => {
    const n = count(neighbours, own, id, p);
    if (!n) return false;
    const enemies = count(neighbours, own, id, q);
    if (n > enemies) return true;
    if (n < enemies) return false;
    // Level: only by a dive from a neighboring stone (counted in n), around a
    // stone next to both.
    return neighbours[id].some((a) => own[a] === p && neighbours[a].some((j) => own[j] && neighbours[id].includes(j)));
  };
  for (let id = 0; id < own.length; id++) if (!own[id]) queue.push(id);
  while (queue.length) {
    const id = queue.pop();
    if (own[id] || !enters(id)) continue;
    own[id] = p;
    // A new stone can also be the one a dive two spaces away goes around, but
    // that dive's ends are both its neighbors.
    for (const j of neighbours[id]) if (!own[j]) queue.push(j);
  }
  const out = new Uint8Array(own.length);
  for (let id = 0; id < own.length; id++) if (own[id] === p) out[id] = 1;
  return out;
}

// Each player's territory: their stones and the spaces the opponent can never
// enter. -> { 1: flags, 2: flags, counts: [Black's, White's] }
export function territories(neighbours, cells) {
  const out = { counts: [0, 0] };
  for (const p of [1, 2]) {
    const mine = reach(neighbours, cells, 3 - p);
    for (let id = 0; id < mine.length; id++) {
      mine[id] ^= 1;
      out.counts[p - 1] += mine[id];
    }
    out[p] = mine;
  }
  return out;
}
