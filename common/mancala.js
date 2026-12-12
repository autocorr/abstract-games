// Mancala games: sowing games on two rows of houses, with a store each
// for captured seeds, as a whole Game built from a rules spec. Pure: no DOM.
//
//   mancalaGame({ id, title, url, ...rules, ...display }) -> Game
//
// Pits: houses 0..n-1 are South's (player 1, the bottom row, left to
// right), houses n..2n-1 North's (the top row, right to left), so that
// counter-clockwise is id order (these are the board's cells); 2n is
// South's store and 2n+1 North's (not drawn). state.pits holds every pit's seeds, the stores' being
// the seeds each player has captured (their score).
//
// A move is [house]: the player empties one of their houses and sows its
// seeds one by one along their circuit, the houses in sowing order (and
// their own store with sowStores). A turn then goes:
//   (1) sow; with relay sowing, while the relay rule holds for the pit
//       the last seed fell in, pick up its seeds and sow on from there
//       (a lap; at most MAX_LAPS);
//   (2) capture: the capture rule lists pits whose seeds go to the
//       mover's store, under the grand slam rule;
//   (3) the mover moves again if the again rule holds, else the opponent.
// The game ends (1) when a store holds `goal` seeds, (2) when the player
// to move has no legal move, or (3) when a position (every pit, player to
// move) comes up the `repetition`-th time since the last capture; in (2)
// and (3) each player captures the seeds left on their own side. Most
// seeds captured wins; equal is a draw.
//
// Rules spec (defaults in brackets):
//   houses     houses per row [6]
//   seeds      seeds per house at the start [4], or an array per house id
//   direction  "ccw" | "cw" ["ccw"]
//   sowStores  sow into your own store as you pass it (never the
//              opponent's) [false]
//   skipOrigin false | "start" (skip the house the move began from, on
//              every lap round the board) | "lap" (skip the house the
//              current relay lap began from) [false]
//   relay      false | true (relayWhenOccupied) | (ctx) => bool: whether
//              the last seed's pit starts another lap [false]
//   capture    (ctx) => [pit ids] captured after sowing; see
//              captureCounts and captureOpposite [none]
//   grandSlam  "allowed" | "no-capture": a capture that would take every
//              seed on the opponent's side takes nothing ["allowed"]
//   mustFeed   when the opponent has no seeds, only moves that give them
//              some are legal [false]
//   again      (ctx) => bool: the mover moves again; see lastInOwnStore
//   goal       seeds in a store that win at once [more than half]
//   repetition occurrences of a position that end the game [3]
//
// ctx, passed to the hooks: { g, pits, p, from, last, laps } where g is
// the geometry (below), pits the pits as sown so far (captures not yet
// taken), p the mover, from the house moved, last the pit the last seed
// fell in, laps the pits each lap began from.
//
// Display spec: players, colorSchemes (each with pit, seed, seedEdge and
// count colors, and optional dark-theme overrides; SCHEMES by default),
// names (per house id, the log's names; South's A, B, ... and North's a,
// b, ... by default). The board shows the houses only; the stores are
// pits of the state but not cells, and the turn card shows the seeds
// captured.
//
// AI: alpha-beta on the difference in seeds captured, with captures as
// noisy moves, ordered by what each move gains.

import { makeBoard, extendView } from "./board/graph.js";
import { cachedBoards } from "./engine.js";

export const SOUTH = 1, NORTH = 2;
export const MAX_LAPS = 500;
const other = (p) => 3 - p;

// ---- geometry ---------------------------------------------------------------------

// The pits of a board of n houses a row, and each player's circuit as a
// next-pit table.
export function geometry({ houses: n = 6, direction = "ccw", sowStores = false } = {}) {
  const store = { [SOUTH]: 2 * n, [NORTH]: 2 * n + 1 };
  const first = { [SOUTH]: 0, [NORTH]: n };
  const sideOf = (id) => (id < n ? SOUTH : id < 2 * n ? NORTH : id === store[SOUTH] ? SOUTH : NORTH);
  const isHouse = (id) => id < 2 * n;
  // Across the board: A faces North's last house, and so on.
  const opposite = (id) => 2 * n - 1 - id;
  const next = {};
  for (const p of [SOUTH, NORTH]) {
    const ring = [];
    for (let i = 0; i < 2 * n; i++) {
      ring.push(i);
      if (sowStores && i === first[p] + n - 1) ring.push(store[p]);
    }
    if (direction === "cw") ring.reverse();
    const t = new Int16Array(2 * n + 2).fill(-1);
    ring.forEach((id, k) => { t[id] = ring[(k + 1) % ring.length]; });
    next[p] = t;
  }
  const housesOf = (p) => Array.from({ length: n }, (_, k) => first[p] + k);
  return { n, size: 2 * n + 2, store, first, sideOf, isHouse, opposite, next, housesOf };
}

export function seedsOn(g, pits, p) {
  let total = 0;
  for (let i = g.first[p], end = i + g.n; i < end; i++) total += pits[i];
  return total;
}

// ---- rule hooks -------------------------------------------------------------------

// Relay: sow on from a house the last seed found occupied.
export const relayWhenOccupied = ({ g, pits, last }) => g.isHouse(last) && pits[last] > 1;

// Capture when the last seed brings an opponent's house to one of
// `counts`; with chain, also the houses before it (against the sowing
// direction) while they are the opponent's and hold one of `counts`
// (Oware: [2, 3]).
export function captureCounts(counts, { chain = true } = {}) {
  const hit = new Set(counts);
  // Per geometry and player: the pit before each along the circuit.
  const backs = new WeakMap();
  const backOf = (g, p) => {
    if (!backs.has(g)) backs.set(g, {});
    const per = backs.get(g);
    if (!per[p]) {
      per[p] = new Int16Array(g.size).fill(-1);
      for (let i = 0; i < g.size; i++) if (g.next[p][i] >= 0) per[p][g.next[p][i]] = i;
    }
    return per[p];
  };
  return ({ g, pits, p, last }) => {
    const out = [];
    const back = backOf(g, p);
    for (let i = last; i >= 0 && g.isHouse(i) && g.sideOf(i) !== p && hit.has(pits[i]); i = back[i]) {
      out.push(i);
      if (!chain) break;
    }
    return out;
  };
}

// Capture when the last seed falls in an empty house of the mover's: the
// seeds in the house opposite, and with withLast the last seed too.
// requireSeeds: only when the house opposite has seeds.
export function captureOpposite({ withLast = true, requireSeeds = true } = {}) {
  return ({ g, pits, p, last }) => {
    if (!g.isHouse(last) || g.sideOf(last) !== p || pits[last] !== 1) return [];
    const o = g.opposite(last);
    if (requireSeeds && !pits[o]) return [];
    return withLast ? [o, last] : [o];
  };
}

// Move again when the last seed falls in your own store.
export const lastInOwnStore = ({ g, p, last }) => last === g.store[p];

// ---- display ----------------------------------------------------------------------

// One plain scheme: flat gray houses, seeds drawn in the color of the
// row's owner (lighter in the dark theme). A game may give its own (pit,
// and ink: a color per player).
export const SCHEMES = {
  plain: {
    name: "Plain", pit: "#eceef1", ink: { [SOUTH]: "#0072B2", [NORTH]: "#D55E00" },
    dark: { pit: "#2b2f36", ink: { [SOUTH]: "#8cc8ee", [NORTH]: "#f3a774" } },
  },
};
export const PLAYERS = {
  [SOUTH]: { name: "South", fill: "#0072B2", mark: "#ffffff" },
  [NORTH]: { name: "North", fill: "#D55E00", mark: "#ffffff" },
};

// Houses are rounded squares a unit apart, in rows at y = 0 (North) and
// y = ROW (South), drawn straight on the page without outlines (seamless).
// Captured seeds are not drawn: the turn card shows them.
const PIT = 0.45;                 // half a house's side
const CORNER = 0.1;               // its corners' radius
const ROW = 1.1;

function roundedSquare(cx, cy, h, r, k = 6) {
  const out = [];
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) {
    const ox = cx + sx * (h - r), oy = cy + sy * (h - r);
    for (let i = 0; i <= k; i++) {
      const a = ((a0 + (90 * i) / k) * Math.PI) / 180;
      out.push([ox + r * Math.cos(a), oy + r * Math.sin(a)]);
    }
  }
  return out;
}

// Default house names: South's A, B, ... left to right, North's a, b, ...
// right to left (both in counter-clockwise order).
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const defaultNames = (n) => [
  ...LETTERS.slice(0, n).split(""),
  ...LETTERS.slice(0, n).toLowerCase().split(""),
];

function buildBoard(g, names) {
  const { n } = g;
  const cells = [];
  for (let id = 0; id < 2 * n; id++) {
    const x = id < n ? id + 1 : 2 * n - id, y = id < n ? ROW : 0;
    cells.push({ x, y, poly: roundedSquare(x, y, PIT, CORNER), tags: { name: names[id], owner: g.sideOf(id), seamless: true } });
  }
  const board = makeBoard(cells, { neighbours: cells.map(() => []), pad: 0.08 });
  return extendView(board, [[0.5, -0.5], [n + 0.5, ROW + 0.5]]);
}

// Up to four seeds are drawn as square pips, as on a die; more as the
// count.
const PIP = 0.18;
const D = 0.15;
const PATTERNS = [
  [],
  [[0, 0]],
  [[-D, -D], [D, D]],
  [[-0.17, -0.17], [0, 0], [0.17, 0.17]],
  [[-D, -D], [D, -D], [-D, D], [D, D]],
];
const COUNT = 0.42;               // the count's size

const seedsText = (k) => `${k} seed${k === 1 ? "" : "s"}`;

// ---- the game -----------------------------------------------------------------------

export function mancalaGame(spec) {
  const {
    seeds = 4, skipOrigin = false, grandSlam = "allowed", mustFeed = false, repetition = 3,
    capture = null, again = null,
  } = spec;
  const relay = spec.relay === true ? relayWhenOccupied : spec.relay || null;
  const g = geometry(spec);
  const { n, store } = g;
  const start = Array.isArray(seeds) ? seeds : Array(2 * n).fill(seeds);
  const total = start.reduce((a, b) => a + b, 0);
  if (start.length !== 2 * n || total > 255) throw new Error("mancalaGame: seeds must give each house, 255 in all at most");
  const goal = spec.goal ?? Math.floor(total / 2) + 1;
  const names = spec.names ?? defaultNames(n);
  const players = spec.players ?? PLAYERS;
  const schemes = spec.colorSchemes ?? SCHEMES;
  const withFill = (c) => ({ ...c, cellFill: () => c.pit });
  const colorSchemes = Object.fromEntries(Object.entries(schemes).map(([key, c]) => [key, { ...withFill(c), ...(c.dark ? { dark: withFill({ ...c, ...c.dark }) } : {}) }]));
  const DEFAULT_SCHEME = Object.values(colorSchemes)[0];
  const name = (p) => players[p].name;

  // The position's key, for repetition and the transposition table.
  const positionKey = (s) => String.fromCharCode(s.turn, ...s.pits);

  // Play house `from` for player p on `pits` (changed in place): sow, relay,
  // capture. Returns what happened. `step(pit)`, if given, is called after
  // each pickup and each seed sown, before any capture.
  function sow(pits, from, p, step) {
    const next = g.next[p];
    const laps = [from];
    let lapStart = from, pos = from, hand = pits[from];
    pits[from] = 0;
    if (step) step(from);
    for (;;) {
      while (hand > 0) {
        pos = next[pos];
        if ((skipOrigin === "start" && pos === from) || (skipOrigin === "lap" && pos === lapStart)) continue;
        pits[pos]++;
        hand--;
        if (step) step(pos);
      }
      if (!relay || laps.length >= MAX_LAPS || !relay({ g, pits, p, from, last: pos, laps })) break;
      laps.push(pos);
      lapStart = pos;
      hand = pits[pos];
      pits[pos] = 0;
      if (step) step(pos);
    }
    const ctx = { g, pits, p, from, last: pos, laps };
    let caught = capture ? capture(ctx) : [];
    let taken = 0, theirs = 0;
    for (const i of caught) {
      taken += pits[i];
      if (g.sideOf(i) !== p) theirs += pits[i];
    }
    const slam = grandSlam === "no-capture" && caught.length > 0 && theirs > 0 && theirs === seedsOn(g, pits, other(p));
    if (slam) {
      caught = [];
      taken = 0;
    }
    for (const i of caught) pits[i] = 0;
    pits[store[p]] += taken;
    return { from, last: pos, laps, caught, taken, slam, again: again ? again(ctx) : false };
  }

  // A scratch board, for trying moves without a clone.
  const scratch = new Uint8Array(g.size);
  const tryMove = (s, from) => {
    scratch.set(s.pits);
    return sow(scratch, from, s.turn);
  };

  function houses(s) {
    const p = s.turn, out = [];
    const feed = mustFeed && seedsOn(g, s.pits, other(p)) === 0;
    for (let id = g.first[p], end = id + n; id < end; id++) {
      if (!s.pits[id]) continue;
      if (feed) {
        tryMove(s, id);
        if (!seedsOn(g, scratch, other(p))) continue;
      }
      out.push(id);
    }
    return out;
  }

  function legalMoves(s) {
    if (s.winner !== null) return [];
    return houses(s).map((id) => [id]);
  }

  // The game ends with each player capturing the seeds on their own side.
  function sweep(s) {
    const swept = [0, 0, 0];
    for (const p of [SOUTH, NORTH]) {
      swept[p] = seedsOn(g, s.pits, p);
      s.pits[store[p]] += swept[p];
      for (const id of g.housesOf(p)) s.pits[id] = 0;
    }
    s.swept = swept;
  }

  function finish(s, reason) {
    s.reason = reason;
    const a = s.pits[store[SOUTH]], b = s.pits[store[NORTH]];
    s.winner = a > b ? SOUTH : b > a ? NORTH : 0;
  }

  function applyMove(s, move) {
    const p = s.turn;
    const info = sow(s.pits, move[0], p);
    s.turn = info.again ? p : other(p);
    s.last = info;
    if (info.taken) s.seen = null;
    const key = positionKey(s);
    s.seen = { key, prev: s.seen };
    let seen = 0;
    for (let l = s.seen; l; l = l.prev) if (l.key === key) seen++;
    if (s.pits[store[p]] >= goal || s.pits[store[other(p)]] >= goal) finish(s, "score");
    else if (!houses(s).length) {
      sweep(s);
      finish(s, "stuck");
    } else if (seen >= repetition) {
      sweep(s);
      finish(s, "cycle");
    }
    return info;
  }

  function initialState(board) {
    const s = {
      board,
      pits: new Uint8Array(g.size),
      turn: SOUTH,
      seen: null,
      last: null,
      winner: null,
      reason: null,
      swept: null,
    };
    s.pits.set(start);
    s.seen = { key: positionKey(s), prev: null };
    return s;
  }

  // Seeds as pips or a count (bar pieces: level squares, or an empty bar
  // carrying the label), in the color of the row's owner.
  function piecesOf(s, style, scheme) {
    scheme ??= DEFAULT_SCHEME;
    const out = [];
    for (let id = 0; id < 2 * n; id++) {
      const k = s.pits[id], ink = scheme.ink[g.sideOf(id)];
      if (k < PATTERNS.length) {
        for (const [x, y] of PATTERNS[k]) {
          out.push({ id, player: null, fill: ink, edge: "none", bar: { width: PIP, height: PIP, x, y }, shadow: false });
        }
      } else {
        out.push({ id, player: null, fill: "none", edge: "none", mark: ink, label: String(k), bar: { width: 0, height: 0, labelSize: COUNT }, shadow: false });
      }
    }
    return out;
  }

  // The sowing a seed at a time: the house emptied, then each seed sown
  // (and each relay pickup), with the house sown from tinted and the one
  // just changed outlined. The capture shows with the position after it.
  function animate(before, move, info) {
    const pits = before.pits.slice(), frames = [];
    sow(pits, move[0], before.turn, (id) => {
      frames.push({ state: { pits: pits.slice() }, markers: [{ id: move[0], kind: "tint" }, ...(id === move[0] ? [] : [{ id, kind: "square" }])] });
    });
    return frames;
  }

  const cellName = (id) => names[id];

  return {
    id: spec.id,
    title: spec.title,
    url: spec.url,
    players,
    options: {},
    colorSchemes,
    schemesInText: false,

    createBoard: cachedBoards(() => "", () => buildBoard(g, names)),
    initialState,
    clone: (s) => ({ ...s, pits: s.pits.slice() }),
    toMove: (s) => s.turn,
    legalMoves,
    applyMove,
    outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

    piecesOf,
    animate,
    // The house sown from tinted, relay pickups dotted, captured houses
    // hatched.
    markers(s) {
      const l = s.last;
      if (!l) return [];
      return [
        { id: l.from, kind: "tint" },
        ...l.laps.slice(1).filter((id) => !l.caught.includes(id)).map((id) => ({ id, kind: "dot" })),
        ...l.caught.map((id) => ({ id, kind: "shade" })),
      ];
    },
    moveText(before, move, info) {
      const from = cellName(move[0]);
      const laps = info.laps.length > 1 ? ` (${info.laps.length} laps)` : "";
      if (info.slam) return `${from}${laps} (grand slam: no capture)`;
      return `${from}${laps}${info.taken ? ` (captures ${info.taken})` : ""}`;
    },
    turnHint(s) {
      if (s.winner !== null) return "";
      const p = s.turn;
      if (mustFeed && seedsOn(g, s.pits, other(p)) === 0) return `${name(other(p))} has no seeds: ${name(p)} must sow into their houses.`;
      const more = s.last && s.last.again ? `${name(p)} moves again: ` : `${name(p)}: `;
      return `${more}pick one of your houses to sow its seeds.`;
    },
    scoreSummary(s, p) {
      return { main: s.pits[store[p]], sub: "captured", title: `Seeds captured (${goal} wins); ${seedsText(seedsOn(g, s.pits, p))} on ${name(p)}'s side` };
    },
    outcomeLines(s) {
      const lines = [];
      const sides = () => `${name(SOUTH)} captured ${seedsText(s.swept[SOUTH])} on their side, ${name(NORTH)} ${seedsText(s.swept[NORTH])}.`;
      if (s.reason === "stuck") {
        const p = s.turn;
        const why = mustFeed && s.swept[p]
          ? `${name(other(p))} had no seeds and ${name(p)} could not sow into their houses`
          : `${name(p)} had no seeds to sow`;
        lines.push(`${why}: ${sides()}`);
      } else if (s.reason === "cycle") {
        lines.push(`The same position came up ${repetition === 3 ? "a third time" : `${repetition} times`}: ${sides()}`);
      }
      lines.push(`${name(SOUTH)} ${s.pits[store[SOUTH]]}, ${name(NORTH)} ${s.pits[store[NORTH]]}.`);
      return lines;
    },

    // Alpha-beta on the difference in seeds captured.
    alphaBeta: {
      evaluate: (s, p) => 100 * (s.pits[store[p]] - s.pits[store[other(p)]]),
      key: positionKey,
      noisy: (s, move) => tryMove(s, move[0]).taken > 0,
      order(s, move) {
        const before = s.pits[store[s.turn]];
        const info = tryMove(s, move[0]);
        return scratch[store[s.turn]] - before + (info.again ? 0.5 : 0);
      },
    },

    // For tests and games built on this.
    mancala: { g, goal, total, sow, houses, positionKey, seedsOn: (pits, p) => seedsOn(g, pits, p) },
  };
}
