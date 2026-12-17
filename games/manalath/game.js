// Manalath (Dieter Stein and Néstor Romeral Andrés, 2012): end your turn
// with a group of five of your color, never with a group of four. Pure: no
// DOM.
//
// Rules as on spielstein.com (wording of 8 May 2014). Board: a hexagon of
// hexagons, 5 on a side (61 cells). White starts. On a turn you place a
// stone of either color on an empty cell, but may not make a group (of
// connected stones of one color) of more than five. At the end of your
// turn, a group of five of your color (a quint) wins, a group of four (a
// quart) loses; only your own color is checked, and only on your turn. An
// end condition that arose first takes effect: the opponent's last move
// may have left you a quint (you win) or a quart, which you lose with
// unless you grow it to a quint. Such a group is any of yours your own
// placement did not touch: quarts and quints never last past their
// owner's turn, so it can only be the opponent's doing. With no legal
// placement you pass (the check still applies); two passes in a row draw.
//
// The two colors are two pockets below the board, as in Twin Flames. A
// placement is [cell] for your own color, or [pocket, cell] with the
// opponent's pocket for theirs.
//
// AI: MCTS with RAVE, one slot per cell and color (own or opponent's, as
// the moves say). Playouts take a winning placement when there is one,
// else block a cell where the opponent would make a quint with a stone of
// their own, else avoid placements that lose at once (a quart of your own,
// or a quint handed to the opponent) while there are others. Against
// uniformly random playouts this won 16 of 16 games (0.3 s a move); the
// blocking added 47 to 37 over 84 games.

import { hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { makeBoard, attachGrid } from "../../common/board/graph.js";
import { pocketSpecs, POCKET_FILL } from "../../common/board/pockets.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const name = (p) => PLAYERS[p].name;
const colorName = (p) => name(p).toLowerCase();

const SIDE = 5;
const CELLS = 3 * SIDE * (SIDE - 1) + 1;   // 61 playing cells
const QUART = 4, QUINT = 5;
const pocketOf = (color) => CELLS + color - 1;
const colorOf = (pocket) => pocket - CELLS + 1;

// The hex-hex board with the white and black pockets below it.
function buildBoard() {
  const base = hexHexBoard(SIDE);
  const specs = base.cells.map(({ x, y, poly, coord, tags }) => ({ x, y, poly, coord, tags }));
  specs.push(...pocketSpecs(specs, [WHITE, BLACK].map((color) => ({ color, name: `${colorName(color)} stones` }))));
  const board = makeBoard(specs, { neighbours: [...base.neighbours, [], []] });
  return attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
}

// ---- groups --------------------------------------------------------------

// Groups of connected same-colored stones: group[id] is the stone's group
// (-1 if empty), size[g] its size and color[g] its color.
function analyze(board, cells) {
  const group = new Int8Array(CELLS).fill(-1);
  const size = [], color = [];
  const stack = [];
  for (let start = 0; start < CELLS; start++) {
    const c = cells[start];
    if (!c || group[start] >= 0) continue;
    const g = size.length;
    let n = 0;
    group[start] = g;
    stack.push(start);
    while (stack.length) {
      const id = stack.pop();
      n++;
      for (const nb of board.neighbours[id]) {
        if (cells[nb] === c && group[nb] < 0) { group[nb] = g; stack.push(nb); }
      }
    }
    size.push(n);
    color.push(c);
  }
  return { group, size, color };
}

// The size of the group a stone of `color` placed on the empty cell `id`
// would be in.
function grownSize(board, cells, a, id, color) {
  let n = 1, g1 = -1, g2 = -1, g3 = -1;
  for (const nb of board.neighbours[id]) {
    if (cells[nb] !== color) continue;
    const g = a.group[nb];
    if (g === g1 || g === g2 || g === g3) continue;
    // At most three distinct groups can touch a hexagon's six sides.
    if (g1 < 0) g1 = g; else if (g2 < 0) g2 = g; else g3 = g;
    n += a.size[g];
  }
  return n;
}

// The player's quart or quint left by the opponent, if any (a group of
// theirs that `except`, the group just grown, is not): QUART, QUINT or 0.
function leftOver(a, player, except) {
  for (let g = 0; g < a.size.length; g++) {
    if (g !== except && a.color[g] === player && (a.size[g] === QUART || a.size[g] === QUINT)) return a.size[g];
  }
  return 0;
}

// A cell where the player grows their quart into a quint, or -1 (as play()
// takes it, a pass).
function growQuart(s, a, player) {
  for (let id = 0; id < CELLS; id++) {
    if (s.cells[id] || grownSize(s.board, s.cells, a, id, player) !== QUINT) continue;
    for (const nb of s.board.neighbours[id]) {
      if (s.cells[nb] === player && a.size[a.group[nb]] === QUART) return id;
    }
  }
  return -1;
}

// ---- moves ---------------------------------------------------------------

// Every legal placement as [id, color], in id order.
function placements(s, a = analyze(s.board, s.cells)) {
  const out = [];
  for (let id = 0; id < CELLS; id++) {
    if (s.cells[id]) continue;
    for (const color of [s.turn, 3 - s.turn]) {
      if (grownSize(s.board, s.cells, a, id, color) <= QUINT) out.push([id, color]);
    }
  }
  return out;
}

// Place (or pass, with id -1) for the player to move, then check their end
// of turn.
function play(s, id, color) {
  const p = s.turn;
  if (id < 0) s.passes++;
  else {
    s.cells[id] = color;
    s.by[id] = p;
    s.passes = 0;
  }
  const a = analyze(s.board, s.cells);
  const grown = id >= 0 && color === p ? a.group[id] : -1;
  const old = leftOver(a, p, grown);
  const size = old || (grown >= 0 ? a.size[grown] : 0);
  if (size === QUINT) { s.winner = p; s.reason = old ? "givenQuint" : "quint"; }
  else if (size === QUART) { s.winner = 3 - p; s.reason = old ? "givenQuart" : "quart"; }
  else if (s.passes >= 2) { s.winner = 0; s.reason = "passes"; }
  else s.turn = 3 - p;
}

// ---- text ----------------------------------------------------------------

function reasonText(s) {
  const w = s.winner, l = 3 - w;
  switch (s.reason) {
    case "quint": return `${name(w)} made a ${colorName(w)} quint.`;
    case "givenQuint": return `${name(l)} gave ${name(w)} a ${colorName(w)} quint.`;
    case "quart": return `${name(l)} made a ${colorName(l)} quart.`;
    case "givenQuart": return `${name(w)} left ${name(l)} a ${colorName(l)} quart, which ${name(l)} could not grow to a quint.`;
    case "passes": return "Neither player could place a stone.";
    default: return "";
  }
}

export default {
  id: "manalath",
  title: "Manalath",
  url: import.meta.url,
  players: PLAYERS,
  options: {},

  // The board's usual color, with the pockets light grey.
  colorSchemes: {
    sand: { name: "Sand", cellFill: (cell) => (cell.tags.pocket ? POCKET_FILL : "#ffd890") },
  },

  pieceLabels: "Group sizes",
  pieceLabelsDefault: "off",
  moveLabels: { pass: "Pass" },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(CELLS),   // 0 empty, WHITE or BLACK (pockets excluded)
      by: new Uint8Array(CELLS),      // the player who placed each stone
      turn: WHITE,
      passes: 0,                      // passes in a row
      winner: null,
      reason: null,   // "quint", "givenQuint", "quart", "givenQuart" or "passes"
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), by: s.by.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const theirs = pocketOf(3 - s.turn);
    const out = placements(s).map(([id, color]) => (color === s.turn ? [id] : [theirs, id]));
    return out.length ? out : ["pass"];
  },
  applyMove(s, move) {
    if (move === "pass") play(s, -1, 0);
    else if (move.length === 1) play(s, move[0], s.turn);
    else play(s, move[1], colorOf(move[0]));
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // Each ply: a winning placement if there is one, else a random one of
  // those that do not lose at once, else any.
  playout(s, rng) {
    const safe = [], bad = [], block = [];
    while (s.winner === null) {
      const a = analyze(s.board, s.cells);
      const p = s.turn;
      const left = leftOver(a, p, -1);
      if (left) {
        // Decided by the opponent's last move: a quint wins, and a quart
        // loses unless p grows it to a quint.
        play(s, left === QUINT ? -1 : growQuart(s, a, p), p);
        break;
      }
      safe.length = bad.length = block.length = 0;
      let win = -1;
      for (let id = 0; id < CELLS && win < 0; id++) {
        if (s.cells[id]) continue;
        const own = grownSize(s.board, s.cells, a, id, p);
        if (own === QUINT) win = id;
        else if (own < QUINT) (own === QUART ? bad : safe).push(id, p);
        const other = grownSize(s.board, s.cells, a, id, 3 - p);
        if (other < QUINT) safe.push(id, 3 - p);
        else if (other === QUINT) {
          bad.push(id, 3 - p);
          if (own < QUART) block.push(id, p);
        }
      }
      if (win >= 0) { play(s, win, p); break; }
      const list = block.length ? block : safe.length ? safe : bad;
      if (!list.length) { play(s, -1, 0); continue; }
      const k = 2 * Math.floor(rng() * (list.length / 2));
      play(s, list[k], list[k + 1]);
    }
    return s.winner;
  },

  // RAVE slots: 2 * cell for a stone of the placer's own color, 2 * cell + 1
  // for one of the opponent's (as the moves say), owned by the placer.
  amaf: {
    index(move) {
      if (move === "pass") return -1;
      return move.length === 1 ? 2 * move[0] : 2 * move[1] + 1;
    },
    owners(s) {
      const out = new Uint8Array(2 * CELLS);
      for (let id = 0; id < CELLS; id++) {
        const c = s.cells[id];
        if (c) out[2 * id + (c === s.by[id] ? 0 : 1)] = s.by[id];
      }
      return out;
    },
  },

  // Stones labelled with their group sizes, and a stone in each pocket.
  piecesOf(s) {
    const a = analyze(s.board, s.cells);
    const out = [WHITE, BLACK].map((c) => ({ id: pocketOf(c), player: c }));
    for (let id = 0; id < CELLS; id++) {
      const c = s.cells[id];
      if (c) out.push({ id, player: c, label: String(a.size[a.group[id]]) });
    }
    return out;
  },
  // "d5" for your own color, "black d5" for the opponent's.
  moveText(s, move) {
    if (move === "pass") return "Pass";
    const cellName = (id) => s.board.cells[id].tags.name;
    if (move.length === 1) return cellName(move[0]);
    return `${colorName(colorOf(move[0]))} ${cellName(move[1])}`;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    if (this.legalMoves(s)[0] === "pass") return `${name(s.turn)} cannot place a stone and must pass.`;
    const a = analyze(s.board, s.cells);
    const left = leftOver(a, s.turn, -1);
    const own = colorName(s.turn), theirs = colorName(3 - s.turn);
    const tap = `Tap a cell for ${own}, or the ${theirs} pocket and then a cell.`;
    if (left === QUINT) return `${name(s.turn)} has a ${own} quint and wins after this turn. ${tap}`;
    if (left === QUART) return `${name(s.turn)} has a ${own} quart: grow it to a quint, or lose. ${tap}`;
    return `${name(s.turn)}: place a stone of either color. ${tap}`;
  },
  outcomeLines(s) {
    return [reasonText(s)];
  },
};

export const internals = { WHITE, BLACK, CELLS, pocketOf, analyze, placements };
