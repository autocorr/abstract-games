// Polypods, by Dale Walton: the base game, from the designer's rules sheet
// (revised 2026-03-27). Pure: no DOM.
//
// Board: points of the snub square grid (board.js). A player's connected
// pieces are a polypod. A piece is a foot with one friendly neighbor or
// none, or with exactly two that are neighbors of each other; otherwise it is
// a core. A polypod lives while it has at least as many feet as cores.
//
// A turn places a piece ([id]) or passes ("pass"). Enemy feet next to the
// mover's cores are replaced by remains, which block their points for good;
// pieces are cores or feet anew; then an enemy polypod with more cores than
// feet is removed, leaving no remains. A placement may not lose the mover any
// piece. The game ends when both pass in a row: most cores win, then most
// empty points next to one's own pieces only, or else it is a draw.
//
// Read as Abstract Play's implementation does (abstract-play/gameslib,
// src/games/polypods.ts), where the sheet leaves room:
//   - A piece may never be placed next to an enemy core, even where it would
//     be a core at once: it arrives as a foot. So no core is ever next to an
//     enemy piece after a turn.
//   - Points with remains are not empty, so they don't count in the tiebreak.
//
// The game always ends: a removal leaves at least one more remains, so there
// are finitely many, and between two of them pieces are only added.

import { cachedBoards } from "../../common/engine.js";
import { mcts } from "../../common/ai/mcts.js";
import { randInt } from "../../common/rng.js";
import { snubBoard } from "./board.js";
import { REMAINS, allCores, canPlace, placements, place, scores, ownEmpties, tiebreak } from "./position.js";

const GREEN = 1, WHITE = 2;
const PLAYERS = {
  [GREEN]: { name: "Green", fill: "#238b10", mark: "#ffffff" },
  [WHITE]: { name: "White", fill: "#f8f8f5", mark: "#0e0f13" },
};
const PASS = "pass";
const LAST = "#d8483e";
const LINE = "#3a3f4a";     // the renderer's grid lines
const REMAINS_FILL = "#16171b";
// Diameters in edge lengths. A core has two rings, as on the sheet.
const FOOT_SIZE = 0.68, CORE_SIZE = 0.9, RINGS = [0.6, 0.3], EMPTY_SIZE = 0.24;

const other = (p) => 3 - p;

const SAND = {
  name: "Sand", cellFill: () => "transparent",
  frame: "#f0dccb", triangle: "#e5c3b7", square: "#e9ccb0",
};

// [Green's, White's] cores, and with those level the tiebreak's points.
// -> the difference that decides, Green's less White's
function lead(board, cells, core) {
  const [a, b] = scores(cells, core);
  if (a !== b) return a - b;
  const [c, d] = tiebreak(board, cells);
  return Math.sign(c - d) / 2;
}
const winnerOf = (diff) => (diff > 0 ? GREEN : diff < 0 ? WHITE : 0);

function applyMove(s, move) {
  const p = s.turn;
  s.turn = other(p);
  if (move === PASS) {
    s.last = null;
    if (++s.passes === 2) {
      s.over = true;
      s.winner = winnerOf(lead(s.board, s.cells, s.core));
    }
    return null;
  }
  s.passes = 0;
  s.last = { placed: move[0], ...place(s.board, s.cells, s.core, move[0], p) };
  return s.last;
}

// Random placements on `s` until neither player has one.
// -> lead() of the end
function fill(s, rng) {
  const { board, cells, core } = s;
  let p = s.turn, stuck = 0;
  const empty = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
  while (stuck < 2) {
    let left = empty.length;
    stuck++;
    while (left) {
      const k = randInt(rng, left), id = empty[k];
      left--;
      if (canPlace(board, cells, core, id, p)) {
        empty[k] = empty[empty.length - 1];
        empty.pop();
        for (const e of place(board, cells, core, id, p).dead) empty.push(e);
        stuck = 0;
        break;
      }
      empty[k] = empty[left];
      empty[left] = id;
    }
    p = other(p);
  }
  return lead(board, cells, core);
}

function playout(s, rng) {
  if (!s.over) {
    s.winner = winnerOf(fill(s, rng));
    s.over = true;
  }
  return s.winner;
}

const nameOf = (s, id) => s.board.cells[id].tags.name;

const game = {
  id: "polypods",
  title: "Polypods",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: [6, 8, 10], default: 8 },
  },
  colorSchemes: { sand: SAND },

  createBoard: cachedBoards((o) => o.size, ({ size }) => snubBoard(size)),
  initialState: (board) => ({
    board,
    cells: new Uint8Array(board.size),
    core: new Uint8Array(board.size),
    turn: GREEN,
    passes: 0,
    over: false,
    winner: null,   // 0: a draw
    last: null,     // the last placement: { placed, eaten, dead }
  }),
  clone: (s) => ({ ...s, cells: s.cells.slice(), core: s.core.slice() }),
  toMove: (s) => s.turn,
  legalMoves(s) {
    if (s.over) return [];
    return [...placements(s.board, s.cells, s.core, s.turn).map((id) => [id]), PASS];
  },
  applyMove,
  outcome: (s) => (s.over ? { winner: s.winner } : null),
  playout,
  amaf: { index: (move) => (move === PASS ? -1 : move[0]), owners: (s) => s.cells },

  placementAid: true,
  moveLabels: { [PASS]: "Pass" },
  boardDecor(board, scheme) {
    const { frame, triangle, square } = scheme || SAND;
    return [
      { polygons: [board.frame], fill: frame },
      { polygons: [board.rim.map((id) => [board.cells[id].x, board.cells[id].y])], fill: square, stroke: LINE, width: 0.07 },
      { polygons: board.triangles, fill: triangle, stroke: LINE, width: 0.03, tiles: true },
    ];
  },
  // Feet are plain discs and cores larger ones with two rings; remains are
  // small squares. Once the game is over with the cores level, small discs
  // show the empty points that count.
  piecesOf(s) {
    const { cells, core, board } = s, out = [];
    for (let id = 0; id < cells.length; id++) {
      const player = cells[id];
      if (!player) continue;
      if (player === REMAINS) {
        out.push({ id, player: null, fill: REMAINS_FILL, shadow: false, bar: { width: 0.26, height: 0.26 } });
        continue;
      }
      out.push({ id, player, size: core[id] ? CORE_SIZE : FOOT_SIZE });
      if (core[id]) for (const size of RINGS) out.push({ id, player, size, shadow: false });
    }
    const [a, b] = scores(cells, core);
    if (s.over && a === b) {
      ownEmpties(board, cells).forEach((player, id) => { if (player) out.push({ id, player, size: EMPTY_SIZE }); });
    }
    return out;
  },
  // A dot on the last piece placed, and rings where pieces were removed.
  markers(s) {
    if (!s.last) return [];
    return [
      { id: s.last.placed, kind: "dot", color: LAST },
      ...[...s.last.eaten, ...s.last.dead].map((id) => ({ id, kind: "ring", color: LAST, size: FOOT_SIZE })),
    ];
  },
  moveText(s, move, info) {
    if (move === PASS) return "Pass";
    const n = info ? info.eaten.length + info.dead.length : 0;
    return n ? `${nameOf(s, move[0])} ×${n}` : nameOf(s, move[0]);
  },
  turnHint(s) {
    if (s.over) return "";
    const name = PLAYERS[s.turn].name;
    const stuck = !placements(s.board, s.cells, s.core, s.turn).length;
    if (stuck) return `${name} cannot place a piece and must pass.`;
    if (s.passes) return `${PLAYERS[other(s.turn)].name} passed: ${name} places a piece, or passes to end the game.`;
    return `${name} places a piece or passes.`;
  },
  scoreSummary(s, p) {
    const feet = s.cells.reduce((n, c, id) => n + (c === p && !s.core[id] ? 1 : 0), 0);
    return { main: scores(s.cells, s.core)[p - 1], sub: `${feet} ${feet === 1 ? "foot" : "feet"}`, title: "Cores, and feet. Most cores win." };
  },
  outcomeLines(s) {
    const [a, b] = scores(s.cells, s.core), lines = [`Cores: Green ${a}, White ${b}.`];
    if (a === b) {
      const [c, d] = tiebreak(s.board, s.cells);
      lines.push(`Empty points next to one color only: Green ${c}, White ${d}.`);
    }
    return lines;
  },
};

// The AI passes at once when that ends the game in its favor, and otherwise
// searches.
const searchGame = { ...game };
game.aiMove = (s, opts) => {
  if (s.passes && winnerOf(lead(s.board, s.cells, s.core)) === s.turn) return PASS;
  return mcts(searchGame, s, opts);
};

export default game;

export const internals = { GREEN, WHITE, searchGame, fill, lead, allCores };
