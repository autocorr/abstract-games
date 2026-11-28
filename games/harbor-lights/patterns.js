// Ways of colouring the cells of a hex-hex board with the three side
// colours. Pure: no DOM.
//
// Every pattern returns an array mapping cell id -> colour (0-2), where side
// d (see hex.js) has colour d % 3. Patterns depend only on the board, so the
// seeded ones give the same colouring every time.

import { seededRng, shuffle } from "../../common/rng.js";

export const PATTERNS = [
  { value: "checkered", label: "Checkered" },
  { value: "rosettes", label: "Rosettes" },
  { value: "rings", label: "Rings" },
  { value: "stripes", label: "Stripes" },
  { value: "wedges", label: "Wedges" },
  { value: "offset-wedges", label: "Wedges, half offset" },
  { value: "full-offset-wedges", label: "Wedges, fully offset" },
  { value: "patches", label: "Patches 1" },
  { value: "patches2", label: "Patches 2" },
  { value: "patches3", label: "Patches 3" },
  { value: "scattered", label: "Scattered 1" },
  { value: "scattered2", label: "Scattered 2" },
  { value: "scattered3", label: "Scattered 3" },
];

const mod3 = (n) => ((n % 3) + 3) % 3;
const hexDist = ({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));

// Seven-cell rosettes (a cell and its six neighbours) tile the plane, their
// centres forming a coarser hex lattice spanned by u = (2, 1) and v = (-1, 3)
// (axial), whose neighbours are +-u, +-v and +-(u - v). (3q + r) mod 7 is 0 at
// the centres and differs for each of the six neighbour steps, which finds a
// cell's centre; the centres are then 3-coloured as the cells are.
const ROSETTE_STEP = { 3: [1, 0], 2: [1, -1], 6: [0, -1], 4: [-1, 0], 5: [-1, 1], 1: [0, 1] };
function rosette({ q, r }) {
  const k = (((3 * q + r) % 7) + 7) % 7;
  const [dq, dr] = ROSETTE_STEP[k] || [0, 0];
  const cq = q - dq, cr = r - dr;
  const a = (3 * cq + cr) / 7, b = (2 * cr - cq) / 7;
  return mod3(a - b);
}

// Six wedges by bearing from the centre (anticlockwise from east, y up),
// each a half-open range of 60 degrees starting at `from`, so a boundary ray
// goes to the wedge anticlockwise of it. Wedge k takes colour k % 3.
// From 0, wedge d covers side d and takes its colour; from -30, wedge k is
// centred on corner k and covers half of side k - 1 and half of side k, so
// each side meets its own colour along only half its length. From 60, wedge
// k covers side k + 1 in the colour of side k, so a side meets its own
// colour only at a corner.
const wedge = (from) => (cell) => {
  if (!cell.coord.q && !cell.coord.r) return 0;
  const deg = (Math.atan2(-cell.y, cell.x) * 180) / Math.PI - from + 720 + 1e-6;
  return Math.floor(deg / 60) % 6 % 3;
};

// Blobs grown from evenly coloured seeds, one cell at a time from a random
// colour's frontier, the smallest colour first, so the colours end up
// about equal in size.
function patches(board, rng) {
  const n = board.size;
  const color = new Int8Array(n).fill(-1);
  const seeds = shuffle(board.cells.map((c) => c.id), rng).slice(0, Math.max(3, Math.round(n / 9)));
  const count = [0, 0, 0];
  const frontier = [[], [], []];
  seeds.forEach((id, i) => { color[id] = i % 3; count[i % 3]++; frontier[i % 3].push(id); });
  let left = n - seeds.length;
  while (left) {
    const order = [0, 1, 2].sort((a, b) => count[a] - count[b] || rng() - 0.5);
    let grown = false;
    for (const k of order) {
      const f = frontier[k];
      while (f.length) {
        const i = Math.floor(rng() * f.length);
        const open = board.neighbours[f[i]].filter((m) => color[m] < 0);
        if (!open.length) { f[i] = f[f.length - 1]; f.pop(); continue; }
        const m = open[Math.floor(rng() * open.length)];
        color[m] = k; count[k]++; f.push(m); left--;
        grown = true;
        break;
      }
      if (grown) break;
    }
  }
  return Array.from(color);
}

// Seeds for the seeded patterns; variant n of a pattern (its value ends in n,
// else 1) uses the nth.
const SEEDS = [17, 4241, 90001];

export function makePattern(board, pattern) {
  const variant = /\d$/.test(pattern) ? Number(pattern.slice(-1)) : 1;
  const rng = seededRng(board.side * 7919 + SEEDS[variant - 1]);
  switch (pattern.replace(/\d$/, "")) {
    case "checkered": return board.cells.map((c) => c.tags.tri);
    case "rosettes": return board.cells.map((c) => rosette(c.coord));
    case "rings": return board.cells.map((c) => hexDist(c.coord) % 3);
    case "stripes": return board.cells.map((c) => mod3(c.coord.r));
    case "wedges": return board.cells.map(wedge(0));
    case "offset-wedges": return board.cells.map(wedge(-30));
    case "full-offset-wedges": return board.cells.map(wedge(60));
    case "patches": return patches(board, rng);
    case "scattered": return shuffle(board.cells.map((_, i) => i % 3), rng);
    default: throw new Error(`unknown pattern ${pattern}`);
  }
}
