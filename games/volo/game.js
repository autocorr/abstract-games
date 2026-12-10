// Volo (Dieter Stein, 2010): unite all your birds into one flock. Pure: no DOM.
//
// Board: the points of a triangular grid, a hexagon `side` points on a side
// (7 in the book) with its six corners and its centre removed. Points are
// neighbours along the grid lines (six inside the board). Each player starts
// with three birds, one beside each corner (on the point inward from it),
// colours alternating round the board. White moves first.
//
// A flock is a connected group of one player's birds. On a turn, either:
//   place: a bird on an empty point that has no friendly neighbour and is
//     joined to a friendly bird by a path of empty points (and friendly
//     birds): move [point];
//   move: a single bird, or a straight row of friendly birds side by side,
//     any distance in any of the six directions over empty points (each bird
//     of the row steps along its own line; the row's own points count as
//     empty), provided the flock the row came from is not split and the
//     moved birds end in a larger flock than that one (they join another
//     flock). Moves are [from, to] for one bird, and [end, end, to] for a
//     row: its two end birds in either order, then where the second lands;
//   pass: when there is nothing else to do, or when no flock can move and
//     every point you may place on lies in a region your opponent's birds
//     cannot reach.
// A region is a component of empty points and one player's birds. If after
// a turn the opponent's birds lie in two or more regions (the mover's birds
// cut them apart), the mover chooses one region to keep, as a second ply of
// the same turn: [bird] for any opponent bird in it. The opponent's birds in
// all other regions are removed (returned to their supply, which is never
// short).
//
// Winning: you win when all your birds form one flock at the end of your
// move, before any choice of region. If the choice leaves the opponent with
// one flock, the opponent wins at once. Two passes in a row draw.
//
// AI: MCTS over one representation of each move (a row by the end it was
// found from first, one bird per region in a choice), with short playouts
// that favour flights and are cut off after 8 plies, scored by who has fewer
// flocks. In self-play (0.3-1 s a move) 8 plies beat 300 (whole games),
// 40, 16 and 4, and flights joining the most flocks helped.

import { hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { makeBoard, attachGrid, extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { mcts } from "../../common/ai/mcts.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = {
  [WHITE]: WHITE_PLAYER,
  [BLACK]: BLACK_PLAYER,
};
const PASS = "pass";
const SIDES = [5, 6, 7, 8];
const SQRT3 = Math.sqrt(3);
const LINE = "#3a3f4a";
const REGION_COLORS = ["#e8178a", "#ff8c00", "#7b2ff7", "#00a86b", "#d62828", "#1e88e5"];
const BIRD_SIZE = 0.8;
const FRAME_MARGIN = 0.6 * SQRT3;   // the apron beyond the outer points
const FULL_PLIES = 10000;

const other = (p) => 3 - p;
const axial = ([dq, dr], k = 1) => [k * dq, k * dr];
const pos = (q, r) => [SQRT3 * (q + r / 2), 1.5 * r];

// ---- board ------------------------------------------------------------------

// A polygon pushed out by m: arcs round its convex corners, mitres at its
// reflex ones.
function offsetOutline(pts, m) {
  let area = 0;
  pts.forEach(([x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; area += x1 * y2 - x2 * y1; });
  const sign = area > 0 ? 1 : -1;   // outward normal of edge (a, b): (dy, -dx) * sign
  const normal = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    return [(sign * dy) / l, (-sign * dx) / l];
  };
  const out = [];
  pts.forEach((p, i) => {
    const prev = pts[(i + pts.length - 1) % pts.length], next = pts[(i + 1) % pts.length];
    const n1 = normal(prev, p), n2 = normal(p, next);
    const turn = (p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0]);
    if (turn * sign > 0) {
      const a1 = Math.atan2(n1[1], n1[0]);
      let da = Math.atan2(n2[1], n2[0]) - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      for (let k = 0; k <= 6; k++) out.push([p[0] + m * Math.cos(a1 + (da * k) / 6), p[1] + m * Math.sin(a1 + (da * k) / 6)]);
    } else {
      const k = m / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
      out.push([p[0] + k * (n1[0] + n2[0]), p[1] + k * (n1[1] + n2[1])]);
    }
  });
  return out;
}

function buildBoard(side) {
  const m = side - 1;
  const blocked = new Set(["0,0", ...DIRS6.map(([dq, dr]) => `${m * dq},${m * dr}`)]);
  const base = hexHexBoard(side);
  const specs = base.cells
    .filter((c) => !blocked.has(`${c.coord.q},${c.coord.r}`))
    .map(({ x, y, poly, coord, tags }) => ({ x, y, poly, coord: { q: coord.q, r: coord.r }, tags: { name: tags.name } }));
  const index = new Map(specs.map((c, id) => [`${c.coord.q},${c.coord.r}`, id]));
  const neighbours = specs.map(({ coord: { q, r } }) =>
    DIRS6.map(([dq, dr]) => index.get(`${q + dq},${r + dr}`) ?? -1).filter((n) => n >= 0).sort((a, b) => a - b));
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
  board.side = side;
  board.style = "points";
  // steps[d][id]: the neighbour in direction d, or -1.
  board.steps = DIRS6.map((_, d) => Int16Array.from(board.cells, (c) => board.step(c.id, d)));

  board.lines = [];
  for (const c of board.cells) {
    for (const n of board.neighbours[c.id]) if (n > c.id) board.lines.push([c.x, c.y, board.cells[n].x, board.cells[n].y]);
  }
  // Outline: round the six corners (each cut off: from the point before it,
  // in to the point inward from it, out to the point after it), and the
  // centre hole. The surface is one polygon, the hole joined to the outside
  // by a slit, so it shows the page through the hole.
  const corner = (d) => axial(DIRS6[d], m);
  const add = ([a, b], [c, d]) => [a + c, b + d];
  const outer = [];
  for (let d = 0; d < 6; d++) {
    const c = corner(d);
    outer.push(add(c, DIRS6[(d + 4) % 6]), add(c, axial(DIRS6[d], -1)), add(c, DIRS6[(d + 2) % 6]));
  }
  board.outline = { outer: outer.map(([q, r]) => pos(q, r)), hole: DIRS6.map(([q, r]) => pos(q, r)) };
  board.surface = [...board.outline.outer, board.outline.outer[0], ...[...board.outline.hole].reverse(), board.outline.hole[5]];
  // The apron: a lighter surface under the board, past its edge and
  // filling the hole, so birds on the edge stand out on a dark page.
  board.frame = offsetOutline(board.outline.outer, FRAME_MARGIN);
  // Starting birds: inward from each corner, White on even directions.
  board.start = DIRS6.map((dir, d) => ({ id: board.at(...axial(dir, m - 1)), player: d % 2 ? BLACK : WHITE }));
  return extendView(board, board.frame);
}

// ---- rules ------------------------------------------------------------------

// Flocks of player p: flockOf[id] (-1 off p's birds) and their sizes.
function flocks(s, p) {
  const { cells, board } = s;
  const flockOf = new Int16Array(cells.length).fill(-1);
  const sizes = [];
  const stack = [];
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== p || flockOf[id] >= 0) continue;
    const f = sizes.length;
    let n = 0;
    flockOf[id] = f;
    stack.push(id);
    while (stack.length) {
      const c = stack.pop();
      n++;
      for (const nb of board.neighbours[c]) {
        if (cells[nb] === p && flockOf[nb] < 0) { flockOf[nb] = f; stack.push(nb); }
      }
    }
    sizes.push(n);
  }
  return { flockOf, sizes };
}

// Regions of player p: components of empty points and p's birds that hold
// a bird of p. -> { regionOf (-1 outside them), count }.
function regions(s, p) {
  const { cells, board } = s;
  const regionOf = new Int16Array(cells.length).fill(-1);
  const stack = [];
  let count = 0;
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== p || regionOf[id] >= 0) continue;
    regionOf[id] = count;
    stack.push(id);
    while (stack.length) {
      const c = stack.pop();
      for (const nb of board.neighbours[c]) {
        if (regionOf[nb] < 0 && (cells[nb] === 0 || cells[nb] === p)) { regionOf[nb] = count; stack.push(nb); }
      }
    }
    count++;
  }
  return { regionOf, count };
}

// Points where p may place a bird.
function placements(s, p) {
  const { cells, board } = s;
  const { regionOf } = regions(s, p);
  const out = [];
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] || regionOf[id] < 0) continue;
    if (board.neighbours[id].some((n) => cells[n] === p)) continue;
    out.push(id);
  }
  return out;
}

// Flock moves of p: [{ row, d, n, to, joins, left }], row: the birds' ids
// in a line (one bird, or from one end to the other), to: where each lands,
// joins: how many other flocks they join, left: p's flocks after the move.
function flights(s, p) {
  const { cells, board } = s;
  const { flockOf, sizes } = flocks(s, p);
  const inRow = new Uint8Array(cells.length);
  const landed = new Uint8Array(cells.length);
  const seen = new Uint8Array(cells.length);
  const mark = new Uint32Array(sizes.length);   // flocks seen, by stamp
  let stamp = 1;
  const out = [];
  const rows = [];
  for (let a = 0; a < cells.length; a++) {
    if (cells[a] !== p) continue;
    rows.push([a]);
    for (const d of [0, 4, 5]) {   // E, SW, SE: each line once
      const row = [a];
      for (let b = board.steps[d][a]; b >= 0 && cells[b] === p; b = board.steps[d][b]) {
        row.push(b);
        rows.push(row.slice());
      }
    }
  }
  const stack = [];
  for (const row of rows) {
    const f = flockOf[row[0]];
    const rest = sizes[f] - row.length;
    for (const id of row) inRow[id] = 1;
    for (let d = 0; d < 6; d++) {
      const step = board.steps[d];
      let at = row.slice();
      for (let n = 1; ; n++) {
        at = at.map((id) => step[id]);
        if (at.some((id) => id < 0 || (cells[id] && !inRow[id]))) break;
        // The other flocks it joins.
        let joins = 0;
        for (const id of at) {
          for (const nb of board.neighbours[id]) {
            const g = flockOf[nb];
            if (cells[nb] === p && !inRow[nb] && g !== f && mark[g] !== stamp) { mark[g] = stamp; joins++; }
          }
        }
        stamp++;
        if (!joins) continue;
        if (rest > 0) {
          // The rest of the old flock must stay joined to the moved birds.
          for (const id of at) landed[id] = 1;
          let reached = 0;
          stack.push(at[0]);
          seen[at[0]] = 1;
          const visited = [at[0]];
          while (stack.length) {
            const c = stack.pop();
            if (!landed[c] && flockOf[c] === f) reached++;
            for (const nb of board.neighbours[c]) {
              if (seen[nb]) continue;
              const own = landed[nb] || (cells[nb] === p && !inRow[nb]);
              if (!own) continue;
              seen[nb] = 1;
              visited.push(nb);
              stack.push(nb);
            }
          }
          for (const id of visited) seen[id] = 0;
          for (const id of at) landed[id] = 0;
          if (reached < rest) continue;
        }
        out.push({ row, d, n, to: at, joins, left: sizes.length - joins });
      }
    }
    for (const id of row) inRow[id] = 0;
  }
  return out;
}

// Whether p may pass with other moves on hand: no flock can move, and no
// placement is in reach of the opponent's birds.
function mayPass(s, p, places, moves) {
  if (moves.length) return false;
  if (!places.length) return true;
  const { regionOf } = regions(s, other(p));
  return places.every((id) => regionOf[id] < 0);
}

// Legal moves. `all`: every representation of a row move (both ends first)
// and every bird of a region to keep, for clicking; otherwise one of each,
// for the search.
function generate(s, all) {
  if (s.winner !== null) return [];
  const p = s.turn;
  if (s.phase === "choose") {
    const out = [];
    const taken = new Set();
    for (let id = 0; id < s.cells.length; id++) {
      const r = s.regionOf[id];
      if (s.cells[id] !== other(p) || r < 0) continue;
      if (!all && taken.has(r)) continue;
      taken.add(r);
      out.push([id]);
    }
    return out;
  }
  const places = placements(s, p);
  const moves = flights(s, p);
  const out = places.map((id) => [id]);
  for (const { row, to } of moves) {
    const k = row.length - 1;
    if (!k) out.push([row[0], to[0]]);
    else {
      out.push([row[0], row[k], to[k]]);
      if (all) out.push([row[k], row[0], to[0]]);
    }
  }
  if (!out.length || mayPass(s, p, places, moves)) out.push(PASS);
  return out;
}

const cache = new WeakMap();
function legal(s) {
  let moves = cache.get(s);
  if (!moves) { moves = generate(s, true); cache.set(s, moves); }
  return moves;
}

const oneFlock = (s, p) => flocks(s, p).sizes.length === 1;

// The birds a cell move moves, and where they land.
function decode(s, move) {
  const { board } = s;
  if (move.length === 2) return { from: [move[0]], to: [move[1]] };
  const [a, b, t] = move;
  // The row: from a towards b.
  const d = DIRS6.findIndex((_, d) => walk(board, a, d).includes(b));
  const line = walk(board, a, d);
  const from = [a, ...line.slice(0, line.indexOf(b) + 1)];
  // The direction and distance taking b to t.
  const cb = board.cells[b].coord, ct = board.cells[t].coord;
  const dq = ct.q - cb.q, dr = ct.r - cb.r;
  const n = Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
  const dir = DIRS6.findIndex(([x, y]) => x * n === dq && y * n === dr);
  const to = from.map((id) => {
    for (let i = 0; i < n; i++) id = board.steps[dir][id];
    return id;
  });
  return { from, to };
}

// Points from `id` (exclusive) in direction d to the edge.
function walk(board, id, d) {
  const out = [];
  for (let c = board.steps[d][id]; c >= 0; c = board.steps[d][c]) out.push(c);
  return out;
}

function apply(s, move) {
  cache.delete(s);
  const p = s.turn, q = other(p);
  if (s.phase === "choose") {
    const keep = s.regionOf[move[0]];
    const removed = [];
    for (let id = 0; id < s.cells.length; id++) {
      if (s.cells[id] === q && s.regionOf[id] !== keep) { s.cells[id] = 0; removed.push(id); }
    }
    s.last = { ...s.last, removed, kept: move[0] };
    s.phase = "play";
    s.regionOf = null;
    if (oneFlock(s, q)) s.winner = q;
    s.turn = q;
    return { removed };
  }
  if (move === PASS) {
    s.passes++;
    s.last = { pass: true, placed: -1, from: [], to: [], removed: [] };
    if (s.passes >= 2) s.winner = 0;
    s.turn = q;
    return null;
  }
  s.passes = 0;
  if (move.length === 1) {
    s.cells[move[0]] = p;
    s.last = { placed: move[0], from: [], to: [], removed: [] };
  } else {
    const { from, to } = decode(s, move);
    for (const id of from) s.cells[id] = 0;
    for (const id of to) s.cells[id] = p;
    s.last = { placed: -1, from, to, removed: [] };
  }
  if (oneFlock(s, p)) {
    s.winner = p;
    return null;
  }
  const r = regions(s, q);
  if (r.count > 1) {
    s.phase = "choose";
    s.regionOf = r.regionOf;
    return null;
  }
  s.turn = q;
  return null;
}

// ---- AI -----------------------------------------------------------------------

// Playouts: a flight that wins if there is one; otherwise, at a fraction
// `fly` of the plies, a flight (at `greedy` of those, one joining the most
// flocks), else a random placement. A region choice keeps the region that
// leaves the opponent the most flocks. Cut off after `plies`, the side
// with fewer flocks wins (equal: a draw). With `full`, play to the end of
// the game (a draw after FULL_PLIES, which none reached in testing): the
// game's playout. The search uses the cut-off one.
const asMove = ({ row, to }) => {
  const k = row.length - 1;
  return k ? [row[0], row[k], to[k]] : [row[0], to[0]];
};
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

const makePlayout = ({ plies = 8, fly = 0.8, greedy = 0.5, full = false } = {}) => function playout(s, rng) {
  for (let ply = 0; s.winner === null && ply < (full ? FULL_PLIES : plies); ply++) {
    let move;
    if (s.phase === "choose") {
      let best = -2;
      for (const m of generate(s, false)) {
        const t = clone(s);
        apply(t, m);
        const score = t.winner === null ? flocks(t, other(s.turn)).sizes.length : -1;
        if (score > best) { best = score; move = m; }
      }
    } else {
      const flies = flights(s, s.turn);
      const win = flies.find((f) => f.left === 1);
      if (win) move = asMove(win);
      else {
        const places = flies.length && rng() < fly ? [] : placements(s, s.turn);
        if (places.length) move = [pick(places, rng)];
        else if (flies.length) {
          if (rng() < greedy) {
            const most = Math.max(...flies.map((f) => f.joins));
            move = asMove(pick(flies.filter((f) => f.joins === most), rng));
          } else move = asMove(pick(flies, rng));
        } else move = PASS;
      }
    }
    apply(s, move);
  }
  if (s.winner !== null) return s.winner;
  if (full) return (s.winner = 0);
  const a = flocks(s, WHITE).sizes.length, b = flocks(s, BLACK).sizes.length;
  return a < b ? WHITE : b < a ? BLACK : 0;
};

function clone(s) {
  return { ...s, cells: s.cells.slice(), regionOf: s.regionOf && s.regionOf.slice() };
}

// ---- game ----------------------------------------------------------------------

const game = {
  id: "volo",
  title: "Volo",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    side: { label: "Board size", choices: SIDES, default: 7 },
  },
  moveLabels: { [PASS]: "Pass" },
  colorSchemes: {
    sky: { name: "Sky", cellFill: () => "transparent", surface: "#9fe3f7", apron: "#d4f3fc" },
    sand: { name: "Sand", cellFill: () => "transparent", surface: "#ffd890", apron: "#ffeccc" },
  },

  createBoard: cachedBoards((o) => o.side, ({ side }) => buildBoard(side)),
  initialState(board) {
    const cells = new Uint8Array(board.size);
    for (const { id, player } of board.start) cells[id] = player;
    return {
      board,
      cells,
      turn: WHITE,
      phase: "play",      // "play" | "choose": the mover keeps one of the opponent's regions
      regionOf: null,     // while choosing: the opponent's region of each point
      passes: 0,          // passes in a row
      last: null,         // { placed, from, to, removed, kept?, pass? }
      winner: null,       // null while playing, 0 for a draw
    };
  },
  clone,
  toMove(s) {
    return s.turn;
  },
  legalMoves: legal,
  applyMove: apply,
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  playout: makePlayout({ full: true }),

  boardDecor(board, scheme) {
    const { outer, hole } = board.outline;
    const loop = (pts) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
    const fill = (scheme && scheme.surface) || "#9fe3f7";
    return [
      { polygons: [board.frame], fill: (scheme && scheme.apron) || "#d4f3fc" },
      { polygons: [board.surface], fill },
      { segments: [...loop(outer), ...loop(hole)], stroke: LINE, width: 0.07 },
    ];
  },
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out.push({ id, player: s.cells[id], size: BIRD_SIZE });
    return out;
  },
  // Rings on the birds placed or moved, dots where birds left or were
  // removed; while choosing, a wide ring in each region's colour round the
  // opponent's birds in it.
  markers(s) {
    const out = [];
    if (s.phase === "choose") {
      for (let id = 0; id < s.cells.length; id++) {
        const r = s.regionOf[id];
        if (r >= 0 && s.cells[id]) out.push({ id, kind: "ring", size: 0.98, color: REGION_COLORS[r % REGION_COLORS.length] });
      }
    }
    const l = s.last;
    if (!l) return out;
    if (l.placed >= 0) out.push({ id: l.placed, kind: "ring" });
    for (const id of l.from) if (!s.cells[id]) out.push({ id, kind: "dot" });
    for (const id of l.to) if (s.cells[id]) out.push({ id, kind: "ring" });
    for (const id of l.removed) if (!s.cells[id]) out.push({ id, kind: "dot" });
    return out;
  },
  markerAid: "Placements",
  aidMarkers(s) {
    if (s.winner !== null || s.phase !== "play") return [];
    return placements(s, s.turn).map((id) => ({ id, kind: "target" }));
  },
  moveText(s, move, info) {
    const name = (id) => s.board.cells[id].tags.name;
    if (!Array.isArray(move)) return null;
    if (s.phase === "choose") {
      const n = info ? info.removed.length : 0;
      return `keeps ${name(move[0])}${n ? ` ×${n}` : ""}`;
    }
    if (move.length === 1) return name(move[0]);
    const { from, to } = decode(s, move);
    if (from.length === 1) return `${name(from[0])}–${name(to[0])}`;
    const k = from.length - 1;
    return `${name(from[0])}:${name(from[k])}–${name(to[0])}:${name(to[k])}`;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    if (s.phase === "choose") return `${name}: choose a region of ${PLAYERS[other(s.turn)].name}'s birds to keep (click a bird in it).`;
    const moves = legal(s);
    if (moves.length === 1 && moves[0] === PASS) return `${name} cannot place or move and must pass.`;
    if (s.passes) return `${PLAYERS[other(s.turn)].name} passed. ${name}: place a bird or move a flock.`;
    return `${name}: place a bird or move a flock.`;
  },
  scoreSummary(s, p) {
    const { sizes } = flocks(s, p);
    const birds = sizes.reduce((a, b) => a + b, 0);
    return { main: sizes.length, sub: `${birds} bird${birds === 1 ? "" : "s"}`, title: "Flocks (win with one)" };
  },
  outcomeLines(s) {
    if (s.winner === 0) return ["Both players passed."];
    return [`${PLAYERS[s.winner].name}'s birds form one flock.`];
  },
};

// The search sees one representation of each move, and cut-off playouts.
const searchGame = { ...game, aiMove: undefined, legalMoves: (s) => generate(s, false), playout: makePlayout() };
game.aiMove = (s, opts) => mcts(searchGame, s, opts);

export default game;

export const internals = { makePlayout, searchGame, flocks, regions, placements, flights, generate, decode, oneFlock, WHITE, BLACK };
