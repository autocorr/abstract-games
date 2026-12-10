// Meridians (Kanare Kato, 2021): placement by line of sight, and groups
// that die when no friendly group can see them. Pure: no DOM.
//
// Board: the points of a triangular grid in a hexagon with two short sides,
// `size` - 1 points on the short sides and `size` on the other four (size 7
// in the published game: 114 points). It is drawn as in the rules, with the
// short sides left and right and lines running up and down.
//
// A group is a connected set of one player's stones. Two stones in line
// with only empty points between them (at least one) have a path, provided
// they belong to different groups; a group with no path from any of its
// stones is dead. A lone group is always dead.
//
// White moves first. A player's first turn places a stone on any empty
// point, and their second a stone with a path to the first. After that, a
// turn places a stone on an empty point in line of sight of a friendly
// stone (no stone between them, or only friendly ones). Passing is allowed
// only with no such point. The rules remove the opponent's dead groups at
// the start of each turn; the same happens here at the end of the mover's
// own turn, as nothing changes in between. You lose when you have no stones
// left. A pass happens only when all your groups are dead and walled in, so
// it always loses.
//
// Swap rule (optional, the published pie rule): White's first turn places a
// white stone and then a black one; Black then either keeps the colors, and
// White moves next, or swaps: the two stones exchange colors, and Black
// moves next, playing the part White would have.
//
// AI: MCTS with playouts that pick the best of a few random placements, by
// the opponent's stones they leave without a path less the mover's.

import { makeBoard, attachGrid, extendView, offsetOutline, rotatePoint, gridName } from "../../common/board/graph.js";
import { DIRS6 } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { mcts } from "../../common/ai/mcts.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const PASS = "pass", KEEP = "keep";
const SIZES = [6, 7, 8];
const SQRT3 = Math.sqrt(3);
const MARGIN = 0.6 * SQRT3;     // the board's surface beyond the outer points
const DEAD = "#e0262b";         // dots on stones without a path, as in the rules
const STONE_SIZE = 0.8;

const other = (p) => 3 - p;
const pos = (q, r) => rotatePoint([SQRT3 * (q + r / 2), 1.5 * r], 90);

// ---- board ------------------------------------------------------------------

// Rows r = 0..2m of a pointy-top axial grid, m = size - 1: row r runs from
// q = max(0, m - r) for 2m - |r - m| points. Turned 90 degrees, rows become
// the columns a, b, ..., numbered from the bottom.
function buildBoard(size) {
  const m = size - 1;
  const raw = [];
  for (let r = 0; r <= 2 * m; r++) {
    const q0 = Math.max(0, m - r), n = 2 * m - Math.abs(r - m);
    for (let q = q0; q < q0 + n; q++) raw.push({ q, r });
  }
  // Number each column from the bottom of the drawing.
  const specs = raw.map(({ q, r }) => {
    const [x, y] = pos(q, r);
    const poly = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k;
      poly.push([x + Math.cos(a), y + Math.sin(a)]);
    }
    return { x, y, poly, coord: { q, r }, tags: {} };
  });
  const cols = [...new Set(specs.map((c) => Math.round(c.x * 1000)))].sort((a, b) => a - b);
  for (const c of specs) {
    const col = cols.indexOf(Math.round(c.x * 1000));
    const below = specs.filter((o) => Math.round(o.x * 1000) === Math.round(c.x * 1000) && o.y > c.y + 1e-6).length;
    c.tags.name = gridName(col, below);
  }
  const index = new Map(specs.map((c, id) => [`${c.coord.q},${c.coord.r}`, id]));
  const neighbours = specs.map(({ coord: { q, r } }) =>
    DIRS6.map(([dq, dr]) => index.get(`${q + dq},${r + dr}`) ?? -1).filter((n) => n >= 0).sort((a, b) => a - b));
  const board = makeBoard(specs, { neighbours, pad: 0.05 });
  attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
  board.style = "points";
  // steps[d][id]: the neighbour in direction d, or -1.
  board.steps = DIRS6.map((_, d) => Int16Array.from(board.cells, (c) => board.step(c.id, d)));
  board.lines = [];
  for (const c of board.cells) {
    for (const n of board.neighbours[c.id]) if (n > c.id) board.lines.push([c.x, c.y, board.cells[n].x, board.cells[n].y]);
  }
  const corners = [[m, 0], [2 * m - 1, 0], [2 * m - 1, m], [m - 1, 2 * m], [0, 2 * m], [0, m]];
  board.surface = offsetOutline(corners.map(([q, r]) => pos(q, r)), MARGIN);
  return extendView(board, board.surface);
}

// ---- rules ------------------------------------------------------------------

// Groups of p and whether each has a path. -> { groupOf (-1 off p's
// stones), alive: Uint8Array by group, count }.
function analyze(s, p) {
  const { cells, board } = s;
  const n = cells.length;
  const groupOf = new Int16Array(n).fill(-1);
  const stack = [];
  let count = 0;
  for (let id = 0; id < n; id++) {
    if (cells[id] !== p || groupOf[id] >= 0) continue;
    groupOf[id] = count;
    stack.push(id);
    while (stack.length) {
      const c = stack.pop();
      for (const nb of board.neighbours[c]) {
        if (cells[nb] === p && groupOf[nb] < 0) { groupOf[nb] = count; stack.push(nb); }
      }
    }
    count++;
  }
  const alive = new Uint8Array(count);
  // Each line once: E, SW and SE from every stone.
  for (let id = 0; id < n; id++) {
    if (cells[id] !== p) continue;
    const g = groupOf[id];
    for (const d of [0, 4, 5]) {
      const step = board.steps[d];
      let c = step[id];
      if (c < 0 || cells[c]) continue;
      while (c >= 0 && !cells[c]) c = step[c];
      if (c >= 0 && cells[c] === p && groupOf[c] !== g) { alive[g] = 1; alive[groupOf[c]] = 1; }
    }
  }
  return { groupOf, alive, count };
}

// p's stones in groups without a path.
function deadStones(s, p) {
  const { groupOf, alive } = analyze(s, p);
  const out = [];
  for (let id = 0; id < groupOf.length; id++) if (groupOf[id] >= 0 && !alive[groupOf[id]]) out.push(id);
  return out;
}

// Points where p may place a stone: anywhere on p's first turn; on the
// second, in line with p's stone with empty points between; after that, in
// line of sight of any of p's stones.
function placements(s, p) {
  const { cells, board } = s;
  const out = [];
  if (s.turns[p] === 0 || s.phase === "pie") {
    for (let id = 0; id < cells.length; id++) if (!cells[id]) out.push(id);
    return out;
  }
  const near = s.turns[p] >= 2;
  const mark = new Uint8Array(cells.length);
  for (let id = 0; id < cells.length; id++) {
    if (cells[id] !== p) continue;
    for (const step of board.steps) {
      let first = true;
      for (let c = step[id]; c >= 0 && !cells[c]; c = step[c]) {
        if (near || !first) mark[c] = 1;
        first = false;
      }
    }
  }
  for (let id = 0; id < cells.length; id++) if (mark[id]) out.push(id);
  return out;
}

function stonesOf(s, p) {
  let n = 0;
  for (let id = 0; id < s.cells.length; id++) if (s.cells[id] === p) n++;
  return n;
}

function legalMoves(s) {
  if (s.winner !== null) return [];
  if (s.phase === "ready") return [KEEP];
  const moves = placements(s, s.turn).map((id) => [id]);
  return moves.length ? moves : [PASS];
}

function apply(s, move) {
  const p = s.turn;
  if (s.phase === "ready") {   // KEEP; a swap goes through swapColours
    s.phase = "play";
    s.turn = WHITE;
    s.last = { placed: -1, removed: [] };
    return { removed: [] };
  }
  if (s.phase === "pie") {
    s.cells[move[0]] = BLACK;
    s.phase = "ready";
    s.turns = [0, 1, 1];
    s.turn = BLACK;
    s.last = { placed: move[0], removed: [] };
    return { removed: [] };
  }
  const placed = move === PASS ? -1 : move[0];
  if (placed >= 0) s.cells[placed] = p;
  s.turns[p]++;
  let removed = [];
  if (s.turns[p] >= 2) {
    removed = deadStones(s, p);
    for (const id of removed) s.cells[id] = 0;
  }
  s.last = { placed, removed, pass: placed < 0 };
  if (s.swapRule && s.turns[p] === 1 && s.turns[other(p)] === 0) {
    // The swap rule: White goes on to place a black stone.
    s.phase = "pie";
    return { removed };
  }
  if (s.turns[p] >= 2 && !stonesOf(s, p)) s.winner = other(p);
  else s.turn = other(p);
  return { removed };
}

function clone(s) {
  return { ...s, cells: s.cells.slice(), turns: s.turns.slice() };
}

// ---- AI -----------------------------------------------------------------------

// Playouts: at each ply, the best of TRIES random placements, scored by
// the opponent's stones they leave without a path less the mover's own, ties to
// the first. A player's stones without a path are lost at the end of their
// turn, unless the move gives them one. The search cuts them off after
// CUTOFF plies and scores them by stones with a path (equal: a draw); in
// self-play (0.3 s a move) 20 plies beat 10, 40 and whole games.
const TRIES = 4;
const CUTOFF = 20;
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

const makePlayout = (plies = Infinity) => function playout(s, rng) {
  for (let ply = 0; s.winner === null && ply < plies; ply++) {
    const moves = legalMoves(s);
    let move = moves[0];
    if (moves.length > 1) {
      if (s.phase !== "play" || s.turns[s.turn] < 2) move = pick(moves, rng);
      else {
        const p = s.turn;
        let best = -Infinity;
        for (let k = 0; k < TRIES; k++) {
          const m = pick(moves, rng);
          s.cells[m[0]] = p;
          const score = deadStones(s, other(p)).length - deadStones(s, p).length;
          s.cells[m[0]] = 0;
          if (score > best) { best = score; move = m; }
        }
      }
    }
    apply(s, move);
  }
  if (s.winner !== null) return s.winner;
  const live = (p) => stonesOf(s, p) - deadStones(s, p).length;
  const a = live(WHITE), b = live(BLACK);
  return a > b ? WHITE : b > a ? BLACK : 0;
};
const playout = makePlayout();

// ---- game ----------------------------------------------------------------------

const name = (p) => PLAYERS[p].name;
const cellName = (s, id) => s.board.cells[id].tags.name;

const base = {
  id: "meridians",
  title: "Meridians",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 7 },
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "on",
    },
  },
  moveLabels: { [PASS]: "Pass", [KEEP]: "Keep colors" },
  colorSchemes: {
    parchment: { name: "Parchment", cellFill: () => "transparent", surface: "#e3cc9c" },
  },

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board, { swap }) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: WHITE,
      turns: [0, 0, 0],     // turns each player has played
      phase: "play",        // "play", "pie" (White places a black stone), "ready" (Black's swap decision)
      swapRule: swap === "on",
      last: null,           // { placed, removed, pass }
      winner: null,
    };
  },
  clone,
  toMove(s) {
    return s.phase === "pie" ? WHITE : s.turn;
  },
  legalMoves,
  applyMove: apply,
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },
  // The swap: the two stones exchange colors, and Black, now holding the
  // stone White placed first, moves next.
  swapColours(s) {
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) s.cells[id] = other(s.cells[id]);
    s.phase = "play";
    s.turn = BLACK;
    s.last = { placed: -1, removed: [] };
  },
  playout,

  boardDecor(board, scheme) {
    return [{ polygons: [board.surface], fill: (scheme && scheme.surface) || "#e3cc9c" }];
  },
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out.push({ id, player: s.cells[id], size: STONE_SIZE });
    return out;
  },
  // Red dots on the stones of the player to move that have no path (they
  // are lost at the end of the turn unless it gives them one); a ring on
  // the last stone placed, gray dots where stones were removed.
  markers(s) {
    const out = [];
    if (s.winner === null && s.phase === "play" && s.turns[s.turn] >= 2) {
      for (const id of deadStones(s, s.turn)) out.push({ id, kind: "dot", color: DEAD });
    }
    const l = s.last;
    if (!l) return out;
    if (l.placed >= 0 && s.cells[l.placed]) out.push({ id: l.placed, kind: "ring" });
    for (const id of l.removed) out.push({ id, kind: "dot" });
    return out;
  },
  placementAid: true,   // Setup offers Confirm moves (off by default)
  markerAid: "Placements",
  aidMarkers(s) {
    if (s.winner !== null || s.phase === "ready") return [];
    return legalMoves(s).filter(Array.isArray).map(([id]) => ({ id, kind: "target" }));
  },
  moveText(s, move, info) {
    if (move === KEEP) return "keeps colors";
    const lost = info && info.removed.length ? ` (loses ${info.removed.length})` : "";
    if (move === PASS) return `pass${lost}`;
    if (!Array.isArray(move)) return null;
    return `${cellName(s, move[0])}${lost}`;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const p = s.turn;
    if (s.phase === "pie") return `${name(WHITE)}: place a black stone on any empty point.`;
    if (s.swapRule && s.turns[WHITE] === 0) return `${name(WHITE)}: place a white stone on any empty point, then a black one.`;
    if (s.turns[p] === 0) return `${name(p)}: place a stone on any empty point.`;
    if (s.turns[p] === 1) return `${name(p)}: place a stone in line with your first, with empty points between them.`;
    const moves = legalMoves(s);
    if (moves[0] === PASS) return `${name(p)} has no point in line of sight and must pass.`;
    const dead = deadStones(s, p).length;
    const warn = dead ? ` Red dots mark your stones without a path: they are lost after your move unless it gives them one.` : "";
    return `${name(p)}: place a stone in line of sight of one of yours.${warn}`;
  },
  scoreSummary(s, p) {
    const { count } = analyze(s, p);
    const stones = stonesOf(s, p);
    return { main: stones, sub: `${count} group${count === 1 ? "" : "s"}`, title: "Stones on the board" };
  },
  outcomeLines(s) {
    return [`${name(other(s.winner))} has no stones left.`];
  },
};

const game = withSwap(base, { offer: (s) => s.phase === "ready" });
game.turnHint = (s, scheme) => game.swapOffered(s)
  ? `${name(BLACK)}: keep the colors, and ${name(WHITE)} moves next, or swap: the two stones exchange colors, and you move next.`
  : base.turnHint(s, scheme);

// The search uses cut-off playouts.
const searchGame = { ...game, aiMove: undefined, playout: makePlayout(CUTOFF) };
game.aiMove = (s, opts) => mcts(searchGame, s, opts);

export default game;

export const internals = { analyze, deadStones, placements, playout, makePlayout, apply, legalMoves, WHITE, BLACK, PASS, KEEP };
