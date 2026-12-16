// Trike (Alek Erickson, 2020): trap the shared pawn among more of your
// stones than your opponent's. Pure: no DOM.
//
// The board is a triangle of hexagons (common/board/hex.js). A neutral pawn
// always stands on a stone.
//
// Opening: Black places a black stone on any cell, with the pawn on it. With
// the swap (pie) rule (common/swap.js) White then either takes the opening
// over, making that stone White's, after which Black moves; or plays on as
// White. This is the published rule (one player places a stone and the
// pawn, the other chooses a color, and the color the opening stone is not
// moves next) with the opening stone's color fixed by symmetry.
//
// A turn: place a stone of your color on an empty cell in a straight line
// from the pawn, with no stone between, and move the pawn onto it. A move is
// [cell]. Passing is not allowed.
//
// End: the pawn's cell has no empty neighbor (so the player to move has no
// move). Each player scores their stones on the pawn's cell and its
// neighbors. A cell has 2, 4 or 6 neighbors, so the total is odd and there
// are no draws.

import { triangleBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const SIZES = [7, 10, 13];

// The pawn, as in the published game: yellow, standing on its stone.
const PAWN_IMAGE = svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<g fill="#ffd23f" stroke="#7a5200" stroke-width="4" stroke-linejoin="round">
<path d="M26 84 C26 74 34 70 40 68 C42 58 40 50 36 46 L64 46 C60 50 58 58 60 68 C66 70 74 74 74 84 Z"/>
<ellipse cx="50" cy="46" rx="17" ry="5"/>
<circle cx="50" cy="28" r="15"/>
</g>
<ellipse cx="45" cy="23" rx="5" ry="4" fill="#fff6c8"/>
</svg>`);

// Hexes shaded by ring, darkest at the edge, as on the book's board.
const EDGE = [0x5f, 0xbc, 0xd3], CENTER = [0xd7, 0xee, 0xf4];
const hex2 = (v) => Math.round(v).toString(16).padStart(2, "0");
function ringFill(cell, n) {
  const rings = Math.floor((n - 1) / 3);   // the ring of the center cell(s)
  const t = rings ? Math.min(...cell.coord.d) / rings : 0;
  return "#" + EDGE.map((e, k) => hex2(e + (CENTER[k] - e) * t)).join("");
}

function buildBoard({ size }) {
  const board = triangleBoard(size);
  // Rays out of each cell, one per direction, as flat lists of cell ids.
  board.rays = board.cells.map((c) => board.dirs.map((_, d) => {
    const ray = [];
    for (let id = board.step(c.id, d); id >= 0; id = board.step(id, d)) ray.push(id);
    return ray;
  }).filter((ray) => ray.length));
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The pawn is trapped: no empty neighbor.
function trapped(board, cells, at) {
  for (const n of board.neighbours[at]) if (!cells[n]) return false;
  return true;
}

// Stones of each color on the pawn's cell and around it.
function scores(board, cells, at) {
  const t = [0, 0, 0];
  t[cells[at]]++;
  for (const n of board.neighbours[at]) t[cells[n]]++;
  return t;
}

// The empty cells the pawn can reach from `at`, written to `out`; returns
// how many.
function destinations(board, cells, at, out) {
  let k = 0;
  for (const ray of board.rays[at]) {
    for (const id of ray) {
      if (cells[id]) break;
      out[k++] = id;
    }
  }
  return k;
}

// Random play to the end, with one step of sense: take a move that traps
// the pawn and wins, and avoid one that traps it and loses while there is
// another.
function playout(s, rng) {
  if (s.winner) return s.winner;
  const { board, cells } = s;
  const dest = new Int32Array(board.size);
  let at = s.pawn, turn = s.turn;
  if (at < 0) {
    at = Math.floor(rng() * board.size);
    cells[at] = turn;
    turn = 3 - turn;
  }
  for (;;) {
    const k = destinations(board, cells, at, dest);
    if (!k) break;
    let pick = -1, safe = 0;
    for (let i = 0; i < k; i++) {
      const id = dest[i];
      cells[id] = turn;
      if (trapped(board, cells, id)) {
        const t = scores(board, cells, id);
        if (t[turn] > t[3 - turn]) { pick = id; cells[id] = 0; break; }
      } else {
        dest[safe++] = id;   // keep it; safe <= i, so nothing unread is lost
      }
      cells[id] = 0;
    }
    // With no safe move nothing was overwritten, and every move loses.
    if (pick < 0) pick = dest[Math.floor(rng() * (safe || k))];
    cells[pick] = turn;
    at = pick;
    turn = 3 - turn;
  }
  const t = scores(board, cells, at);
  s.pawn = at;
  s.winner = t[BLACK] > t[WHITE] ? BLACK : WHITE;
  return s.winner;
}

// The cells the pawn can move to.
function reachable(s) {
  const dest = new Int32Array(s.board.size);
  return Array.from(dest.subarray(0, destinations(s.board, s.cells, s.pawn, dest)));
}

function place(s, id) {
  const from = s.pawn;
  s.cells[id] = s.turn;
  s.pawn = id;
  s.turn = 3 - s.turn;
  if (trapped(s.board, s.cells, id)) {
    const t = scores(s.board, s.cells, id);
    s.winner = t[BLACK] > t[WHITE] ? BLACK : WHITE;
  }
  return { from };
}

const name = (p) => PLAYERS[p].name;

export default withSwap({
  id: "trike",
  title: "Trike",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: SIZES, default: 10 },
  },
  colorSchemes: {
    sea: { name: "Sea", cellFill: (cell) => ringFill(cell, cell.coord.d.reduce((a, b) => a + b) + 1) },
  },

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      pawn: -1,
      turn: BLACK,
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner) return [];
    if (s.pawn < 0) return s.board.moves.slice();
    return reachable(s).map((id) => s.board.moves[id]);
  },
  applyMove(s, move) {
    return place(s, move[0]);
  },
  swapColours: swapStones,
  outcome(s) {
    return s.winner ? { winner: s.winner } : null;
  },

  // No RAVE: who owns a cell says little about the move that placed it
  // there (it lost every game of a match against plain UCT).
  playout,

  // The stones, and the pawn on its stone.
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out.push({ id, player: s.cells[id] });
    if (s.pawn >= 0) out.push({ id: s.pawn, player: null, fill: "none", image: PAWN_IMAGE, imageSize: [0.8, 0.8] });
    return out;
  },
  // A ring on the stone the pawn last left, and where it can go next; at the end,
  // the cells that score.
  markers(s, move, info) {
    const out = [];
    if (info && info.from >= 0) out.push({ id: info.from, kind: "ring" });
    if (s.winner) {
      for (const id of [s.pawn, ...s.board.neighbours[s.pawn]]) out.push({ id, kind: "tint", color: "rgba(255, 210, 63, 0.45)" });
    } else if (s.pawn >= 0) {
      for (const id of reachable(s)) out.push({ id, kind: "target" });
    }
    return out;
  },
  scoreSummary(s, player) {
    if (!s.winner) return { sub: name(player) };
    const t = scores(s.board, s.cells, s.pawn);
    return { main: t[player], sub: name(player), title: `${name(player)}'s stones on and around the pawn` };
  },
  outcomeLines(s) {
    const t = scores(s.board, s.cells, s.pawn);
    return [`${name(BLACK)} ${t[BLACK]}, ${name(WHITE)} ${t[WHITE]} on and around the pawn.`];
  },
  turnHint(s) {
    if (s.winner) return "";
    if (s.pawn < 0) return `${name(s.turn)}: place a stone and the pawn on any cell.`;
    return `${name(s.turn)}: place a stone in line with the pawn; the pawn moves onto it.`;
  },
});

export const internals = { scores, trapped, ringFill };
