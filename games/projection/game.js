// Projection: Go on the points of a honeycomb, where each stone must be
// projected from a friendly stone. Pure: no DOM.
//
// The board is a hexagon of hexagons with alternating sides of `side` and
// `side + 1` hexagons (3-fold symmetric), and stones go on the hexagons'
// corners, the points (common/board/honeycomb.js). Points are adjacent
// along the hexagons' edges, so each has three neighbours (two on the edge
// of the board).
//
// Each point projects along three rays, straight on from it through each of
// its neighbours: a ray passes through that neighbour, then the far corner
// of the hexagon beyond it, and so on (distances 1, 3, 4, 6, 7, ... in edge
// lengths), and stops at the first stone or the edge of the board.
//
// Start: Black places one black and one white stone on vacant points (two
// plies). White may then swap (common/swap.js): the two stones change
// colour and Black moves next. This is the book's "the second player
// chooses a colour", with players keeping their colours.
//
// Play: White moves first. A turn either projects a stone of the mover's
// colour onto a vacant point on a ray of one of their stones (before any
// stone on the ray), or passes. After placing, dead (no-liberty) enemy
// groups are removed, then the placed stone's group if it is dead (suicide
// is allowed). A projection may not recreate an earlier position
// (positional superko, by Zobrist hashes).
//
// End: two passes in a row. Area scoring (Tromp-Taylor: dead stones are not
// removed): stones on the board plus vacant regions that border only the
// player's stones. Equal scores: the player who made the first of the two
// final passes wins, so there are no draws.

import { components } from "../../common/board/graph.js";
import { honeycombBoard, hexCentre, hexCorners } from "../../common/board/honeycomb.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones, SWAP } from "../../common/swap.js";
import { seededRng } from "../../common/rng.js";
import { mcts } from "../../common/ai/mcts.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: BLACK_PLAYER,
  [WHITE]: WHITE_PLAYER,
};
const PASS = "pass";
const SIDES = [2, 3, 4, 5];
const FRAME_MARGIN = 0.6;   // the board's surface beyond the outer points, in edge lengths
const BOARD_FILL = "#ffd890";
const GUIDE_STROKE = "#d1a65e";
const STONE_SIZE = 0.76;
const TERRITORY_SIZE = 0.3;

const other = (p) => 3 - p;

// ---- board ------------------------------------------------------------------

// Hexagon centres, pointy-topped, row by row: widths side, side + 1, ...,
// 2 side, then 2 side - 1, ..., side + 1.
function hexagons(side) {
  const out = [];
  let q0 = 0;
  for (let r = 0; r < 2 * side; r++) {
    const width = r <= side ? side + r : 3 * side - r;
    for (let q = q0; q < q0 + width; q++) out.push(hexCentre(q, r));
    if (r < side) q0--;
  }
  return out;
}

function buildBoard(side) {
  const hexes = hexagons(side);
  const board = honeycombBoard(hexes, { margin: FRAME_MARGIN });
  board.side = side;

  // rays[id]: up to three arrays of points, nearest first.
  board.rays = board.cells.map(({ x, y }, id) => board.steps[id].map(([dx, dy]) => {
    const ray = [];
    for (let k = 1; ; k += k % 3 === 1 ? 2 : 1) {
      const n = board.pointAt(x + k * dx, y + k * dy);
      if (n < 0) break;
      ray.push(n);
    }
    return ray;
  }).filter((r) => r.length));

  // Guides: the hexagons' long diagonals, which the rays follow.
  board.guides = hexes.flatMap((h) => { const cs = hexCorners(h); return [0, 1, 2].map((k) => [cs[k], cs[k + 3]]); });

  // Zobrist keys, two 32-bit halves per point and colour.
  const rng = seededRng(0x9e3779b9 + side);
  const rand32 = () => Math.floor(rng() * 4294967296) >>> 0;
  board.zobrist = [null, BLACK, WHITE].map((p) => p && [Uint32Array.from(board.cells, rand32), Uint32Array.from(board.cells, rand32)]);
  return board;
}

// ---- positions -----------------------------------------------------------------

// A 53-bit key from the hash halves.
const keyOf = (h1, h2) => h1 * 2097152 + (h2 >>> 11);

function hashCells(board, cells) {
  let h1 = 0, h2 = 0;
  for (let id = 0; id < cells.length; id++) {
    const p = cells[id];
    if (p) { h1 ^= board.zobrist[p][0][id]; h2 ^= board.zobrist[p][1][id]; }
  }
  return [h1 >>> 0, h2 >>> 0];
}

// The group at `id` and whether it has a liberty. Uses and clears `mark`.
function group(board, cells, id, mark) {
  const p = cells[id], out = [id];
  let free = false;
  mark[id] = 1;
  for (let i = 0; i < out.length; i++) {
    for (const n of board.neighbours[out[i]]) {
      if (mark[n]) continue;
      if (cells[n] === 0) free = true;
      else if (cells[n] === p) { mark[n] = 1; out.push(n); }
    }
  }
  for (const g of out) mark[g] = 0;
  return { stones: out, free };
}

// Place `p` at `t` and remove dead groups: enemy groups first, then the
// placed stone's own. Returns the removed stones (enemy, then own) and
// updates s.hash when `hash` is set.
function place(s, t, p, hash = true) {
  const { board, cells } = s, z = board.zobrist;
  const mark = board.mark || (board.mark = new Uint8Array(board.size));
  const removed = [];
  cells[t] = p;
  let h1 = s.h1 ^ z[p][0][t], h2 = s.h2 ^ z[p][1][t];
  const q = other(p);
  for (const n of board.neighbours[t]) {
    if (cells[n] !== q) continue;
    const g = group(board, cells, n, mark);
    if (g.free) continue;
    for (const id of g.stones) { cells[id] = 0; h1 ^= z[q][0][id]; h2 ^= z[q][1][id]; removed.push(id); }
  }
  const own = group(board, cells, t, mark);
  if (!own.free) {
    for (const id of own.stones) { cells[id] = 0; h1 ^= z[p][0][id]; h2 ^= z[p][1][id]; removed.push(id); }
  }
  if (hash) { s.h1 = h1 >>> 0; s.h2 = h2 >>> 0; }
  return removed;
}

// Vacant points `p` can project onto (ignoring the superko rule), in id order.
function targets(s, p) {
  const { cells, board } = s;
  const hit = new Uint8Array(cells.length);
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== p) continue;
    for (const ray of board.rays[id]) {
      for (const n of ray) {
        if (cells[n]) break;
        hit[n] = 1;
      }
    }
  }
  const out = [];
  for (let id = 0; id < hit.length; id++) if (hit[id]) out.push(id);
  return out;
}

// Would projecting `p` onto `t` recreate an earlier position?
function repeats(s, t, p) {
  const saved = s.cells.slice();
  const [h1, h2] = [s.h1, s.h2];
  place(s, t, p);
  const bad = s.history.has(keyOf(s.h1, s.h2));
  s.cells.set(saved);
  s.h1 = h1; s.h2 = h2;
  return bad;
}

function generate(s) {
  if (s.over) return [];
  if (s.phase !== "play") {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push([id]);
    return out;
  }
  return [...targets(s, s.turn).filter((t) => !repeats(s, t, s.turn)).map((t) => [t]), PASS];
}

// Legal moves, kept per position until it changes (outside the state, so
// that positions compare equal however they were reached).
const cache = new WeakMap();
function legal(s) {
  let moves = cache.get(s);
  if (!moves) cache.set(s, (moves = generate(s)));
  return moves;
}

// Area scores: stones, plus vacant regions bordering one colour only.
// `owner` (optional) receives each vacant point's owner.
function scores(s, owner = null) {
  const { board, cells } = s;
  const out = { [BLACK]: 0, [WHITE]: 0 };
  for (const p of cells) if (p) out[p]++;
  for (const region of components(board, (id) => !cells[id])) {
    let borders = 0;
    for (const id of region) for (const n of board.neighbours[id]) borders |= cells[n];
    if (borders === BLACK || borders === WHITE) {
      out[borders] += region.length;
      if (owner) for (const id of region) owner[id] = borders;
    }
  }
  return out;
}

function finish(s) {
  s.over = true;
  const sc = scores(s);
  s.winner = sc[BLACK] > sc[WHITE] ? BLACK : sc[WHITE] > sc[BLACK] ? WHITE : s.firstPasser;
}

function apply(s, move) {
  const p = s.turn;
  cache.delete(s);
  if (move === PASS) {
    if (!s.passes) s.firstPasser = p;
    s.passes++;
    s.last = { placed: -1, removed: [], pass: true };
    s.turn = other(p);
    if (s.passes >= 2) finish(s);
    return { pass: true };
  }
  const t = move[0];
  if (s.phase === "open1") {
    place(s, t, BLACK);
    s.phase = "open2";
  } else if (s.phase === "open2") {
    place(s, t, WHITE);
    s.phase = "play";
    s.turn = WHITE;
  } else {
    const removed = place(s, t, p);
    s.passes = 0;
    s.last = { placed: t, removed, pass: false };
    s.turn = other(p);
    s.history.add(keyOf(s.h1, s.h2));
    return { removed };
  }
  s.last = { placed: t, removed: [], pass: false };
  s.history.add(keyOf(s.h1, s.h2));
  return { removed: [] };
}

// ---- rollouts --------------------------------------------------------------

// Random projections, never filling a point whose neighbours are all the
// mover's stones (an eye), and without the superko check; a rollout passes
// when it has no other move and stops after two passes or a cap on its
// length, and is then scored. (Also keeping rollouts out of the mover's whole
// area, as the search does, lost 4-8 to these in self-play at 300 ms a move:
// areas looked safe before they were.)
function playout(s, rng) {
  const { board, cells } = s;
  if (s.phase !== "play") {
    while (s.phase !== "play") {
      const vacant = generate(s);
      apply(s, vacant[Math.floor(rng() * vacant.length)]);
    }
  }
  let passes = s.passes;
  let first = s.firstPasser;
  for (let ply = 0; ply < 3 * board.size && passes < 2; ply++) {
    const p = s.turn;
    const moves = targets(s, p).filter((t) => board.neighbours[t].some((n) => cells[n] !== p));
    if (!moves.length) {
      if (!passes) first = p;
      passes++;
    } else {
      place(s, moves[Math.floor(rng() * moves.length)], p, false);
      passes = 0;
    }
    s.turn = other(p);
  }
  const sc = scores(s);
  s.over = true;
  s.winner = sc[BLACK] > sc[WHITE] ? BLACK : sc[WHITE] > sc[BLACK] ? WHITE : first || other(s.turn);
  return s.winner;
}

// ---- search ----------------------------------------------------------------

// Liberties of the group at `id`.
function libertyCount(board, cells, id) {
  const p = cells[id], seen = new Set([id]), libs = new Set(), stack = [id];
  while (stack.length) {
    for (const n of board.neighbours[stack.pop()]) {
      if (cells[n] === 0) libs.add(n);
      else if (cells[n] === p && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  return libs.size;
}

// The moves worth searching. Win/loss values cannot tell harmless moves
// from passing once a game is decided, so without this the AI fills its own
// area instead of passing, down to killing its own groups. Left out:
// suicides, and projections into a vacant region bordering only the mover's
// stones (their own area) when no enemy stone can project into that region
// or when the stone would be left with one liberty. A projection into a
// region the opponent can reach is kept: it may block an invasion.
function searchMoves(s) {
  const moves = legal(s);
  if (s.phase !== "play") return moves;
  const { board, cells } = s, p = s.turn;
  const owner = new Uint8Array(cells.length);
  scores(s, owner);
  const reach = new Uint8Array(cells.length);
  for (const t of targets(s, other(p))) reach[t] = 1;
  const contested = new Uint8Array(cells.length);   // own-area points in a region the opponent can reach
  for (const region of components(board, (id) => owner[id] === p)) {
    if (region.some((id) => reach[id])) for (const id of region) contested[id] = 1;
  }
  const saved = cells.slice();
  const kept = moves.filter((m) => {
    if (!Array.isArray(m)) return true;
    const t = m[0];
    if (owner[t] === p && !contested[t]) return false;
    place(s, t, p, false);
    const ok = cells[t] === p && (owner[t] !== p || libertyCount(board, cells, t) > 1);
    cells.set(saved);
    return ok;
  });
  return kept;
}

// ---- game ----------------------------------------------------------------

const label = (side) => ({ value: side, label: `${side}–${side + 1}` });

const game = withSwap({
  id: "projection",
  title: "Projection",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    side: { label: "Board sides", choices: SIDES.map(label), default: 3 },
  },
  moveLabels: { [PASS]: "Pass" },
  colorSchemes: { sand: { name: "Sand", cellFill: () => "transparent" } },

  createBoard: cachedBoards((o) => o.side, ({ side }) => buildBoard(side)),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: BLACK,
      phase: "open1",     // "open1" | "open2": Black's opening stones; "play"
      h1: 0, h2: 0,
      history: new Set([keyOf(0, 0)]),
      passes: 0,          // passes in a row
      firstPasser: 0,     // who made the first of them
      last: null,         // { placed, removed, pass }
      over: false,
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), history: new Set(s.history) };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    return legal(s);
  },
  applyMove: apply,
  // White swaps the opening: the two stones change colour, Black moves next.
  swapColours(s) {
    swapStones(s);
    [s.h1, s.h2] = hashCells(s.board, s.cells);
    const first = s.cells.findIndex((p, id) => p === WHITE && id !== s.last.placed);
    s.history = new Set([keyOf(0, 0), keyOf(s.board.zobrist[WHITE][0][first], s.board.zobrist[WHITE][1][first] >>> 0), keyOf(s.h1, s.h2)]);
    s.last = null;
    cache.delete(s);
  },
  playout,
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  boardDecor(board) {
    return [
      { polygons: [board.frame], fill: BOARD_FILL },
      { segments: board.guides, stroke: GUIDE_STROKE, width: 0.025 },
    ];
  },
  // Stones; once the game is over, small stones on the points each player surrounds.
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out.push({ id, player: s.cells[id], size: STONE_SIZE });
    if (s.over) {
      const owner = new Uint8Array(s.cells.length);
      scores(s, owner);
      for (let id = 0; id < owner.length; id++) if (owner[id]) out.push({ id, player: owner[id], size: TERRITORY_SIZE });
    }
    return out;
  },
  // A ring on the last stone placed, dots where stones were removed, and
  // target dots on the points the player to move can project onto.
  markers(s) {
    const out = [];
    if (s.last && s.last.placed >= 0 && s.cells[s.last.placed]) out.push({ id: s.last.placed, kind: "ring" });
    if (s.last) for (const id of s.last.removed) out.push({ id, kind: "dot" });
    if (s.phase === "play" && !s.over) {
      for (const m of legal(s)) if (Array.isArray(m)) out.push({ id: m[0], kind: "target" });
    }
    return out;
  },
  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const name = s.board.cells[move[0]].tags.name;
    if (s.phase === "open1") return `${name} (black)`;
    if (s.phase === "open2") return `${name} (white)`;
    const n = info && info.removed ? info.removed.length : 0;
    return n ? `${name} ×${n}` : name;
  },
  turnHint(s) {
    if (s.over) return "";
    if (s.phase === "open1") return "Black places the opening black stone.";
    if (s.phase === "open2") return "Black places the opening white stone.";
    const name = PLAYERS[s.turn].name;
    if (s.passes) return `${PLAYERS[other(s.turn)].name} passed: ${name} projects, or passes to end the game.`;
    return `${name} projects a stone or passes.`;
  },
  scoreSummary(s, p) {
    const stones = s.cells.reduce((n, c) => n + (c === p), 0);
    return { main: scores(s)[p], sub: `${stones} stone${stones === 1 ? "" : "s"}`, title: "Stones plus the vacant points they surround" };
  },
  outcomeLines(s) {
    const sc = scores(s);
    const lines = [`Score: Black ${sc[BLACK]}, White ${sc[WHITE]}.`];
    if (sc[BLACK] === sc[WHITE]) lines.push(`${PLAYERS[s.winner].name} passed first.`);
    return lines;
  },
});

// The AI passes at once when the opponent has passed and it is ahead (that
// ends the game in its favor), and otherwise searches the moves above. In
// self-play at 300 ms a move this beat searching every move 8-4, and never
// killed its own stones, where the full search threw away groups of 17 to 36.
const searchGame = {
  ...game,
  aiMove: undefined,
  legalMoves(s) {
    const all = game.legalMoves(s);
    return all.includes(SWAP) ? all : searchMoves(s);
  },
};
game.aiMove = (s, opts) => {
  if (s.phase === "play" && s.passes) {
    const sc = scores(s);
    if (sc[s.turn] > sc[other(s.turn)]) return PASS;
  }
  return mcts(searchGame, s, opts);
};

export default game;

export const internals = { targets, scores, place, hashCells, keyOf, searchMoves };
