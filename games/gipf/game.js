// GIPF (Kris Burm, 1996), without potentials. Pure: no DOM.
//
// Board: the 61 points of a hexagon five points on a side, drawn as on the
// printed board with horizontal lines: the 37 inner points are the spots of
// the play area, the 24 on the rim are dots, where pieces wait to come in.
// The 21 lines run from dot to dot through the spots, in three directions;
// the rim between two dots is no line. Points are named as on the board:
// rows a (top) to i (bottom), numbered from the left, so e1 and e9 are the
// corners at the ends of the middle row.
//
// Rules (an option): Basic (single pieces only, three each on the board and
// 12 in reserve), Standard (the three starting pieces are GIPF pieces, two
// singles stacked, and 12 singles in reserve) or Tournament (an empty
// board and 18 each in reserve; a GIPF piece first, and more until you
// first play a single). White moves first. The starting pieces stand on
// the spot inward from each corner dot, colors alternating round the board.
//
// A turn: put a piece from your reserve on a dot and push it onto the
// line's first spot, every piece in the way moving one spot along the line
// (move [dot, spot]; a tournament GIPF piece [slot, dot, spot], slot its
// hand slot). A line with no empty spot cannot be pushed along.
// Then rows: four or more pieces of one color side by side on a line are
// taken by that color's owner, with every piece extending the row on either
// side (any color) up to an empty spot. Your own pieces go back to your
// reserve (a GIPF piece as two), the opponent's are lost. The mover takes
// first, then the opponent. Rows are found again after every one taken:
// where a player's rows share a piece they choose which to take (a ply:
// [id] for a point in that row and no other, or [end, end] if every point
// is shared), and the rest are taken in turn. A GIPF piece in a row may be
// left on the board: one ply per GIPF piece, [id] to take it or "leave".
//
// Winning: you lose when you cannot bring a piece into play at the start
// of your turn (an empty reserve), and outside Basic when you have no GIPF
// piece on the board after a row is taken (in Tournament, from your first
// turn on). If one row takes both players' last GIPF pieces, its taker wins.
//
// AI: alpha-beta on the pieces each player still has (in reserve and on
// the board), the reserves and the GIPF pieces.

import { hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { makeBoard, attachGrid, extendView, offsetOutline } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const GIPF = 4;            // a cell holds 0, or its owner, plus GIPF for a GIPF piece
const SIDE = 5, M = SIDE - 1;
const LEAVE = "leave";
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;
const ownerOf = (v) => v & 3;
const unitsOf = (v) => (v & GIPF ? 2 : 1);

// ---- board ------------------------------------------------------------------

const dist = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
const SQRT3 = Math.sqrt(3);
const pos = (q, r) => [SQRT3 * (q + r / 2), 1.5 * r];

function buildBoard() {
  const base = hexHexBoard(SIDE);
  const specs = base.cells.map(({ x, y, poly, coord: { q, r } }) => {
    const first = Math.max(-M, -M - r);
    const name = String.fromCharCode(97 + r + M) + (q - first + 1);
    return { x, y, poly, coord: { q, r }, tags: { name, dot: dist(q, r) === M } };
  });
  const board = makeBoard(specs, { pad: 0.05 });
  attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
  board.style = "points";
  board.lines = [];
  const corners = (m) => DIRS6.map(([dq, dr]) => pos(m * dq, m * dr));
  board.rim = corners(M);
  board.field = corners(M - 1);
  board.frame = offsetOutline(board.rim, 0.75 * SQRT3);
  return extendView(board, board.frame);
}

const BOARD = buildBoard();
const SIZE = BOARD.size;
const IS_DOT = Uint8Array.from(BOARD.cells, (c) => (c.tags.dot ? 1 : 0));
const DOTS = BOARD.cells.filter((c) => c.tags.dot).map((c) => c.id);
const name = (id) => BOARD.cells[id].tags.name;

// The 21 lines, dot to dot, along E, SE and SW, skipping the rim's rows of
// dots; ENTRY[dot * SIZE + spot] is the line from `dot` through `spot`.
const LINES = [];
const ENTRY = new Map();
for (const d of [0, 5, 4]) {
  for (const start of BOARD.cells) {
    if (BOARD.step(start.id, (d + 3) % 6) >= 0) continue;
    const line = [start.id];
    for (let id = BOARD.step(start.id, d); id >= 0; id = BOARD.step(id, d)) line.push(id);
    if (line.every((id) => IS_DOT[id])) continue;
    LINES.push(Int8Array.from(line));
    const back = line.slice().reverse();
    ENTRY.set(line[0] * SIZE + line[1], Int8Array.from(line));
    ENTRY.set(back[0] * SIZE + back[1], Int8Array.from(back));
  }
}
const ENTRIES = [...ENTRY.keys()].sort((a, b) => a - b).map((k) => [Math.floor(k / SIZE), k % SIZE]);

// The spots inward from the corner dots, round the board from a1:
// Black, White, Black, ... (b2, b5, e8, h5, h2, e2).
const START = ["b2", "b5", "e8", "h5", "h2", "e2"].map((n, i) => ({
  id: BOARD.cells.find((c) => c.tags.name === n).id, player: i % 2 ? WHITE : BLACK,
}));

// Hand slots (Tournament): a single and a GIPF piece per player.
const slot = (p, gipf) => SIZE + (p - 1) * 2 + (gipf ? 1 : 0);

// ---- rows --------------------------------------------------------------------

// The rows on `cells`: runs of four or more pieces of one color along a
// line, with the pieces extending them. -> [{ owner, cells: [ids in line order] }]
function findRows(cells, only = 0) {
  const rows = [];
  for (const line of LINES) {
    const n = line.length - 1;   // spots are line[1 .. n - 1]
    let i = 1;
    while (i < n) {
      const v = cells[line[i]];
      if (!v) { i++; continue; }
      const p = ownerOf(v);
      let j = i;
      while (j + 1 < n && cells[line[j + 1]] && ownerOf(cells[line[j + 1]]) === p) j++;
      if (j - i >= 3 && (!only || p === only)) {
        let a = i, b = j;
        while (a > 1 && cells[line[a - 1]]) a--;
        while (b < n - 1 && cells[line[b + 1]]) b++;
        const ids = [];
        for (let k = a; k <= b; k++) ids.push(line[k]);
        rows.push({ owner: p, cells: ids });
      }
      i = j + 1;
    }
  }
  return rows;
}

const overlap = (a, b) => a.cells.some((id) => b.cells.includes(id));

// The ply choosing each of `rows` (all of one owner, each sharing a point
// with another): [id] for a point in no other row, else its two ends.
function rowChoices(rows) {
  return rows.map((row) => {
    const own = row.cells.filter((id) => rows.every((o) => o === row || !o.cells.includes(id)));
    return { row, moves: own.length ? own.map((id) => [id]) : [[row.cells[0], row.cells[row.cells.length - 1]]] };
  });
}

// ---- rules -------------------------------------------------------------------

const RESERVE = { basic: 12, standard: 12, tournament: 18 };

function initialState(board, opts) {
  const rules = opts.rules || "standard";
  const cells = new Uint8Array(SIZE);
  if (rules !== "tournament") for (const { id, player } of START) cells[id] = player | (rules === "standard" ? GIPF : 0);
  const s = {
    board,
    rules,
    cells,
    reserve: [0, RESERVE[rules], RESERVE[rules]],
    lost: [0, 0, 0],                  // pieces each player has lost to captures
    started: [0, 1, 1],               // has played a turn (Tournament: has a GIPF piece in)
    locked: [0, 0, 0],                // Tournament: has played a single, so no more GIPF pieces
    turn: WHITE,                      // whose turn it is
    actor: WHITE,                     // who decides this ply
    phase: "push",                    // "push" | "choose" (a row) | "gipf" (take or leave one)
    stage: 0,                         // rows being taken: 0 the mover's, 1 the opponent's
    candidates: null,                 // "choose": the rows sharing points
    row: null,                        // "gipf": the row being taken
    gipfs: null,                      // "gipf": its GIPF pieces still to decide, the first now
    kept: null,                       // "gipf": those left on the board
    last: null,                       // { path, removed: [ids] } since the last push
    winner: null,
    reason: null,
    moves: null,                      // cached legal moves
  };
  if (rules === "tournament") s.started = [0, 0, 0];
  return s;
}

function clone(s) {
  return {
    ...s,
    cells: s.cells.slice(),
    reserve: s.reserve.slice(),
    lost: s.lost.slice(),
    started: s.started.slice(),
    locked: s.locked.slice(),
    last: s.last && { path: s.last.path, removed: s.last.removed.slice() },
  };
}

const gipfCount = (cells, p) => {
  let n = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === (p | GIPF)) n++;
  return n;
};

// Whether a line has room: an empty spot to push into.
function open(cells, line) {
  for (let k = 1; k < line.length - 1; k++) if (!cells[line[k]]) return true;
  return false;
}

function pushMoves(s) {
  const p = s.turn, out = [];
  if (s.reserve[p] < 1) return out;
  const tournament = s.rules === "tournament";
  const gipfOk = tournament && !s.locked[p] && s.reserve[p] >= 2;
  const singleOk = !tournament || s.started[p];
  for (const [dot, spot] of ENTRIES) {
    if (!open(s.cells, ENTRY.get(dot * SIZE + spot))) continue;
    if (singleOk) out.push([dot, spot]);
    if (gipfOk) out.push([slot(p, true), dot, spot]);
  }
  return out;
}

function legalMoves(s) {
  if (s.winner !== null) return [];
  if (s.moves) return s.moves;
  let moves;
  if (s.phase === "push") moves = pushMoves(s);
  else if (s.phase === "choose") moves = rowChoices(s.candidates).flatMap((c) => c.moves);
  else moves = [[s.gipfs[0]], LEAVE];
  s.moves = moves;
  return moves;
}

// Remove `ids` for the actor: their own pieces back to their reserve.
function removeCells(s, ids) {
  for (const id of ids) {
    const v = s.cells[id];
    if (!v) continue;
    const p = ownerOf(v);
    if (p === s.actor) s.reserve[p] += unitsOf(v);
    else s.lost[p] += unitsOf(v);
    s.cells[id] = 0;
    s.last.removed.push(id);
  }
}

// After a row is taken: a player left without GIPF pieces loses (the
// actor's opponent first).
function checkGipfs(s) {
  if (s.rules === "basic") return false;
  for (const p of [other(s.actor), s.actor]) {
    if (s.started[p] && !gipfCount(s.cells, p)) {
      s.winner = other(p);
      s.reason = "gipf";
      return true;
    }
  }
  return false;
}

// Take `row` for the actor: at once, or by asking about its GIPF pieces
// first. -> true when a ply must decide (or the game ended).
function startRow(s, row) {
  const gipfs = s.rules === "basic" ? [] : row.cells.filter((id) => s.cells[id] & GIPF);
  if (gipfs.length) {
    s.phase = "gipf";
    s.row = row.cells;
    s.gipfs = gipfs;
    s.kept = [];
    return true;
  }
  removeCells(s, row.cells);
  return checkGipfs(s);
}

function finishRow(s) {
  removeCells(s, s.row.filter((id) => !s.kept.includes(id)));
  s.row = s.gipfs = s.kept = null;
  return checkGipfs(s);
}

// Take rows until a ply must decide, then pass the turn.
function resolve(s) {
  s.moves = null;
  while (s.stage < 2) {
    const actor = s.stage ? other(s.turn) : s.turn;
    s.actor = actor;
    const rows = findRows(s.cells, actor);
    if (!rows.length) { s.stage++; continue; }
    const free = rows.find((r) => rows.every((o) => o === r || !overlap(r, o)));
    if (free) {
      if (startRow(s, free)) return;
      continue;
    }
    s.phase = "choose";
    s.candidates = rows;
    return;
  }
  s.turn = other(s.turn);
  s.actor = s.turn;
  s.phase = "push";
  s.stage = 0;
  s.candidates = null;
  if (!legalMoves(s).length) {
    s.winner = other(s.turn);
    s.reason = "reserve";
    s.moves = [];
  }
}

function push(s, move) {
  const p = s.turn;
  const gipf = move.length === 3;
  const dot = move[move.length - 2], spot = move[move.length - 1];
  const line = ENTRY.get(dot * SIZE + spot);
  let k = 1;
  while (s.cells[line[k]]) k++;
  for (let i = k; i > 1; i--) s.cells[line[i]] = s.cells[line[i - 1]];
  s.cells[line[1]] = p | (gipf ? GIPF : 0);
  s.reserve[p] -= gipf ? 2 : 1;
  s.started[p] = 1;
  if (s.rules === "tournament" && !gipf) s.locked[p] = 1;
  s.last = { path: Array.from(line.subarray(0, k + 1)), removed: [] };
  s.stage = 0;
}

function applyMove(s, move) {
  const removedBefore = s.last ? s.last.removed.length : 0;
  if (s.phase === "push") {
    push(s, move);
    resolve(s);
    return { removed: s.last.removed.slice() };
  }
  if (s.phase === "choose") {
    const choice = rowChoices(s.candidates).find((c) => c.moves.some((m) => m.length === move.length && m.every((id, i) => id === move[i])));
    s.candidates = null;
    s.moves = null;
    if (!startRow(s, choice.row)) resolve(s);
    return { removed: s.last.removed.slice(removedBefore) };
  }
  // "gipf": take or leave the first GIPF piece still to decide.
  const id = s.gipfs[0];
  s.gipfs = s.gipfs.slice(1);
  if (move === LEAVE) s.kept = [...s.kept, id];
  else removeCells(s, [id]);
  s.moves = null;
  if (!s.gipfs.length && !finishRow(s)) resolve(s);
  return { removed: s.last.removed.slice(removedBefore), took: move === LEAVE ? null : id, left: move === LEAVE ? id : null };
}

// ---- AI ------------------------------------------------------------------------

// A player's pieces: in reserve and on the board (a GIPF piece as two).
function material(s, p) {
  let n = s.reserve[p];
  for (let id = 0; id < SIZE; id++) if (s.cells[id] && ownerOf(s.cells[id]) === p) n += unitsOf(s.cells[id]);
  return n;
}

// Pieces of p on the inner spots (distance 2 or less from the centre).
const INNER = BOARD.cells.filter((c) => dist(c.coord.q, c.coord.r) <= 2).map((c) => c.id);

function evaluate(s, p) {
  const o = other(p);
  let score = 100 * (material(s, p) - material(s, o)) + 30 * (s.reserve[p] - s.reserve[o]);
  if (s.rules !== "basic") score += 40 * (Math.min(gipfCount(s.cells, p), 3) - Math.min(gipfCount(s.cells, o), 3));
  for (const id of INNER) {
    const v = s.cells[id];
    if (v) score += ownerOf(v) === p ? 4 : -4;
  }
  // A small reserve is a danger: running out loses.
  if (s.reserve[p] < 4) score -= 40 * (4 - s.reserve[p]);
  if (s.reserve[o] < 4) score += 40 * (4 - s.reserve[o]);
  return score;
}

const positionKey = (s) => String.fromCharCode(s.turn, s.actor, s.stage, ...s.reserve, ...s.locked, ...s.started, ...s.cells) +
  s.phase + (s.gipfs ? s.gipfs.join(",") + "/" + s.kept.join(",") + "/" + s.row.join(",") : "") +
  (s.candidates ? s.candidates.map((r) => r.cells.join(",")).join("/") : "");

// ---- display -------------------------------------------------------------------

const DOT_FILL = "#16181c";
const REMOVED = "#e0362c";
const ROW_COLORS = ["#e8178a", "#ff8c00", "#7b2ff7", "#00a86b", "#1e88e5", "#d62828"];
const PIECE_SIZE = 0.8, STACK = 0.07;

const circle = (x, y, r, n = 24) => Array.from({ length: n }, (_, k) => [x + r * Math.cos((2 * Math.PI * k) / n), y + r * Math.sin((2 * Math.PI * k) / n)]);

const colorSchemes = {
  silver: { name: "Silver", cellFill: () => "transparent", apron: "#c9cbce", rim: "#b0b3b8", field: "#eceded", line: "#16181c" },
  wood: { name: "Wood", cellFill: () => "transparent", apron: "#e2c28f", rim: "#c99f62", field: "#f3dfb8", line: "#3b2a17" },
};

// A hand slot's image: a disc, or two stacked for a GIPF piece.
function pieceSvg(p, gipf) {
  const { fill } = PLAYERS[p];
  const stroke = "#3a3d44";
  const disc = (cy) => `<circle cx="50" cy="${cy}" r="38" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${gipf ? disc(56) + disc(44) : disc(50)}</svg>`);
}
const HAND_IMAGES = { [WHITE]: [pieceSvg(WHITE, false), pieceSvg(WHITE, true)], [BLACK]: [pieceSvg(BLACK, false), pieceSvg(BLACK, true)] };

function runsText(ids) {
  // Removed points as runs along their line: "c3–c6", or one name.
  if (!ids.length) return "";
  for (const line of LINES) {
    const idx = ids.map((id) => line.indexOf(id));
    if (idx.some((i) => i < 0)) continue;
    const sorted = ids.slice().sort((a, b) => line.indexOf(a) - line.indexOf(b));
    const runs = [];
    let run = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      if (line.indexOf(sorted[i]) === line.indexOf(sorted[i - 1]) + 1) run.push(sorted[i]);
      else { runs.push(run); run = [sorted[i]]; }
    }
    runs.push(run);
    return runs.map((r) => (r.length > 1 ? `${name(r[0])}–${name(r[r.length - 1])}` : name(r[0]))).join(",");
  }
  return ids.map(name).join(",");
}

// ---- game ----------------------------------------------------------------------

const game = {
  id: "gipf",
  title: "GIPF",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    rules: {
      label: "Rules",
      choices: [
        { value: "basic", label: "Basic" },
        { value: "standard", label: "Standard" },
        { value: "tournament", label: "Tournament" },
      ],
      default: "standard",
    },
  },
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "gipf", () => BOARD),
  initialState,
  clone,
  toMove: (s) => s.actor,
  currentPlayer: (s) => s.actor,
  legalMoves,
  applyMove,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  moveLabel(s, move) {
    return move === LEAVE ? "Leave it" : null;
  },

  // "e1–e2" a push ("G e1–e2" a GIPF piece), then "×c3–c6" for the points
  // taken; "takes d4" / "leaves d4" for a GIPF piece in a row.
  moveText(s, move, info) {
    const taken = info && info.removed.length ? ` ×${runsText(info.removed)}` : "";
    if (s.phase === "push") {
      const [dot, spot] = move.slice(-2);
      const pushed = `${move.length === 3 ? "G " : ""}${name(dot)}–${name(spot)}`;
      return pushed + taken;
    }
    if (s.phase === "choose") return `row${taken}`;
    const id = s.gipfs[0];
    if (move === LEAVE) return `leaves ${name(id)}${taken}`;
    return `takes ${name(id)}${info && info.removed.length > 1 ? ` ×${runsText(info.removed.filter((r) => r !== id))}` : ""}`;
  },

  boardDecor(board, scheme) {
    const sc = scheme || colorSchemes.silver;
    const r = 0.2 * SQRT3;
    const segments = [];
    for (const line of LINES) {
      const a = board.cells[line[0]], b = board.cells[line[line.length - 1]];
      segments.push([[a.x, a.y], [b.x, b.y]]);
    }
    return [
      { polygons: [board.frame], fill: sc.apron },
      { polygons: [board.rim], fill: sc.rim },
      { polygons: [board.field], fill: sc.field },
      { segments, stroke: sc.line, width: 0.035 },
      { polygons: DOTS.map((id) => circle(board.cells[id].x, board.cells[id].y, r)), fill: DOT_FILL },
    ];
  },

  // A GIPF piece is two discs, one a little above the other.
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < SIZE; id++) {
      const v = s.cells[id];
      if (!v) continue;
      const player = ownerOf(v);
      if (v & GIPF) {
        out.push({ id, player, size: PIECE_SIZE, offset: [0, STACK] });
        out.push({ id, player, size: PIECE_SIZE, offset: [0, -STACK] });
      } else out.push({ id, player, size: PIECE_SIZE });
    }
    return out;
  },

  hands(s) {
    if (s.rules !== "tournament") return [];
    return [BLACK, WHITE].map((p) => ({
      player: p,
      side: p === BLACK ? "top" : "bottom",
      slots: [false, true].map((gipf) => ({
        id: slot(p, gipf),
        image: HAND_IMAGES[p][gipf ? 1 : 0],
        name: `${PLAYERS[p].name} ${gipf ? "GIPF piece" : "single"}`,
        count: gipf ? (s.locked[p] ? 0 : Math.floor(s.reserve[p] / 2)) : s.reserve[p],
      })),
    }));
  },

  // The last push (a line from its dot to the last piece moved, a ring on
  // the piece pushed in), dots where pieces were taken; while choosing, each
  // row in a color; while deciding, the row and a ring on the GIPF piece.
  markers(s) {
    const out = [];
    const l = s.last;
    if (l) {
      if (l.path.length > 2) out.push({ id: l.path[0], kind: "path", ids: l.path, width: 0.05 });
      if (s.cells[l.path[1]]) out.push({ id: l.path[1], kind: "ring" });
      for (const id of l.removed) if (!s.cells[id]) out.push({ id, kind: "dot", color: REMOVED });
    }
    if (s.winner !== null) return out;
    if (s.phase === "choose") {
      // A shared piece gets the ring of the first row through it.
      const seen = new Set();
      s.candidates.forEach((row, i) => {
        for (const id of row.cells) {
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({ id, kind: "ring", size: 0.6, color: ROW_COLORS[i % ROW_COLORS.length] });
        }
      });
    } else if (s.phase === "gipf") {
      for (const id of s.row) if (s.cells[id] && id !== s.gipfs[0]) out.push({ id, kind: "ring", size: 0.6, color: ROW_COLORS[0] });
      out.push({ id: s.gipfs[0], kind: "ring", size: 0.98, color: ROW_COLORS[1] });
    }
    return out;
  },

  turnHint(s) {
    if (s.winner !== null) return "";
    const nm = PLAYERS[s.actor].name;
    if (s.phase === "choose") return `${nm}: rows of yours cross. Choose one to take (click a piece in it).`;
    if (s.phase === "gipf") {
      const mine = ownerOf(s.cells[s.gipfs[0]]) === s.actor;
      return `${nm}: take ${mine ? "your" : `${PLAYERS[other(s.actor)].name}'s`} ringed GIPF piece (click it), or leave it.`;
    }
    if (s.rules === "tournament" && !s.started[s.turn]) return `${nm}: bring a GIPF piece into play (choose it below the board, then a dot and a spot).`;
    return `${nm}: click a dot, then the spot to push onto.`;
  },

  scoreSummary(s, p) {
    const sub = s.rules === "basic" ? "in reserve" : `in reserve · ${gipfCount(s.cells, p)} GIPF`;
    return { main: String(s.reserve[p]), sub, title: "Pieces in reserve; GIPF pieces on the board" };
  },

  outcomeLines(s) {
    const loser = PLAYERS[other(s.winner)].name;
    return [s.reason === "gipf" ? `${loser} has no GIPF piece left on the board.` : `${loser} has no piece left to bring into play.`];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,
    order(s, move) {
      if (!Array.isArray(move)) return 0;
      if (s.phase !== "push") return 1;
      // Pushes that move more pieces disturb more: try them first.
      const [dot, spot] = move.slice(-2);
      const line = ENTRY.get(dot * SIZE + spot);
      let k = 1;
      while (s.cells[line[k]]) k++;
      return k;
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, GIPF, LEAVE, BOARD, LINES, ENTRY, ENTRIES, START, findRows, rowChoices, slot, evaluate, material, name };
