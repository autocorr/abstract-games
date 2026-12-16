// Rosette (Mark Berger): Go on the points of a honeycomb, where a group
// holding a rosette cannot be captured. Pure: no DOM.
//
// The board is a hexagon of hexagons (side 6 in the published game: 216
// points), and stones go on the hexagons' corners, the points
// (common/board/honeycomb.js). Each point has three neighbours (two on the
// edge of the board).
//
// Black moves first. A turn places a stone on a vacant point or passes.
// After placing, enemy groups without liberties are removed, unless they
// hold a rosette: the six corners of one hexagon, all of the group's colour
// (a group with a rosette lives for good). A placement whose own group then
// has no liberty and no rosette is illegal (suicide), and so is one that
// recreates a position that occurred before with the same player to move
// (situational superko, by Zobrist hashes with a key for the side to move).
//
// End: two passes in a row. Area ("Chinese") scoring, as Tromp-Taylor:
// stones on the board plus vacant regions that border only the player's
// stones; stones are never removed as dead at the end, so players capture
// them first. White adds the komi, a half point, so there are no draws.

import { components } from "../../common/board/graph.js";
import { honeycombBoard, hexHexCentres } from "../../common/board/honeycomb.js";
import { cachedBoards } from "../../common/engine.js";
import { seededRng } from "../../common/rng.js";
import { mcts } from "../../common/ai/mcts.js";
import { randomFill } from "./playout.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const PASS = "pass";
const SIDES = [4, 5, 6];
const KOMIS = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5];
const FRAME_MARGIN = 0.6;   // the board's surface beyond the outer points, in edge lengths
const STONE_SIZE = 0.78;
const ROSETTE_SIZE = 0.34;  // the disc at the centre of a rosette
const TERRITORY_SIZE = 0.26;

const other = (p) => 3 - p;

// ---- board ------------------------------------------------------------------

function buildBoard(side) {
  const board = honeycombBoard(hexHexCentres(side), { margin: FRAME_MARGIN });
  board.side = side;
  // Zobrist keys, two 32-bit halves per point and colour, and a pair for
  // White to move.
  const rng = seededRng(0x52f3a1c7 + side);
  const rand32 = () => Math.floor(rng() * 4294967296) >>> 0;
  board.zobrist = [null, BLACK, WHITE].map((p) => p && [Uint32Array.from(board.cells, rand32), Uint32Array.from(board.cells, rand32)]);
  board.whiteKey = [rand32(), rand32()];
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  board.stamps = new Uint32Array(board.size);
  board.stampNow = 0;
  board.stack = new Int32Array(board.size);
  board.lastLiberty = -1;
  return board;
}

// ---- positions -----------------------------------------------------------------

// A 53-bit key from the hash halves and the player to move.
function keyOf(board, h1, h2, turn) {
  if (turn === WHITE) { h1 = (h1 ^ board.whiteKey[0]) >>> 0; h2 = (h2 ^ board.whiteKey[1]) >>> 0; }
  return h1 * 2097152 + (h2 >>> 11);
}

function hashCells(board, cells) {
  let h1 = 0, h2 = 0;
  for (let id = 0; id < cells.length; id++) {
    const p = cells[id];
    if (p) { h1 ^= board.zobrist[p][0][id]; h2 ^= board.zobrist[p][1][id]; }
  }
  return [h1 >>> 0, h2 >>> 0];
}

// Searches over a group mark the stones they visit with a fresh stamp, so
// that a search may stop early without clearing its marks.
function stamp(board) {
  if (++board.stampNow === 0xffffffff) { board.stamps.fill(0); board.stampNow = 1; }
  return board.stampNow;
}

// The stones of the group at `id`.
function stonesOf(board, cells, id) {
  const st = stamp(board), stamps = board.stamps, p = cells[id], out = [id];
  stamps[id] = st;
  for (let i = 0; i < out.length; i++) {
    for (const n of board.neighbours[out[i]]) {
      if (cells[n] === p && stamps[n] !== st) { stamps[n] = st; out.push(n); }
    }
  }
  return out;
}

// The group at `id`'s liberties, counting up to `cap` (it stops there);
// board.lastLiberty holds the last one found.
function liberties(board, cells, id, cap) {
  const st = stamp(board), stamps = board.stamps, stack = board.stack, p = cells[id];
  let top = 0, libs = 0;
  stack[top++] = id;
  stamps[id] = st;
  while (top) {
    const c = stack[--top];
    for (const n of board.neighbours[c]) {
      if (stamps[n] === st) continue;
      stamps[n] = st;
      if (cells[n] === 0) { board.lastLiberty = n; if (++libs >= cap) return libs; }
      else if (cells[n] === p) stack[top++] = n;
    }
  }
  return libs;
}

// Does the group at `id` live: a liberty, or else a rosette?
function lives(board, cells, id) {
  return liberties(board, cells, id, 1) > 0 || hasRosette(board, cells, stonesOf(board, cells, id));
}

// Does any hexagon have all six corners among `stones`' colour, touching them?
function hasRosette(board, cells, stones) {
  const p = cells[stones[0]];
  for (const id of stones) {
    for (const k of board.hexesOf[id]) if (board.hexes[k].every((c) => cells[c] === p)) return true;
  }
  return false;
}

// Rosettes on the board: [{ hex, player }].
function rosettes(board, cells) {
  const out = [];
  board.hexes.forEach((ids, hex) => {
    const p = cells[ids[0]];
    if (p && ids.every((c) => cells[c] === p)) out.push({ hex, player: p });
  });
  return out;
}

// Try `p` at vacant `t`: -> { legal, captured, h1, h2 } with the cells left
// unchanged. captured lists the enemy stones the move removes.
function probe(s, t, p) {
  const { board, cells } = s, z = board.zobrist, q = other(p);
  cells[t] = p;
  const captured = [];
  for (const n of board.neighbours[t]) {
    if (cells[n] !== q || captured.includes(n)) continue;
    if (!lives(board, cells, n)) captured.push(...stonesOf(board, cells, n));
  }
  let legal = captured.length > 0 || lives(board, cells, t);
  cells[t] = 0;
  let h1 = s.h1 ^ z[p][0][t], h2 = s.h2 ^ z[p][1][t];
  for (const id of captured) { h1 ^= z[q][0][id]; h2 ^= z[q][1][id]; }
  h1 >>>= 0; h2 >>>= 0;
  if (legal && s.history.has(keyOf(board, h1, h2, q))) legal = false;
  return { legal, captured, h1, h2 };
}

function generate(s) {
  if (s.over) return [];
  const out = [];
  for (let t = 0; t < s.cells.length; t++) if (!s.cells[t] && probe(s, t, s.turn).legal) out.push(s.board.moves[t]);
  out.push(PASS);
  return out;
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

// Black's lead over White with the komi.
function margin(s) {
  const sc = scores(s);
  return sc[BLACK] - sc[WHITE] - s.komi;
}

function apply(s, move) {
  const p = s.turn, { board, cells } = s;
  cache.delete(s);
  if (move === PASS) {
    s.passes++;
    s.last = { placed: -1, removed: [], pass: true };
    s.turn = other(p);
    s.history.add(keyOf(board, s.h1, s.h2, s.turn));
    if (s.passes >= 2) {
      s.over = true;
      s.winner = margin(s) > 0 ? BLACK : WHITE;
    }
    return { pass: true, removed: [] };
  }
  const t = move[0];
  const { captured, h1, h2 } = probe(s, t, p);
  cells[t] = p;
  for (const id of captured) cells[id] = 0;
  s.h1 = h1; s.h2 = h2;
  s.captures[p] += captured.length;
  s.passes = 0;
  s.last = { placed: t, removed: captured, pass: false };
  s.turn = other(p);
  s.history.add(keyOf(board, h1, h2, s.turn));
  return { removed: captured };
}

// ---- playouts --------------------------------------------------------------

// Random fills (playout.js), scored by area. amafOwners records who first
// played each point (RAVE).
function playout(s, rng) {
  s.amafOwners = randomFill(s, rng, 3 * s.cells.length);
  s.over = true;
  s.winner = margin(s) > 0 ? BLACK : WHITE;
  return s.winner;
}

// ---- search ----------------------------------------------------------------

// Does p's stone at t (vacant) keep two liberties, capture, or hold a rosette?
function safe(s, t, p) {
  const { board, cells } = s;
  const { legal: ok, captured } = probe(s, t, p);
  if (!ok) return false;
  if (captured.length) return true;
  cells[t] = p;
  const out = liberties(board, cells, t, 2) > 1 || hasRosette(board, cells, stonesOf(board, cells, t));
  cells[t] = 0;
  return out;
}

// The moves worth searching. Win/loss values cannot tell harmless moves
// from passing once a game is decided, so the search would fill its own
// area instead of passing, or pass while points are still open when every
// move looks lost. Left out: placements in a vacant region bordering only
// the mover's stones (an enemy stone inside makes the region shared, and
// its points worth searching again), and passing while a safe placement
// (see safe()) on a point that neither player owns remains, unless the
// opponent has just passed.
function searchMoves(s) {
  const moves = legal(s);
  const { cells } = s, p = s.turn;
  const owner = new Uint8Array(cells.length);
  scores(s, owner);
  const kept = moves.filter((m) => !Array.isArray(m) || owner[m[0]] !== p);
  if (s.passes) return kept;
  const open = kept.some((m) => Array.isArray(m) && !owner[m[0]] && safe(s, m[0], p));
  return open ? kept.filter((m) => m !== PASS) : kept;
}

// ---- game ----------------------------------------------------------------

const game = {
  id: "rosette",
  title: "Rosette",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    side: { label: "Board side", choices: SIDES, default: 6 },
    komi: { label: "Komi", choices: KOMIS, default: 5.5, testDefault: true },
  },
  moveLabels: { [PASS]: "Pass" },
  colorSchemes: {
    wood: { name: "Wood", cellFill: () => "transparent", surface: "#e2bd7d", dark: { surface: "#c9a468" } },
    sage: { name: "Sage", cellFill: () => "transparent", surface: "#cfd6a4", dark: { surface: "#b3ba8c" } },
  },
  schemesInText: true,

  createBoard: cachedBoards((o) => o.side, ({ side }) => buildBoard(side)),
  initialState(board, { komi }) {
    const s = {
      board,
      cells: new Uint8Array(board.size),
      turn: BLACK,
      komi,
      h1: 0, h2: 0,
      history: null,
      passes: 0,          // passes in a row
      captures: { [BLACK]: 0, [WHITE]: 0 },
      last: null,         // { placed, removed, pass }
      over: false,
      winner: null,
    };
    s.history = new Set([keyOf(board, 0, 0, BLACK)]);
    return s;
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), history: new Set(s.history), captures: { ...s.captures } };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves: legal,
  applyMove: apply,
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },
  playout,
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.amafOwners || s.cells,
  },

  boardDecor(board, scheme) {
    return [{ polygons: [board.frame], fill: (scheme && scheme.surface) || "#e2bd7d" }];
  },
  // Stones; a small disc of the owner's colour in each rosette; once the
  // game is over, small squares on the points each player surrounds.
  piecesOf(s) {
    const { board, cells } = s;
    const out = [];
    for (let id = 0; id < cells.length; id++) if (cells[id]) out.push({ id, player: cells[id], size: STONE_SIZE });
    for (const { hex, player } of rosettes(board, cells)) {
      const top = board.hexes[hex][0];   // the top corner: the centre lies 1 below
      out.push({ id: top, player, size: ROSETTE_SIZE, offset: [0, 1], shadow: false });
    }
    if (s.over) {
      const owner = new Uint8Array(cells.length);
      scores(s, owner);
      const w = TERRITORY_SIZE;
      for (let id = 0; id < owner.length; id++) if (owner[id]) out.push({ id, player: owner[id], bar: { width: w, height: w } });
    }
    return out;
  },
  // A ring on the last stone placed, and dots where stones were removed.
  markers(s) {
    const out = [];
    if (s.last && s.last.placed >= 0 && s.cells[s.last.placed]) out.push({ id: s.last.placed, kind: "ring" });
    if (s.last) for (const id of s.last.removed) out.push({ id, kind: "dot" });
    return out;
  },
  placementAid: true,
  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const name = s.board.cells[move[0]].tags.name;
    const n = info && info.removed ? info.removed.length : 0;
    return n ? `${name} ×${n}` : name;
  },
  turnHint(s) {
    if (s.over) return "";
    const name = PLAYERS[s.turn].name;
    if (s.passes) return `${PLAYERS[other(s.turn)].name} passed: ${name} places a stone, or passes to end the game.`;
    return `${name} places a stone or passes.`;
  },
  scoreSummary(s, p) {
    const sc = scores(s)[p] + (p === WHITE ? s.komi : 0);
    const n = s.captures[p];
    return {
      main: sc,
      sub: `${n} captured`,
      title: p === WHITE ? "Stones plus the vacant points they surround, plus the komi" : "Stones plus the vacant points they surround",
    };
  },
  outcomeLines(s) {
    const sc = scores(s);
    return [`Score: Black ${sc[BLACK]}, White ${sc[WHITE]} + ${s.komi} komi = ${sc[WHITE] + s.komi}.`];
  },
};

// The AI passes at once when the opponent has passed and it is ahead (that
// ends the game in its favor), and otherwise searches the moves above.
const searchGame = { ...game, aiMove: undefined, legalMoves: searchMoves };
game.aiMove = (s, opts) => {
  if (s.passes) {
    const m = margin(s);
    if ((s.turn === BLACK) === (m > 0)) return PASS;
  }
  return mcts(searchGame, s, opts);
};

export default game;

export const internals = { scores, probe, hashCells, keyOf, searchMoves, rosettes, hasRosette, lives, liberties, stonesOf, playout, margin, BLACK, WHITE };
