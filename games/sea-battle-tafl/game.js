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
import { mcts } from "../../common/ai/mcts.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const BLACK = 1, WHITE = 2;
const SHIP = 4;                // bit set on the treasure ship's cell value
const N = 9;
const CENTER = 4 * N + 4;
const QUIET_LIMIT = 200;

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
  [WHITE | SHIP]: piece(WHITE, true),
};
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured piece's square

const other = (p) => 3 - p;
const at = (col, row) => row * N + col;
const colOf = (id) => id % N;
const rowOf = (id) => (id - (id % N)) / N;
const ownerOf = (v) => v & 3;
const onEdge = (id) => colOf(id) === 0 || colOf(id) === N - 1 || rowOf(id) === 0 || rowOf(id) === N - 1;

const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];

// The square one step from `id` in direction d, or -1 off the board.
function step(id, d) {
  const c = colOf(id) + DIRS[d][0], r = rowOf(id) + DIRS[d][1];
  return c < 0 || c >= N || r < 0 || r >= N ? -1 : at(c, r);
}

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
    for (let d = 0; d < 4; d++) {
      for (let sq = step(id, d); sq >= 0 && cells[sq] === 0; sq = step(sq, d)) out.push([id, sq]);
    }
  }
  return out;
}

// The squares of the pieces captured by the piece that has just moved to
// `to` (cells already updated).
function capturesAt(cells, to) {
  const mover = cells[to];
  if (mover & SHIP) return [];
  const me = ownerOf(mover);
  const out = [];
  for (let d = 0; d < 4; d++) {
    const n = step(to, d);
    if (n < 0 || ownerOf(cells[n]) !== other(me) || cells[n] & SHIP) continue;
    const m = step(n, d);
    if (m >= 0 && ownerOf(cells[m]) === me && !(cells[m] & SHIP)) out.push(n);
  }
  // Attackers on all four sides of the treasure ship capture it.
  if (me === BLACK) {
    for (let d = 0; d < 4; d++) {
      const n = step(to, d);
      if (n < 0 || cells[n] !== (WHITE | SHIP)) continue;
      let surrounded = true;
      for (let e = 0; e < 4; e++) {
        const k = step(n, e);
        if (k < 0 || cells[k] !== BLACK) { surrounded = false; break; }
      }
      if (surrounded) out.push(n);
    }
  }
  return out;
}

// Whether every white piece is enclosed by black ones: no white piece can
// reach the edge through empty or white squares.
function enclosed(cells) {
  const seen = new Uint8Array(N * N);
  const stack = [];
  for (let id = 0; id < N * N; id++) {
    if (ownerOf(cells[id]) === WHITE) { seen[id] = 1; stack.push(id); }
  }
  while (stack.length) {
    const id = stack.pop();
    if (onEdge(id)) return false;
    for (let d = 0; d < 4; d++) {
      const n = step(id, d);
      if (n >= 0 && !seen[n] && cells[n] !== BLACK) { seen[n] = 1; stack.push(n); }
    }
  }
  return true;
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

// --- AI tactics -----------------------------------------------------------
//
// Random moves let the treasure ship walk off the board through lanes Black
// leaves open, so the search and the playouts both see a few plies of
// tactics: (1) take a win at once (the ship reaching the edge, or the fourth
// attacker closing around it); (2) White moves the ship to a fork, a square
// with two open lanes to the edge, which Black cannot both block; (3) never
// leave the opponent such a win if any other move avoids it; (4) prefer
// captures.

const shipAt = (cells) => cells.indexOf(WHITE | SHIP);

// A copy of `cells` after the move [from, to], with its captures made.
function after(cells, from, to) {
  const t = cells.slice();
  t[to] = t[from];
  t[from] = 0;
  for (const id of capturesAt(t, to)) t[id] = 0;
  return t;
}

// The number of open lanes from `sq` to the edge: rays of empty squares
// reaching an edge square.
function lanes(cells, sq) {
  let n = 0;
  for (let d = 0; d < 4; d++) {
    let k = step(sq, d);
    if (k < 0) continue;
    while (k >= 0 && cells[k] === 0) {
      if (onEdge(k)) { n++; break; }
      k = step(k, d);
    }
  }
  return n;
}

// Whether the ship can reach an edge square, or a fork square with two
// open lanes, in one move (White to move).
function shipThreat(cells, ship, forks) {
  if (lanes(cells, ship)) return true;
  if (!forks) return false;
  cells[ship] = 0;
  let found = false;
  for (let d = 0; d < 4 && !found; d++) {
    for (let k = step(ship, d); k >= 0 && cells[k] === 0; k = step(k, d)) {
      if (lanes(cells, k) >= 2) { found = true; break; }
    }
  }
  cells[ship] = WHITE | SHIP;
  return found;
}

// The square where a fourth attacker would capture the ship, if three
// attackers surround it and one can slide there now (Black to move); else -1.
function closingSquare(cells, ship) {
  let gap = -1, black = 0;
  for (let d = 0; d < 4; d++) {
    const n = step(ship, d);
    if (n < 0) return -1;
    if (cells[n] === BLACK) black++;
    else if (cells[n] === 0) gap = n;
  }
  if (black !== 3 || gap < 0) return -1;
  for (let d = 0; d < 4; d++) {
    let k = step(gap, d);
    while (k >= 0 && cells[k] === 0) k = step(k, d);
    if (k >= 0 && cells[k] === BLACK) return gap;
  }
  return -1;
}

// Whether the move [from, to] captures anything (cells unchanged).
function captures(cells, from, to) {
  const v = cells[from];
  cells[from] = 0;
  cells[to] = v;
  const n = capturesAt(cells, to).length;
  cells[to] = 0;
  cells[from] = v;
  return n > 0;
}

// The moves worth searching in `s`, most forcing first: wins, else White's
// forks, else the moves that leave the opponent no immediate win (and, for
// Black, no fork either), else every move.
function tacticalMoves(s) {
  const moves = generateMovesFor(s);
  const cells = s.cells, ship = shipAt(cells);
  if (s.turn === WHITE) {
    const wins = moves.filter(([f, t]) => f === ship && onEdge(t));
    if (wins.length) return wins;
    const safe = moves.filter(([f, t]) => {
      const a = after(cells, f, t);
      return closingSquare(a, shipAt(a)) < 0;
    });
    if (closingSquare(cells, ship) < 0) {
      cells[ship] = 0;
      const forks = safe.filter(([f, t]) => f === ship && lanes(cells, t) >= 2);
      cells[ship] = WHITE | SHIP;
      if (forks.length) return forks;
    }
    return safe.length ? safe : moves;
  }
  const gap = closingSquare(cells, ship);
  if (gap >= 0) return moves.filter(([, t]) => t === gap);
  let safe = [], safer = [];
  for (const [f, t] of moves) {
    const a = after(cells, f, t);
    if (lanes(a, ship)) continue;
    safe.push([f, t]);
    if (!shipThreat(a, ship, true)) safer.push([f, t]);
  }
  return safer.length ? safer : safe.length ? safe : moves;
}

// A playout move, cheaper than tacticalMoves: a win if there is one, a
// block if the opponent threatens one, a capture most of the time, else a
// random move that doesn't hand the opponent a win (sampled, not scanned).
function playoutMove(s, rng) {
  const moves = generateMovesFor(s);
  const cells = s.cells, ship = shipAt(cells);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  let unsafe;
  if (s.turn === WHITE) {
    if (lanes(cells, ship)) return pick(moves.filter(([f, t]) => f === ship && onEdge(t)));
    unsafe = ([f, t]) => { const a = after(cells, f, t); return closingSquare(a, shipAt(a)) >= 0; };
  } else {
    const gap = closingSquare(cells, ship);
    if (gap >= 0) return pick(moves.filter(([, t]) => t === gap));
    // Ship lanes and forks; only lanes when blocking an open one.
    const blocking = lanes(cells, ship) > 0;
    unsafe = ([f, t]) => shipThreat(after(cells, f, t), ship, !blocking);
    if (blocking) {
      const blocks = moves.filter((m) => !unsafe(m));
      return pick(blocks.length ? blocks : moves);
    }
  }
  if (rng() < 0.7) {
    const caps = moves.filter(([f, t]) => captures(cells, f, t) && !unsafe([f, t]));
    if (caps.length) return pick(caps);
  }
  for (let i = 0; i < 20; i++) {
    const m = pick(moves);
    if (!unsafe(m)) return m;
  }
  return pick(moves);
}

const PLAYOUT_LIMIT = 120;   // plies before a playout is scored a draw

function playout(s, rng) {
  for (let ply = 0; s.winner === null && ply < PLAYOUT_LIMIT; ply++) applyPath(s, playoutMove(s, rng));
  if (s.winner === null) { s.winner = 0; s.reason = "quiet"; }
  return s.winner;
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
    cells[CENTER] = WHITE | SHIP;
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

  playout,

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

// The AI searches only the tactical moves (see tacticalMoves).
const searchGame = { ...game, aiMove: undefined, legalMoves: (s) => (s.winner === null ? tacticalMoves(s) : []) };
game.aiMove = (s, opts) => mcts(searchGame, s, opts);

export default game;

// For tests.
export const internals = { BLACK, WHITE, SHIP, QUIET_LIMIT, capturesAt, enclosed, tacticalMoves };
