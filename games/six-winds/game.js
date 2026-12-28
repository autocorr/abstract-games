// Six Winds: unite your pieces, which all slide like hexagonal Rooks, but only
// in the directions still open to both players. No chance. Pure: no DOM.
//
// Hex-hex board. White moves first. Each player's pieces start on three
// alternate edges, all but the corners. Every line from such a cell ends on
// another edge of the same player, so no start allows a capture.
//
// A turn is one move [from, to]: a slide any distance in one of the six
// directions, up to the first piece, which is captured if it is an enemy. It
// takes that direction's arrow, one of six in the open. All are free again when
// five are taken, so that rounds are of odd length and the first and the last
// choice of a round alternate between the players.
//
// You win when all your pieces form one group (a single piece is one).
//
// The directions point to the board's corners, so the frame around the board is
// cut at the middle of each side: the part around a corner is lit while the
// arrow pointing there is left, and gray once it has been taken.
//
// Decisions the idea leaves open:
// - A move that unites both sides (by a capture) wins for the player moving.
// - A player with no move loses.
// - 50 turns in a row without a capture, both players' counted, are a draw. In
//   strong games such a run never came to 30.
// - Swap (pie rule, common/swap.js): at Black's first turn, Black may take over
//   White's opening. All pieces change color where they stand, and White moves.

import { hexHexBoard, hexHexFrame } from "../../common/board/hex.js";
import { extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones, SWAP } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { chooseMove } from "./ai.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;

// The board's edges and the arrows share these colors: an arrow left, and one taken.
const LEFT = "#3f9fe0", TAKEN = "#75808d";

const arrow = (degrees, fill) => svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
  `<circle cx="22.5" cy="22.5" r="20" fill="${fill}" stroke="#141414" stroke-width="1.5"/>` +
  `<path d="M10 22.500H33M24 13.500L34 22.500L24 31.500" transform="rotate(${-degrees} 22.500 22.500)" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

// The arrows, in the order of the board's directions; `short` is for the log.
const ARROWS = [["E", "East", "→"], ["NE", "Northeast", "↗"], ["NW", "Northwest", "↖"], ["W", "West", "←"], ["SW", "Southwest", "↙"], ["SE", "Southeast", "↘"]]
  .map(([key, name, short], i) => ({ key, name, short, image: arrow(60 * i, LEFT), takenImage: arrow(60 * i, TAKEN) }));
const ROUND = 5;   // this many taken, and all are free again
const QUIET_LIMIT = 50;   // this many turns in a row without a capture are a draw
const SAND = "#ffd890";

const FRAME_MARGIN = 0.2;   // how far the frame reaches past the outermost cell corners, in cells

function buildBoard(side) {
  const board = hexHexBoard(side), m = side - 1;
  // For the AI:
  board.arrows = ARROWS.map((a) => a.key);
  board.quietLimit = QUIET_LIMIT;
  // For each cell and direction, the cells of the line outward.
  board.lines = board.cells.map(({ id }) => board.dirs.map((_, d) => {
    const out = [];
    for (let to = board.step(id, d); to >= 0; to = board.step(to, d)) out.push(to);
    return out;
  }));
  board.starts = { [WHITE]: [], [BLACK]: [] };
  for (let k = 0; k < 6; k++) {
    const [q, r] = board.dirs[k], [dq, dr] = board.dirs[(k + 2) % 6];
    for (let i = 1; i < m; i++) board.starts[k % 2 ? BLACK : WHITE].push(board.at(q * m + i * dq, r * m + i * dr));
  }
  // For each direction, the frame from the middle of one side round the corner
  // to the middle of the next, drawn as a wedge under the cells.
  const sides = hexHexFrame(board, FRAME_MARGIN);
  const middle = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  board.frame = sides.map((side, d) => [middle(sides[(d + 5) % 6]), side[0], middle(side), side[2]]);
  return extendView(board, board.frame.flat());
}

// The arrow that the move takes.
export function arrowOf(board, [from, to]) {
  return ARROWS[board.lines[from].findIndex((l) => l.includes(to))];
}

function movesOf(s) {
  const { board, cells, taken, turn } = s, out = [];
  for (let from = 0; from < cells.length; from++) {
    if (cells[from] !== turn) continue;
    board.lines[from].forEach((line, d) => {
      if (taken.includes(ARROWS[d].key)) return;
      for (const to of line) {
        if (cells[to] !== turn) out.push([from, to]);
        if (cells[to]) break;
      }
    });
  }
  return out;
}

// The groups of `player`'s pieces.
export function groupCount(s, player) {
  const seen = new Set();
  let n = 0;
  s.cells.forEach((v, id) => {
    if (v !== player || seen.has(id)) return;
    n++;
    seen.add(id);
    const stack = [id];
    while (stack.length) {
      for (const nb of s.board.neighbours[stack.pop()]) {
        if (s.cells[nb] === player && !seen.has(nb)) { seen.add(nb); stack.push(nb); }
      }
    }
  });
  return n;
}

const left = (s) => ARROWS.filter((a) => !s.taken.includes(a.key));

function finish(s, winner, reason) {
  s.winner = winner;
  s.reason = reason;
  s.moves = [];
}

// Start the turn of s.turn, listing its moves or ending the game.
function beginTurn(s) {
  const p = s.turn, q = other(p);
  if (groupCount(s, q) <= 1) return finish(s, q, "united");
  if (groupCount(s, p) <= 1) return finish(s, p, "united");
  if (s.quiet >= QUIET_LIMIT) return finish(s, 0, "quiet");
  s.moves = movesOf(s);
  if (!s.moves.length) finish(s, q, "stuck");
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const listed = (names) => (names.length < 3 ? names.join(" or ") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);

export default withSwap({
  id: "six-winds",
  title: "Six Winds",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: [5, 6, 7, 8], default: 6 },
  },
  colorSchemes: { classic: { name: "Classic", cellFill: () => SAND } },
  marbles: Object.fromEntries(ARROWS.map((t) => [t.key, t])),

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board) {
    const s = {
      board,
      cells: new Uint8Array(board.size),
      taken: [],         // the arrows taken this round, in order
      turn: WHITE,
      moves: [],
      quiet: 0,          // turns since the last capture
      last: null,        // the last move
      winner: null,      // null while on, 0 drawn, else the winner
      reason: null,
    };
    for (const p of [WHITE, BLACK]) for (const id of board.starts[p]) s.cells[id] = p;
    beginTurn(s);
    return s;
  },
  clone: (s) => ({ ...s, cells: s.cells.slice(), taken: s.taken.slice() }),
  toMove: (s) => s.turn,
  legalMoves: (s) => s.moves,
  applyMove(s, move) {
    const [from, to] = move, arrow = arrowOf(s.board, move).key, captured = s.cells[to] !== 0;
    s.cells[to] = s.turn;
    s.cells[from] = 0;
    s.quiet = captured ? 0 : s.quiet + 1;
    s.taken.push(arrow);
    if (s.taken.length === ROUND) s.taken = [];
    s.last = move;
    s.turn = other(s.turn);
    beginTurn(s);
    return { arrow, captured };
  },
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  swapColours: swapStones,   // the moves stay: the player to move has the same cells as before
  // List the moves afresh on a position edited by hand.
  refresh(s) {
    Object.assign(s, { winner: null, reason: null });
    beginTurn(s);
    return s;
  },
  aiMove(s, { timeMs, iterations, rng }) {
    return chooseMove(s, { timeMs, maxNodes: iterations * 100, rng, canSwap: this.swapOffered(s) });
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((player, id) => { if (player) out.push({ id, player }); });
    return out;
  },
  markers: (s) => (s.last ? [{ id: s.last[0], kind: "dot" }, { id: s.last[1], kind: "ring" }] : []),
  boardDecor: (board) => board.frame.map((wedge, d) => ({ key: ARROWS[d].key, polygons: [wedge], fill: LEFT, stroke: "#0e0f13", width: 0.035 })),
  decorFills: (s) => Object.fromEntries(ARROWS.map(({ key }) => [key, s.taken.includes(key) ? TAKEN : LEFT])),
  chanceView: (s) => [{ title: "Arrows", taken: s.taken, left: left(s).map((a) => a.key), active: s.winner === null }],
  moveText(s, move, info) {
    if (move === SWAP) return "swapped";
    const [from, to] = move.map((id) => s.board.cells[id].tags.name);
    const captured = info ? info.captured : s.cells[move[1]] !== 0;
    return `${arrowOf(s.board, move).short} ${from}${captured ? "×" : "–"}${to}`;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    return `${PLAYERS[s.turn].name}: slide a piece ${listed(left(s).map((t) => t.name.toLowerCase()))}.`;
  },
  scoreSummary(s, p) {
    const pieces = s.cells.filter((v) => v === p).length;
    return { main: groupCount(s, p), sub: plural(pieces, "piece"), title: "Groups" };
  },
  outcomeLines(s) {
    if (s.reason === "quiet") return [`${QUIET_LIMIT} turns in a row passed without a capture.`];
    if (s.reason === "stuck") return [`${PLAYERS[other(s.winner)].name} has no legal move.`];
    return [`${PLAYERS[s.winner].name}'s pieces form one group.`];
  },
});
