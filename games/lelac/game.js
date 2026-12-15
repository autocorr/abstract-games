// Lelac: Mike Zapawa's dice-driven relative of the mancalas (2020). Pure:
// no DOM.
//
// Ten pits in a ring, one seed in each. South (player 1) owns the five in
// the bottom half, North the five in the top half; pits are numbered
// counter-clockwise from South's left (0-4 South's, 5-9 North's), the
// direction seeds move. A turn is:
//   - a roll ("roll:<n>", a chance ply), then
//   - one decision [pit]: the mover picks one of their pits with seeds and
//     moves one seed from it n pits on, counter-clockwise;
//   - then, while that pit has seeds, another roll for each, each moving
//     the next seed by its value (chance plies; no choice is left).
// The turn ends when the pit is empty; a seed moves 1-6 pits, so it never
// lands back in it. The mover wins if all ten seeds are on their own half
// then. The player to move always has seeds: the opponent's turn just
// ended without all ten on the opponent's half.

import { makeBoard, extendView } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, isRollMove, dicePanel } from "../../common/dice.js";
import { PLAYERS, defaultNames } from "../../common/mancala.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const SOUTH = 1, NORTH = 2;
const PITS = 10, HALF = 5, SEEDS = 10;
const DIE = PITS;              // the cell at the centre where the die lies
const other = (p) => 3 - p;
const sideOf = (id) => (id < HALF ? SOUTH : NORTH);
const first = (p) => (p === SOUTH ? 0 : HALF);
const NAMES = defaultNames(HALF);       // South's A-E, North's a-e
const OUTCOMES = rollOutcomes(6);

// ---- the board --------------------------------------------------------------------

// Pits on a circle of radius RING, each half pushed GAP from the middle,
// with each half on a slab (as two clay boards laid side by side).
const RING = 2, GAP = 0.12, PIT = 0.45, SLAB = 0.62, DIE_SIZE = 0.8;

const circle = (cx, cy, r, k = 40) =>
  Array.from({ length: k }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / k), cy + r * Math.sin((2 * Math.PI * i) / k)]);

function pitCentre(id) {
  const a = ((198 + 36 * id) * Math.PI) / 180;
  return [RING * Math.cos(a), -RING * Math.sin(a) + (sideOf(id) === SOUTH ? GAP : -GAP)];
}

function roundedRect(x0, y0, x1, y1, r, k = 6) {
  const out = [];
  for (const [cx, cy, a0] of [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180], [x1 - r, y0 + r, 270]]) {
    for (let i = 0; i <= k; i++) {
      const a = ((a0 + (90 * i) / k) * Math.PI) / 180;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return out;
}

// Each half's slab: from just off the middle to past its outermost pit.
const EDGE = RING + SLAB;
const slabs = () => [
  { p: SOUTH, poly: roundedRect(-EDGE, GAP / 2, EDGE, RING + GAP + SLAB, 0.25) },
  { p: NORTH, poly: roundedRect(-EDGE, -(RING + GAP + SLAB), EDGE, -GAP / 2, 0.25) },
];

function buildBoard() {
  const cells = [];
  for (let id = 0; id < PITS; id++) {
    const [x, y] = pitCentre(id);
    cells.push({ x, y, poly: circle(x, y, PIT), tags: { name: NAMES[id], owner: sideOf(id), seamless: true } });
  }
  const h = DIE_SIZE / 2;
  cells.push({ x: 0, y: 0, poly: [[-h, -h], [h, -h], [h, h], [-h, h]], tags: { name: "die", die: true, seamless: true } });
  const board = makeBoard(cells, { neighbours: cells.map(() => []), pad: 0.08 });
  const y = RING + GAP + SLAB;
  return extendView(board, [[-EDGE, -y], [EDGE, y]]);
}

// ---- colors -----------------------------------------------------------------------

// Clay, after the handmade board: cream slabs, pits ringed in mauve, pink
// seeds; each half faintly in its owner's color.
const colorSchemes = {
  clay: {
    name: "Clay",
    slab: { [SOUTH]: "#e9eef2", [NORTH]: "#f5ebe1" },
    pit: "#fbf8f3", ring: "#9b6a73", seed: "#cf9ea4",
    cellFill: (c) => (c.tags.die ? "none" : "#fbf8f3"),
    dark: {
      slab: { [SOUTH]: "#2c3540", [NORTH]: "#3b322b" },
      pit: "#22262c", ring: "#b98d95", seed: "#d4a7ad",
      cellFill: (c) => (c.tags.die ? "none" : "#22262c"),
    },
  },
};
const DEFAULT_SCHEME = colorSchemes.clay;

// A pit's seeds as one image (a cell across, 100 units), arranged by
// how many share the pit (up to all ten): pebbles with a thin rim and a
// highlight.
const SEED_R = 11;
const ring = (k, r, a0 = -90) =>
  Array.from({ length: k }, (_, i) => {
    const a = ((a0 + (360 * i) / k) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
const LAYOUTS = [
  [],
  [[0, 0]],
  [[-12.5, 0], [12.5, 0]],
  ring(3, 15),
  ring(4, 16, -45),
  ring(5, 19),
  [[0, 0], ...ring(5, 23.5)],
  [[0, 0], ...ring(6, 24)],
  [[0, 0], ...ring(7, 25.5)],
  [[0, 0], ...ring(8, 27.5)],
  [[-11.5, 0], [11.5, 0], ...ring(8, 31, -67.5)],
];
const SEED_IMAGES = new Map();
function seedsImage(k, fill) {
  const key = k + fill;
  if (!SEED_IMAGES.has(key)) {
    const seeds = LAYOUTS[k].map(([x, y]) => `<circle cx="${50 + x}" cy="${50 + y}" r="${SEED_R}" fill="${fill}" stroke="#3b262a" stroke-width="1.6"/>` +
      `<circle cx="${50 + x - 3}" cy="${50 + y - 3}" r="${SEED_R * 0.35}" fill="#fff" opacity="0.35"/>`).join("");
    SEED_IMAGES.set(key, svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${seeds}</svg>`));
  }
  return SEED_IMAGES.get(key);
}

// The die's face as an image: a rounded square with its pips.
const PIPS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};
const DIE_IMAGES = {};
function dieImage(n) {
  return DIE_IMAGES[n] ??= svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<rect x="6" y="6" width="88" height="88" rx="16" fill="#3a2a26" stroke="#0e0f13" stroke-width="3"/>` +
    PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8.5" fill="#f6efe6"/>`).join("") + `</svg>`);
}

// ---- the rules --------------------------------------------------------------------

const seedsOn = (pits, p) => {
  let n = 0;
  for (let i = first(p), end = i + HALF; i < end; i++) n += pits[i];
  return n;
};

// Move one seed from pit `from` by `n`; end the turn once it is empty.
// Returns where the seed went.
function moveSeed(s, from, n) {
  const to = (from + n) % PITS;
  s.pits[from]--;
  s.pits[to]++;
  s.roll = 0;
  s.last = { from, to };
  if (s.pits[from]) {
    s.from = from;
    return { from, to, end: false };
  }
  s.from = -1;
  if (seedsOn(s.pits, s.turn) === SEEDS) s.winner = s.turn;
  else s.turn = other(s.turn);
  return { from, to, end: true };
}

function applyMove(s, move) {
  if (isRollMove(move)) {
    const n = rolledValue(move);
    s.shown = n;
    if (s.from >= 0) return { roll: n, ...moveSeed(s, s.from, n) };
    s.roll = n;
    return { roll: n };
  }
  s.shown = s.roll;
  return { roll: s.roll, ...moveSeed(s, move[0], s.roll) };
}

function legalMoves(s) {
  if (s.winner !== null) return [];
  if (!s.roll) return OUTCOMES.map((o) => o.move);
  const out = [];
  for (let i = first(s.turn), end = i + HALF; i < end; i++) if (s.pits[i]) out.push([i]);
  return out;
}

// Rollouts: a seed's destination is one of six pits whatever the rest, so
// the moves are sampled straight from the state, with no move lists.
function playout(s, rng) {
  while (s.winner === null) {
    const n = 1 + Math.floor(rng() * 6);
    if (s.from >= 0) { moveSeed(s, s.from, n); continue; }
    const base = first(s.turn);
    let k = 0, pick = -1;
    for (let i = base; i < base + HALF; i++) if (s.pits[i] && rng() * ++k < 1) pick = i;
    moveSeed(s, pick, n);
  }
  return s.winner;
}

const name = (p) => PLAYERS[p].name;
const seedsText = (k) => `${k} seed${k === 1 ? "" : "s"}`;

const game = {
  id: "lelac",
  title: "Lelac",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "", buildBoard),

  initialState(board) {
    return {
      board,
      pits: new Uint8Array(PITS).fill(1),
      turn: SOUTH,
      roll: 0,         // the roll for the pit to choose, 0 until rolled
      from: -1,        // the pit being sown, while it still has seeds
      shown: 0,        // the last roll, shown on the die
      last: null,      // the last seed moved: { from, to }
      winner: null,
    };
  },

  clone: (s) => ({ ...s, pits: s.pits.slice() }),

  toMove(s) {
    if (s.winner !== null) return s.turn;
    return s.roll ? s.turn : CHANCE;
  },
  currentPlayer: (s) => s.turn,
  chances: () => OUTCOMES,
  legalMoves,
  applyMove,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  playout,

  chanceView(s) {
    if (s.winner !== null) return [];
    const left = s.from >= 0 ? `${seedsText(s.pits[s.from])} left in ${NAMES[s.from]}` : null;
    return [dicePanel([s.shown || null], { owner: s.turn, active: !s.roll, result: left })];
  },

  boardDecor(board, scheme) {
    const c = scheme ?? DEFAULT_SCHEME;
    const out = slabs().map(({ p, poly }) => ({ polygons: [poly], fill: c.slab[p] }));
    const segments = [];
    for (let id = 0; id < PITS; id++) {
      const pts = circle(board.cells[id].x, board.cells[id].y, PIT);
      pts.forEach((pt, i) => segments.push([pt, pts[(i + 1) % pts.length]]));
    }
    out.push({ segments, stroke: c.ring, width: 0.05 });
    return out;
  },

  // Each pit's seeds; the die shows the last roll, faded once it has been
  // used and the next roll is to come.
  piecesOf(s, style, scheme) {
    const c = scheme ?? DEFAULT_SCHEME;
    const out = [];
    for (let id = 0; id < PITS; id++) {
      if (s.pits[id]) out.push({ id, player: null, fill: c.seed, image: seedsImage(s.pits[id], c.seed) });
    }
    if (s.shown) {
      out.push({
        id: DIE, player: null, fill: "none", image: dieImage(s.shown), imageSize: [DIE_SIZE, DIE_SIZE],
        ...(s.roll || s.winner !== null ? {} : { opacity: 0.45 }),
      });
    }
    return out;
  },

  // The seed's hop, pit by pit.
  animate(before, move, info) {
    if (!info.to && info.to !== 0) return [];
    const frames = [];
    const n = (info.to - info.from + PITS) % PITS;
    for (let k = 1; k < n; k++) {
      const pits = before.pits.slice();
      pits[info.from]--;
      pits[(info.from + k) % PITS]++;
      frames.push({ state: { pits, shown: info.roll, roll: 0, winner: null }, markers: [{ id: info.from, kind: "tint" }] });
    }
    return frames;
  },

  // The last seed's pit and where it went, tinted.
  markers(s) {
    if (!s.last) return [];
    return [{ id: s.last.from, kind: "tint" }, { id: s.last.to, kind: "tint" }];
  },

  // "rolled 4", then "C–h" for the pit chosen and "rolled 2: C–e" for
  // each seed after it.
  moveText(before, move, info) {
    const hop = info.to !== undefined ? `${NAMES[info.from]}–${NAMES[info.to]}` : "";
    if (isRollMove(move)) return hop ? `rolled ${info.roll}: ${hop}` : `rolled ${info.roll}`;
    return hop;
  },

  turnHint(s) {
    const p = name(s.turn);
    if (s.from >= 0) return `${p} rolls for the next seed from ${NAMES[s.from]}.`;
    if (s.roll) return `${p} rolled ${s.roll}: pick one of your pits to move a seed ${s.roll} on.`;
    return `${p} to roll.`;
  },

  scoreSummary(s, p) {
    const n = seedsOn(s.pits, p);
    return { main: n, sub: "on side", title: `${seedsText(n)} on ${name(p)}'s half (all ${SEEDS} at the end of their turn wins)` };
  },

  outcomeLines(s) {
    return [`All ${SEEDS} seeds are on ${name(s.winner)}'s half.`];
  },
};

export default game;

// For tests.
export const internals = { SOUTH, NORTH, DIE, seedsOn, moveSeed };
