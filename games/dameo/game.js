// Dameo: Christian Freeling's checkers game (2000) with linear movement and
// straight captures. Pure: no DOM.
//
// 8x8 board, White first, moving up the board. Each side starts with 18 men
// in a trapezoid: its whole first rank, the middle six squares of its second
// and the middle four of its third.
//
// A man moves one square straight or diagonally forward onto an empty
// square. Linear movement: an unbroken line of your men along one of those
// directions may move together one square along that line, provided the
// square in front of its head is empty. The line moves as if its rear man
// jumped to that square, so it is written [rear, front] like a step. A line
// is men only; a king stops it. A king moves any distance in any of the
// eight directions.
//
// All captures are straight (along ranks and files). A man captures by
// jumping an adjacent opposing piece in any of the four directions onto the
// empty square beyond. A king captures by jumping a single opposing piece any
// distance away, landing on any empty square beyond it. Captured pieces stay
// on the board until the end of the turn: they may not be jumped twice and
// block the way, but the mover's starting square counts as empty.
//
// Capturing is compulsory, and you must take a route that captures the most
// pieces (kings and men count the same). A man promotes only when it ends its
// turn on the far rank; passing over it mid-capture does not.
//
// Moves are cell paths: [from, to] for a step, line move or king slide,
// [from, l1, l2, ...] for captures, each landing one jump on from the last.
//
// You win if your opponent has no legal move (no pieces, or blocked). The
// game is drawn when each side has a single king and nothing else (unless
// the player to move can capture), or after 25 moves each (QUIET_LIMIT
// plies) with only kings moving and no capture.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const WHITE = 1, BLACK = 2;
const KING = 4;                // bit set on a crowned piece's cell value
const N = 8;
const QUIET_LIMIT = 50;

const PLAYERS = {
  [WHITE]: WHITE_PLAYER,
  [BLACK]: BLACK_PLAYER,
};

// Board colors from Lichess's default boards.
const colorSchemes = {
  brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
  blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
};

// Checkers drawn as images a full cell wide (45-unit square, as the Cburnett
// pieces): a disc with a gray inner ring; a king has a gold ring with a gold
// star inside it instead. The same pieces as Turkish Checkers.
const GOLD = "#d4a017";
const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 3.4 : 8;
  return `${(22.5 + r * Math.cos(a)).toFixed(2)},${(23 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
function checker(player, king) {
  const { fill } = PLAYERS[player];
  const edge = player === WHITE ? "#0e0f13" : "#000";
  const inner = player === WHITE ? "#9a9a96" : "#5a5e66";
  const crown = king
    ? `<circle cx="22.5" cy="22.5" r="12" fill="none" stroke="${GOLD}" stroke-width="2"/>` +
      `<polygon points="${STAR}" fill="${GOLD}" stroke="${GOLD}" stroke-width="1" stroke-linejoin="round"/>`
    : `<circle cx="22.5" cy="22.5" r="11" fill="none" stroke="${inner}" stroke-width="1.5"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<circle cx="22.5" cy="22.5" r="17.5" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>${crown}</svg>`;
  return svgImage(svg);
}
const IMAGES = {
  [WHITE]: checker(WHITE, false), [WHITE | KING]: checker(WHITE, true),
  [BLACK]: checker(BLACK, false), [BLACK | KING]: checker(BLACK, true),
};
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured piece's square

const other = (p) => 3 - p;
const at = (col, row) => row * N + col;
const colOf = (id) => id % N;
const rowOf = (id) => (id - (id % N)) / N;
const farRow = (p) => (p === WHITE ? N - 1 : 0);
const ownerOf = (v) => v & 3;

// Directions as [dc, dr]; index ^ 1 is the opposite direction. The first
// four are straight (captures), all eight are king moves.
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]];
// Directions a man of each player moves in: straight and diagonally forward.
const MAN_DIRS = { [WHITE]: [0, 4, 7], [BLACK]: [1, 5, 6] };

// STEP[id * 8 + d]: the square one step from id in direction d, or -1.
const STEP = new Int8Array(N * N * 8);
for (let id = 0; id < N * N; id++) {
  for (let d = 0; d < 8; d++) {
    const c = colOf(id) + DIRS[d][0], r = rowOf(id) + DIRS[d][1];
    STEP[id * 8 + d] = c < 0 || c >= N || r < 0 || r >= N ? -1 : at(c, r);
  }
}
const step = (id, d) => STEP[id * 8 + d];

// All capture routes for `player`, longest only (by pieces captured).
function captureRoutes(cells, player) {
  let best = 0;
  let routes = [];
  const opp = other(player);
  const jumped = new Uint8Array(N * N);
  // Extend `path` (ending at `from`, where the piece now stands) with
  // further jumps; `n` captured so far. Jumped pieces stay on the board.
  function extend(from, king, path, n) {
    let extended = false;
    for (let d = 0; d < 4; d++) {
      let sq = step(from, d);
      if (king) while (sq >= 0 && cells[sq] === 0) sq = step(sq, d);
      if (sq < 0 || ownerOf(cells[sq]) !== opp || jumped[sq]) continue;
      let land = step(sq, d);
      if (land < 0 || cells[land] !== 0) continue;
      jumped[sq] = 1;
      do {
        path.push(land);
        extend(land, king, path, n + 1);
        path.pop();
        land = king ? step(land, d) : -1;
      } while (land >= 0 && cells[land] === 0);
      jumped[sq] = 0;
      extended = true;
    }
    if (!extended && n > 0) {
      if (n > best) { best = n; routes = []; }
      if (n === best) routes.push(path.slice());
    }
  }
  for (let id = 0; id < N * N; id++) {
    const v = cells[id];
    if (ownerOf(v) !== player) continue;
    cells[id] = 0;              // the mover's own square is vacant while it moves
    extend(id, (v & KING) !== 0, [id], 0);
    cells[id] = v;
  }
  return routes;
}

function quietMoves(cells, player) {
  const out = [];
  for (let id = 0; id < N * N; id++) {
    if (ownerOf(cells[id]) !== player) continue;
    if (cells[id] & KING) {
      for (let d = 0; d < 8; d++) {
        for (let sq = step(id, d); sq >= 0 && cells[sq] === 0; sq = step(sq, d)) out.push([id, sq]);
      }
    } else {
      // A single man, or the line of men starting here: the first square
      // past the line's head.
      for (const d of MAN_DIRS[player]) {
        let sq = step(id, d);
        while (sq >= 0 && cells[sq] === player) sq = step(sq, d);
        if (sq >= 0 && cells[sq] === 0) out.push([id, sq]);
      }
    }
  }
  return out;
}

function generateMoves(cells, player) {
  const caps = captureRoutes(cells, player);
  return caps.length ? caps : quietMoves(cells, player);
}

// The squares of the pieces a path captures, in order: for each leg, the
// opposing piece between its ends (none on a step, line move or slide).
function capturedBy(cells, path) {
  const out = [];
  const opp = other(ownerOf(cells[path[0]]));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const dc = Math.sign(colOf(b) - colOf(a)), dr = Math.sign(rowOf(b) - rowOf(a));
    for (let sq = at(colOf(a) + dc, rowOf(a) + dr); sq !== b; sq = at(colOf(sq) + dc, rowOf(sq) + dr)) {
      if (ownerOf(cells[sq]) === opp) { out.push(sq); break; }
    }
  }
  return out;
}

// The squares a line move passes along, from its rear to the square it
// moves into; just [from, to] for a single step.
function lineOf(path) {
  const [a, b] = path;
  const dc = Math.sign(colOf(b) - colOf(a)), dr = Math.sign(rowOf(b) - rowOf(a));
  const out = [a];
  for (let sq = a; sq !== b;) { sq = at(colOf(sq) + dc, rowOf(sq) + dr); out.push(sq); }
  return out;
}

function countPieces(cells, player) {
  let men = 0, kings = 0;
  for (const v of cells) {
    if (ownerOf(v) !== player) continue;
    if (v & KING) kings++; else men++;
  }
  return { men, kings };
}

function applyPath(s, path) {
  const p = s.turn;
  const from = path[0], to = path[path.length - 1];
  const piece = s.cells[from];
  const captured = capturedBy(s.cells, path);
  for (const sq of captured) s.cells[sq] = 0;
  s.cells[from] = 0;
  let promoted = false;
  if (!(piece & KING) && rowOf(to) === farRow(p)) {
    s.cells[to] = piece | KING;
    promoted = true;
  } else {
    s.cells[to] = piece;
  }
  s.quiet = captured.length || !(piece & KING) ? 0 : s.quiet + 1;
  s.last = captured.length || piece & KING ? path.slice() : lineOf(path);
  s.captured = captured;
  s.turn = other(p);
  s.moves = null;
  const mine = countPieces(s.cells, p), theirs = countPieces(s.cells, other(p));
  const moves = generateMovesFor(s);
  if (!moves.length) {
    s.winner = p;
    s.reason = theirs.kings + theirs.men ? "blocked" : "captured";
  } else if (mine.kings === 1 && theirs.kings === 1 && !mine.men && !theirs.men &&
             !capturedBy(s.cells, moves[0]).length) {
    s.winner = 0; s.reason = "kings";
  } else if (s.quiet >= QUIET_LIMIT) {
    s.winner = 0; s.reason = "quiet";
  }
  return { captured, promoted };
}

function generateMovesFor(s) {
  if (!s.moves) s.moves = generateMoves(s.cells, s.turn);
  return s.moves;
}

const game = {
  id: "dameo",
  title: "Dameo",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes,
  schemesInText: true,

  createBoard: cachedBoards(() => "8", () => squareBoard({ cols: N, look: "lichess" })),

  initialState(board) {
    const cells = new Uint8Array(N * N);
    for (let r = 0; r < 3; r++) {
      for (let c = r; c < N - r; c++) {
        cells[at(c, r)] = WHITE;
        cells[at(c, N - 1 - r)] = BLACK;
      }
    }
    return {
      board,
      cells,
      turn: WHITE,
      quiet: 0,         // plies of king moves since a capture or a man moving
      moves: null,      // cached legal moves for the player to move
      last: null,       // the squares to mark for the last move
      captured: [],     // squares of the pieces it captured
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,
    };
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

  // "c3–c4" for a step, line move or slide, "c3×c5×e5" for captures, "=K"
  // on promotion.
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    const piece = s.cells[move[0]];
    const capture = capturedBy(s.cells, move).length > 0;
    const promotes = !(piece & KING) && rowOf(move[move.length - 1]) === farRow(s.turn);
    return move.map(name).join(capture ? "×" : "–") + (promotes ? "=K" : "");
  },

  turnHint(s) {
    const moves = generateMovesFor(s);
    const name = PLAYERS[s.turn].name;
    if (moves.length && capturedBy(s.cells, moves[0]).length) {
      const n = moves[0].length - 1;
      return `${name} must capture ${n === 1 ? "a piece" : `${n} pieces`}.`;
    }
    return `${name} to move.`;
  },

  scoreSummary(s, player) {
    const { men, kings } = countPieces(s.cells, player);
    const parts = [`${men} ${men === 1 ? "man" : "men"}`];
    if (kings) parts.push(`${kings} ${kings === 1 ? "king" : "kings"}`);
    return { sub: parts.join(", "), title: `${PLAYERS[player].name} promotes on rank ${farRow(player) + 1}` };
  },

  outcomeLines(s) {
    const winner = s.winner ? PLAYERS[s.winner].name : null;
    const loser = s.winner ? PLAYERS[other(s.winner)].name : null;
    switch (s.reason) {
      case "captured": return [`${winner} captured every ${loser.toLowerCase()} piece.`];
      case "blocked": return [`${loser} has no legal move.`];
      case "kings": return ["A single king each."];
      case "quiet": return ["25 moves each with only kings moving and no capture."];
    }
    return [];
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, KING, QUIET_LIMIT, captureRoutes, capturedBy };
