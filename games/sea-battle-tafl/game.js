// Sea Battle Tafl: Adam Bartley's revision of the Norse game Tafl, as given
// in A New Book of Classic Board Games. Pure: no DOM.
//
// 9x9 board. Black (16 attackers) moves first; White has 8 defenders around
// the treasure ship on the center square. Every piece moves like a Rook:
// any number of empty squares along a rank or file.
//
// Captures are custodial and made only by the moving piece: an enemy piece
// (not the treasure ship) between the piece that moved and a friendly piece
// on the far side, along a rank or file, is removed. Moving into such a
// sandwich is safe. The treasure ship is unarmed: it neither captures nor
// helps capture. It is captured only when attackers stand on all four sides
// of it.
//
// Black wins by capturing the treasure ship, or by enclosing every white
// piece so that none can reach the edge. White wins when the treasure ship
// reaches an edge square. You lose if you cannot move. A position repeated a
// third time (since the last capture) loses for White. As a fixed limit for
// play without a draw agreement, the game is drawn after 100 moves each
// (QUIET_LIMIT plies) without a capture.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { chooseMove } from "./ai.js";
import { N, BLACK, WHITE, SHIP, TREASURE, QUIET_LIMIT, LINES, at, ownerOf, onEdge, sandwiched, surrounded, enclosed } from "./rules.js";

const PLAYERS = {
  [BLACK]: BLACK_PLAYER,
  [WHITE]: WHITE_PLAYER,
};

const colorSchemes = {
  sea: { name: "Sea", cellFill: () => "#62ade8" },
};

// Pieces drawn as images a full cell wide (45-unit square), in the style of
// Turkish Checkers: a disc with a gray inner ring; the treasure ship has a
// gold ring with a gold star inside it instead.
const GOLD = "#d4a017";
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 3.4 : 8;
  return `${(22.5 + r * Math.cos(a)).toFixed(2)},${(23 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
function piece(player, ship) {
  const { fill } = PLAYERS[player];
  const edge = player === WHITE ? "#0e0f13" : "#000";
  const inner = player === WHITE ? "#9a9a96" : "#5a5e66";
  const mark = ship
    ? `<circle cx="22.5" cy="22.5" r="12" fill="none" stroke="${GOLD}" stroke-width="2"/>` +
      `<polygon points="${STAR}" fill="${GOLD}" stroke="${GOLD}" stroke-width="1" stroke-linejoin="round"/>`
    : `<circle cx="22.5" cy="22.5" r="11" fill="none" stroke="${inner}" stroke-width="1.5"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<circle cx="22.5" cy="22.5" r="17.5" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>${mark}</svg>`;
  return svgImage(svg);
}
const IMAGES = {
  [BLACK]: piece(BLACK, false),
  [WHITE]: piece(WHITE, false),
  [TREASURE]: piece(WHITE, true),
};
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured piece's square

const other = (p) => 3 - p;

// Attacker squares, as [col, row]: four arrowheads pointing at the center.
const ATTACKERS = [
  [4, 8], [4, 7], [1, 7], [7, 7], [2, 6], [6, 6],
  [0, 4], [1, 4], [7, 4], [8, 4],
  [2, 2], [6, 2], [4, 1], [1, 1], [7, 1], [4, 0],
];

function generateMoves(cells, player) {
  const out = [];
  for (let id = 0; id < N * N; id++) {
    if (ownerOf(cells[id]) !== player) continue;
    for (const line of LINES[id]) {
      for (const to of line) {
        if (cells[to]) break;
        out.push([id, to]);
      }
    }
  }
  return out;
}

// The squares of the pieces captured by the piece that has just moved to
// `to` (cells already updated).
function capturesAt(cells, to) {
  const out = [0, 1, 2, 3].map((d) => sandwiched(cells, to, d)).filter((id) => id >= 0);
  if (cells[to] === BLACK) {
    const ship = cells.indexOf(TREASURE);
    if (surrounded(cells, ship) && LINES[to].some((line) => line[0] === ship)) out.push(ship);
  }
  return out;
}

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

function generateMovesFor(s) {
  if (!s.moves) s.moves = generateMoves(s.cells, s.turn);
  return s.moves;
}

function applyPath(s, [from, to]) {
  const p = s.turn;
  const mover = s.cells[from];
  s.cells[from] = 0;
  s.cells[to] = mover;
  const captured = capturesAt(s.cells, to);
  const shipTaken = captured.some((id) => s.cells[id] & SHIP);
  for (const id of captured) s.cells[id] = 0;
  s.quiet = captured.length ? 0 : s.quiet + 1;
  s.last = [from, to];
  s.captured = captured;
  s.turn = other(p);
  s.moves = null;
  const key = positionKey(s);
  if (captured.length) s.seen = [key];
  else s.seen = [...s.seen, key];
  if (shipTaken) {
    s.winner = BLACK; s.reason = "taken";
  } else if (mover & SHIP && onEdge(to)) {
    s.winner = WHITE; s.reason = "escaped";
  } else if (p === BLACK && enclosed(s.cells)) {
    s.winner = BLACK; s.reason = "enclosed";
  } else if (!generateMovesFor(s).length) {
    s.winner = p; s.reason = "blocked";
  } else if (s.seen.filter((k) => k === key).length >= 3) {
    s.winner = BLACK; s.reason = "repeated";
  } else if (s.quiet >= QUIET_LIMIT) {
    s.winner = 0; s.reason = "quiet";
  }
  return { captured };
}

function countPieces(cells, player) {
  let n = 0;
  for (const v of cells) if (ownerOf(v) === player && !(v & SHIP)) n++;
  return n;
}

const game = {
  id: "sea-battle-tafl",
  title: "Sea Battle Tafl",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes,

  createBoard: cachedBoards(() => "9", () => squareBoard({ cols: N })),

  initialState(board) {
    const cells = new Uint8Array(N * N);
    for (const [c, r] of ATTACKERS) cells[at(c, r)] = BLACK;
    for (let c = 3; c <= 5; c++) for (let r = 3; r <= 5; r++) cells[at(c, r)] = WHITE;
    cells[at(4, 4)] = TREASURE;
    const s = {
      board,
      cells,
      turn: BLACK,
      quiet: 0,         // plies since a capture
      seen: [],         // position keys since the last capture, for repetition
      moves: null,      // cached legal moves for the player to move
      last: null,       // the last move, [from, to]
      captured: [],     // squares of the pieces it captured
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.winner === null ? generateMovesFor(s) : [];
  },

  applyMove(s, move) {
    return applyPath(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: ownerOf(v), image: IMAGES[v] }); });
    return out;
  },

  markers(s) {
    const out = [];
    if (s.last) for (const id of s.last) out.push({ id, kind: "tint" });
    for (const id of s.captured) out.push({ id, kind: "tint", color: CAPTURED });
    return out;
  },

  // "e2–e4", with "×e5" for each piece captured.
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    const t = this.clone(s);
    t.cells[move[1]] = t.cells[move[0]];
    t.cells[move[0]] = 0;
    return `${name(move[0])}–${name(move[1])}` + capturesAt(t.cells, move[1]).map((id) => `×${name(id)}`).join("");
  },

  turnHint(s) {
    return `${PLAYERS[s.turn].name} to move.`;
  },

  scoreSummary(s, player) {
    const n = countPieces(s.cells, player);
    const sub = player === BLACK
      ? `${n} ${n === 1 ? "attacker" : "attackers"}`
      : `${n} ${n === 1 ? "defender" : "defenders"} and the treasure ship`;
    const title = player === BLACK ? "Black captures the treasure ship to win" : "White escapes with the treasure ship to win";
    return { sub, title };
  },

  aiMove(s, { timeMs, iterations, rng }) {
    return chooseMove(s, { timeMs, maxNodes: iterations * 100, rng });
  },

  outcomeLines(s) {
    switch (s.reason) {
      case "taken": return ["Black surrounded the treasure ship on all four sides."];
      case "escaped": return ["The treasure ship escaped to the edge of the board."];
      case "enclosed": return ["Black enclosed every white piece."];
      case "blocked": return [`${PLAYERS[s.turn].name} has no legal move.`];
      case "repeated": return ["The same position came up a third time, which loses for White."];
      case "quiet": return ["100 moves each without a capture."];
    }
    return [];
  },
};

export default game;
