// Twin Flames (Nick Bentley and João Pedro Neto, 2026): multiply the sizes
// of your two largest groups. Pure: no DOM.
//
// A redesign of Produto, which grew from Bentley's 2008 idea (refined with
// Bill Taylor and Neto) and which Neto made a staple of the Portuguese
// Tournament of Mathematical Games. Rules as in Bentley's
// "TWIN FLAMES" post (May 2026) and the AbstractPlay implementation.
//
// Board: a hexagon of hexagons whose sides alternate between n and n - 1
// cells (rows n .. 2n - 2 .. n): 70, 102 or 140 cells for n = 6, 7, 8.
// Before play, blockers are put on random interior cells, no two adjacent:
// one chance ply ("block:<id>") each, uniform over the cells still
// eligible (the setup belongs to no player). The standard number is 4, 6
// or 8 by board size. Nobody may play on a blocker.
//
// Black opens by placing one black stone. Then, starting with White, each
// turn places two stones, each black or white, on empty cells (one when a
// single cell is left). When the board is full, each player scores the
// product of their two largest groups (the size of the only group, if just
// one; 0 with none). Higher score wins; White wins ties.
//
// The two colors are two pockets below the board, as in Odd. A placement is
// [cell] for the mover's own color, or [pocket, cell] with the opponent's
// pocket for theirs: a tap on a cell places your own color.
//
// AI: MCTS with RAVE, one slot per cell and color; playouts fill the board
// with the real turn structure, each stone the placer's own color with
// probability OWN_BIAS. In self-play (0.25 s a move, 30 games each, 70
// cells) biases of 0.5 to 0.8 did equally well.

import { hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { makeBoard, attachGrid, gridName } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { analyzeGroups } from "../../common/largest-groups.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2, BLOCKER = 3;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const name = (p) => PLAYERS[p].name;
const colorName = (p) => name(p).toLowerCase();

const SIZES = [6, 7, 8];
const CELLS = (n) => (3 * n - 4) * (n - 1);   // playing cells: 70, 102, 140
const STANDARD_BLOCKERS = { 6: 4, 7: 6, 8: 8 };
const BLOCK = "block:";
const OWN_BIAS = 0.7;   // playouts: chance a stone is the placer's own color

const BLOCKER_FILL = "#8b7cf6";
const POCKET_FILL = "#d9d9d9";
const POCKET = 1.7;        // each pocket's width and height, in cell units
const POCKET_GAP = 0.35;   // between the board's bottom row and the pockets
const POCKET_ROUND = 0.2;  // the radius of the grey area's corners

// A six-pointed star, the blocker.
const STAR = (() => {
  const pts = [];
  for (let k = 0; k < 12; k++) {
    const a = (Math.PI / 6) * k - Math.PI / 2, r = k % 2 ? 0.27 : 0.47;
    pts.push(`${(0.5 + r * Math.cos(a)).toFixed(3)},${(0.5 + r * Math.sin(a)).toFixed(3)}`);
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><polygon points="${pts.join(" ")}" fill="${BLOCKER_FILL}" stroke="#5b4bc4" stroke-width="0.025" stroke-linejoin="round"/></svg>`);
})();

// ---- board ---------------------------------------------------------------

// A quarter circle of `steps` points from angle a0 to a1 (degrees) round
// (cx, cy).
const arc = (cx, cy, a0, a1, steps = 5) => Array.from({ length: steps + 1 }, (_, i) => {
  const a = (Math.PI / 180) * (a0 + ((a1 - a0) * i) / steps);
  return [cx + POCKET_ROUND * Math.cos(a), cy + POCKET_ROUND * Math.sin(a)];
});

// The cells of a hex-hex board of side n in rows r = -(n-2) .. n-2, row r
// holding 2n - 2 - |r| cells centred on one column line; then the two
// pockets below the bottom row. board.playing is the number of playing
// cells (the pockets are ids playing and playing + 1). Interior cells (all
// six neighbours on the board) are tagged `interior`.
function buildBoard(n, rotate = 0) {
  const base = hexHexBoard(n, { rotate });
  const inRow = ({ q, r }) => {
    if (Math.abs(r) > n - 2) return false;
    const first = r >= 0 ? -(n - 1) : -(n - 1) - r;
    return q >= first && q < first + 2 * n - 2 - Math.abs(r);
  };
  const keep = base.cells.filter((c) => inRow(c.coord));
  const minQ = Math.min(...keep.map((c) => c.coord.q));
  const specs = keep.map(({ x, y, poly, coord }) => ({
    x, y, poly, coord: { q: coord.q, r: coord.r },
    tags: { name: gridName(coord.q - minQ, coord.r + n - 2) },
  }));
  const playing = specs.length;
  const play = makeBoard(specs);
  for (let id = 0; id < playing; id++) specs[id].tags.interior = play.neighbours[id].length === 6;

  const xs = specs.flatMap((c) => c.poly.map(([px]) => px));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const top = Math.max(...specs.flatMap((c) => c.poly.map(([, py]) => py))) + POCKET_GAP;
  const bottom = top + POCKET, y = top + POCKET / 2, R = POCKET_ROUND;
  for (const color of [BLACK, WHITE]) {
    const side = color === BLACK ? -1 : 1;   // the half's outer edge
    const outer = cx + side * POCKET;
    const corners = side < 0
      ? [...arc(outer + R, top + R, 270, 180), ...arc(outer + R, bottom - R, 180, 90)]
      : [...arc(outer - R, bottom - R, 90, 0), ...arc(outer - R, top + R, 0, -90)];
    const poly = side < 0 ? [[cx, top], ...corners, [cx, bottom]] : [[cx, bottom], ...corners, [cx, top]];
    specs.push({
      x: cx + (side * POCKET) / 2, y, poly, coord: { q: 100, r: 100 + color },
      tags: { name: `${colorName(color)} stones`, pocket: color, seamless: true },
    });
  }
  const board = makeBoard(specs, { neighbours: [...play.neighbours, [], []] });
  board.playing = playing;
  board.n = n;
  return attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
}

const upright = new Map();
const uprightBoard = (n) => {
  if (!upright.has(n)) upright.set(n, buildBoard(n, 90));
  return upright.get(n);
};

const pocketOf = (board, color) => board.playing + color - 1;
const colorOf = (board, pocket) => pocket - board.playing + 1;

// ---- scoring -------------------------------------------------------------

// Each player's two largest group sizes: [[], [b1, b2], [w1, w2]] (0 for none).
function topTwo(board, cells) {
  const a = analyzeGroups(board, cells);
  const out = [null, [0, 0], [0, 0]];
  for (let g = 0; g < a.size.length; g++) {
    const t = out[a.owner[g]];
    if (!t) continue;   // blockers
    const n = a.size[g];
    if (n > t[0]) { t[1] = t[0]; t[0] = n; } else if (n > t[1]) t[1] = n;
  }
  return out;
}

const scoreOf = ([a, b]) => (b ? a * b : a);

function scores(board, cells) {
  const t = topTwo(board, cells);
  return [0, scoreOf(t[BLACK]), scoreOf(t[WHITE])];
}

// ---- setup ---------------------------------------------------------------

// Interior cells that may still take a blocker: empty, with no blocker beside.
function blockerCells(s) {
  const out = [];
  for (let id = 0; id < s.cells.length; id++) {
    if (s.cells[id] || !s.board.cells[id].tags.interior) continue;
    if (!s.board.neighbours[id].some((nb) => s.cells[nb] === BLOCKER)) out.push(id);
  }
  return out;
}

function placeBlocker(s, move) {
  s.cells[+move.slice(BLOCK.length)] = BLOCKER;
  s.empty--;
  s.setup--;
  if (s.setup && !blockerCells(s).length) s.setup = 0;   // no room for more
}

// ---- moves ---------------------------------------------------------------

// Stones the player to move places this turn: 1 on Black's opening turn,
// else 2, but never more than the empty cells.
const quota = (s) => Math.min(s.opening ? 1 : 2, s.empty + s.placed);

function place(s, color, id) {
  s.cells[id] = color;
  s.by[id] = s.turn;
  s.empty--;
  s.placed++;
  s.turnStones.push(id);
  if (!s.empty) {
    const [, b, w] = scores(s.board, s.cells);
    s.winner = b > w ? BLACK : WHITE;
    return;
  }
  if (s.placed >= quota(s)) {
    s.turn = 3 - s.turn;
    s.placed = 0;
    s.opening = false;
  }
}

// ---- text ----------------------------------------------------------------

const productText = ([a, b]) => (b ? `${a} × ${b}` : a ? `one group of ${a}` : "no stones");

export default {
  id: "twin-flames",
  title: "Twin Flames",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Cells", choices: SIZES.map((n) => ({ value: n, label: String(CELLS(n)) })), default: 6 },
    blockers: {
      label: "Blockers",
      choices: [{ value: "standard", label: "Standard" }, 0, 2, 4, 6, 8],
      default: "standard",
    },
  },

  colorSchemes: {
    sand: { name: "Sand", cellFill: (cell) => (cell.tags.pocket ? POCKET_FILL : "#ffd890") },
  },

  pieceLabels: "Group sizes",
  pieceLabelsDefault: "off",

  createBoard: cachedBoards((o) => String(o.size), (o) => buildBoard(o.size)),
  // The board as built, or turned 90 degrees (flat-topped, taller than wide)
  // for portrait screens, the pockets still below it.
  layouts: (board) => [board, uprightBoard(board.n)],
  initialState(board, opts) {
    const blockers = opts.blockers === "standard" ? STANDARD_BLOCKERS[board.n] : opts.blockers;
    return {
      board,
      cells: new Uint8Array(board.playing),   // 0 empty, BLACK, WHITE or BLOCKER
      by: new Uint8Array(board.playing),      // who placed each stone
      setup: blockers,                        // blockers still to place
      empty: board.playing,
      turn: BLACK,
      opening: true,                          // Black's one-stone first turn
      placed: 0,                              // stones placed so far this turn
      turnStones: [],                         // ids placed in the current or last turn
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), by: s.by.slice(), turnStones: s.turnStones.slice() };
  },
  toMove(s) {
    return s.setup ? CHANCE : s.turn;
  },
  currentPlayer(s) {
    return s.setup ? null : s.turn;
  },
  chances(s) {
    if (!s.setup) return [];
    const ids = blockerCells(s);
    return ids.map((id) => ({ move: BLOCK + id, p: 1 / ids.length }));
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    if (s.setup) return blockerCells(s).map((id) => BLOCK + id);
    const out = [];
    const theirs = pocketOf(s.board, 3 - s.turn);
    for (let id = 0; id < s.cells.length; id++) {
      if (s.cells[id]) continue;
      out.push([id]);
      if (!s.opening) out.push([theirs, id]);
    }
    return out;
  },
  applyMove(s, move) {
    if (typeof move === "string") {
      placeBlocker(s, move);
      return null;
    }
    if (s.placed === 0) s.turnStones = [];
    if (move.length === 1) place(s, s.turn, move[0]);
    else place(s, colorOf(s.board, move[0]), move[1]);
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // Finish the setup, then fill the board with the real turns, each stone
  // the placer's own color with probability OWN_BIAS.
  playout(s, rng) {
    while (s.setup) {
      const ids = blockerCells(s);
      placeBlocker(s, BLOCK + ids[Math.floor(rng() * ids.length)]);
    }
    if (s.winner !== null) return s.winner;
    const { cells, by } = s;
    const empty = [];
    for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
    let player = s.turn, placed = s.placed, need = s.opening ? 1 : 2;
    for (let i = empty.length - 1; i >= 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const id = empty[j];
      empty[j] = empty[i];
      cells[id] = s.opening || rng() < OWN_BIAS ? player : 3 - player;
      by[id] = player;
      if (++placed >= need) { player = 3 - player; placed = 0; need = 2; s.opening = false; }
    }
    s.empty = 0;
    const [, b, w] = scores(s.board, cells);
    s.winner = b > w ? BLACK : WHITE;
    return s.winner;
  },

  // RAVE slots: 2 * cell for a stone of the placer's own color, 2 * cell + 1
  // for one of the opponent's (as the moves say), owned by the placer.
  amaf: {
    index(move) {
      if (typeof move === "string") return -1;
      return move.length === 1 ? 2 * move[0] : 2 * move[1] + 1;
    },
    owners(s) {
      const out = new Uint8Array(2 * s.cells.length);
      for (let id = 0; id < s.cells.length; id++) {
        const c = s.cells[id];
        if (c === BLACK || c === WHITE) out[2 * id + (c === s.by[id] ? 0 : 1)] = s.by[id];
      }
      return out;
    },
  },

  // Stones labelled with their group sizes, blockers as stars, and a stone
  // in each pocket.
  piecesOf(s) {
    const a = analyzeGroups(s.board, s.cells);
    const out = [BLACK, WHITE].map((c) => ({ id: pocketOf(s.board, c), player: c }));
    for (let id = 0; id < s.cells.length; id++) {
      const c = s.cells[id];
      if (c === BLOCKER) out.push({ id, player: null, fill: BLOCKER_FILL, image: STAR });
      else if (c) out.push({ id, player: c, label: String(a.size[a.group[id]]) });
    }
    return out;
  },
  // Rings on the stones of the current turn so far, or of the last turn.
  markers(s, move) {
    return typeof move === "string" ? [] : s.turnStones.map((id) => ({ id, kind: "ring" }));
  },
  // "d5" for your own color, "white d5" for the opponent's; "blocker d5".
  moveText(s, move) {
    const cellName = (id) => s.board.cells[id].tags.name;
    if (typeof move === "string") return `blocker ${cellName(+move.slice(BLOCK.length))}`;
    if (move.length === 1) return cellName(move[0]);
    return `${colorName(colorOf(s.board, move[0]))} ${cellName(move[1])}`;
  },
  scoreSummary(s, player) {
    const t = topTwo(s.board, s.cells)[player];
    return { main: String(scoreOf(t)), sub: name(player), title: `${name(player)}'s score: ${productText(t)}` };
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    if (s.setup) return "Placing blockers…";
    const own = colorName(s.turn);
    if (s.opening) return `${name(s.turn)}: place a ${own} stone.`;
    const which = quota(s) === 1 ? "your last stone" : s.placed ? "your second stone" : "your first of two stones";
    return `${name(s.turn)}: place ${which}. Tap a cell for ${own}, or the ${colorName(3 - s.turn)} pocket and then a cell.`;
  },
  outcomeLines(s) {
    const t = topTwo(s.board, s.cells);
    const [b, w] = [scoreOf(t[BLACK]), scoreOf(t[WHITE])];
    return [
      `${name(BLACK)} ${b} (${productText(t[BLACK])}), ${name(WHITE)} ${w} (${productText(t[WHITE])})${b === w ? `; ${name(WHITE)} wins ties` : ""}.`,
    ];
  },
};

export const internals = { BLACK, WHITE, BLOCKER, buildBoard, pocketOf, topTwo, scores, blockerCells, STANDARD_BLOCKERS };
