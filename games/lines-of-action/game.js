// Lines of Action: Claude Soucie's game of uniting your pieces, as
// Wikipedia gives it, checked against Abstract Play's implementation
// (abstract-play/gameslib, src/games/loa.ts). Pure: no DOM.
//
// 8x8 board. Black (moving first) has six pieces on each of rows 1 and 8,
// b to g; White six on each of files a and h, rows 2 to 7. The Scrambled
// Eggs setup (Soucie's, as Abstract Play sets it) alternates the colors
// along each edge instead.
//
// A move [from, to] moves one of your pieces in a straight line, orthogonal
// or diagonal, exactly as many squares as there are pieces (of both colors)
// on that whole line. It may jump your own pieces but not enemy ones, and
// may land on an enemy piece, capturing it, but not on one of yours.
//
// You win when all your pieces form one group, connected orthogonally or
// diagonally (a single piece is a group). A capture may unite the
// opponent's pieces too: if a move unites both sides, the game is a draw, as
// most tournaments score it, or (an option) a win for the player moving,
// as in the second edition of A Gamut of Games. A player with no move
// passes, as the Maastricht rules have it. The sources give no rule for
// repeated positions: as in Epaminondas, a position (with the same player
// to move) coming up a third time since the last capture is a draw, and so
// is a position where neither player can move.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const PASS = "pass";
const N = 8, SIZE = N * N;

// Checkers drawn as Turkish Checkers draws its men: images a full cell
// wide (45-unit square), a disc with a gray inner ring.
function checker(player) {
  const { fill } = PLAYERS[player];
  const edge = player === WHITE ? "#0e0f13" : "#000";
  const inner = player === WHITE ? "#9a9a96" : "#5a5e66";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<circle cx="22.5" cy="22.5" r="17.5" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>` +
    `<circle cx="22.5" cy="22.5" r="11" fill="none" stroke="${inner}" stroke-width="1.5"/></svg>`;
  return svgImage(svg);
}
const IMAGES = { [BLACK]: checker(BLACK), [WHITE]: checker(WHITE) };

// A red tint over a captured piece's square.
const CAPTURED = "rgba(210, 69, 59, 0.5)";

const other = (p) => 3 - p;
const col = (id) => id % N, row = (id) => (id / N) | 0;
const at = (c, r) => r * N + c;

// Directions 0 E, 1 NE, 2 N, 3 NW, 4 W, 5 SW, 6 S, 7 SE; d and d + 4 are
// opposite, and d % 4 is the line's axis.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// step[id * 8 + d]: the square one step from id in direction d, -1 off the
// board. lineOf[id * 4 + axis]: the line through id along that axis, one of
// 46 (8 rows, 8 files, 15 diagonals each way).
const step = new Int8Array(SIZE * 8);
const lineOf = new Uint8Array(SIZE * 4);
for (let id = 0; id < SIZE; id++) {
  const c = col(id), r = row(id);
  DIRS.forEach(([dc, dr], d) => {
    const cc = c + dc, rr = r + dr;
    step[id * 8 + d] = cc >= 0 && cc < N && rr >= 0 && rr < N ? at(cc, rr) : -1;
  });
  lineOf[id * 4 + 0] = r;                    // rows: 0-7
  lineOf[id * 4 + 1] = 8 + 7 + c - r;        // c - r: 8-22
  lineOf[id * 4 + 2] = 23 + c;               // files: 23-30
  lineOf[id * 4 + 3] = 31 + c + r;           // c + r: 31-45
}
const LINES = 46;

// Starting squares by setup: [Black's, White's], as square names.
const SETUPS = {
  standard: [
    ["b1", "c1", "d1", "e1", "f1", "g1", "b8", "c8", "d8", "e8", "f8", "g8"],
    ["a2", "a3", "a4", "a5", "a6", "a7", "h2", "h3", "h4", "h5", "h6", "h7"],
  ],
  scrambled: [
    ["c1", "e1", "g1", "b8", "d8", "f8", "a2", "a4", "a6", "h3", "h5", "h7"],
    ["b1", "d1", "f1", "c8", "e8", "g8", "a3", "a5", "a7", "h2", "h4", "h6"],
  ],
};
const square = (name) => at(name.charCodeAt(0) - 97, +name.slice(1) - 1);

// The number of pieces on each line.
function lineCounts(cells) {
  const counts = new Uint8Array(LINES);
  for (let id = 0; id < SIZE; id++) {
    if (!cells[id]) continue;
    const base = id * 4;
    counts[lineOf[base]]++; counts[lineOf[base + 1]]++; counts[lineOf[base + 2]]++; counts[lineOf[base + 3]]++;
  }
  return counts;
}

// Calls visit(from, to) for each move of `player`; stops when it returns true.
function eachMove(cells, player, visit, counts = lineCounts(cells)) {
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player) continue;
    for (let d = 0; d < 8; d++) {
      const k = counts[lineOf[id * 4 + (d & 3)]];
      let t = id, ok = true;
      for (let i = 0; i < k; i++) {
        t = step[t * 8 + d];
        if (t < 0) { ok = false; break; }
        const v = cells[t];
        if (v && v !== player) { if (i < k - 1) ok = false; break; }
      }
      if (ok && t >= 0 && cells[t] !== player && visit(id, t)) return;
    }
  }
}

function movesOf(cells, player) {
  const out = [];
  eachMove(cells, player, (a, b) => { out.push([a, b]); });
  return out;
}

function canMove(cells, player) {
  let found = false;
  eachMove(cells, player, () => (found = true));
  return found;
}

// The groups of `player`'s pieces, connected orthogonally or diagonally:
// their number, and the size of the largest.
function groups(cells, player) {
  const seen = new Uint8Array(SIZE), stack = [];
  let count = 0, largest = 0;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] !== player || seen[id]) continue;
    count++;
    let size = 0;
    seen[id] = 1;
    stack.push(id);
    while (stack.length) {
      const c = stack.pop();
      size++;
      for (let d = 0; d < 8; d++) {
        const n = step[c * 8 + d];
        if (n >= 0 && !seen[n] && cells[n] === player) { seen[n] = 1; stack.push(n); }
      }
    }
    if (size > largest) largest = size;
  }
  return { count, largest };
}

const united = (cells, player) => groups(cells, player).count <= 1;

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// After a move by `mover`: end the game, or list the next player's moves.
function settle(s, mover) {
  const p = s.turn, cells = s.cells;
  const mine = united(cells, mover), theirs = united(cells, p);
  let reason = null, winner = null;
  if (mine && theirs) { reason = "both"; winner = s.both === "mover" ? mover : 0; }
  else if (mine) { reason = "united"; winner = mover; }
  else if (theirs) { reason = "united"; winner = p; }
  else {
    const key = positionKey(s);
    s.seen = [...s.seen, key];
    if (s.seen.filter((k) => k === key).length >= 3) { reason = "repeated"; winner = 0; }
    else {
      s.moves = movesOf(cells, p);
      if (!s.moves.length) {
        if (s.last === PASS) { reason = "stuck"; winner = 0; }
        else s.moves = [PASS];
      }
    }
  }
  if (reason) {
    s.reason = reason;
    s.winner = winner;
    s.moves = [];
  }
}

function play(s, move) {
  const p = s.turn;
  let captured = false;
  if (move !== PASS) {
    const [from, to] = move;
    captured = s.cells[to] !== 0;
    s.cells[to] = p;
    s.cells[from] = 0;
    if (captured) s.seen = [];   // pieces never return, so no earlier position can recur
  }
  s.last = move;
  s.captured = captured;
  s.turn = other(p);
  settle(s, p);
  return { captured };
}

// The AI's evaluation, for `player`. For each side: how far its pieces
// lie from their center of mass, beyond the least that many pieces could
// (Winands' concentration), the number of groups, how central the center
// of mass is, and mobility (moves, those onto an edge counting half).
const CENTRALITY = Int8Array.from({ length: SIZE }, (_, id) =>
  3 - (Math.max(Math.abs(2 * col(id) - 7), Math.abs(2 * row(id) - 7)) - 1) / 2);
// The least sum of king-move distances from n pieces to one square.
const LEAST = Int16Array.from({ length: 13 }, (_, n) => {
  let sum = 0;
  for (let k = 1; k < n; k++) sum += k <= 8 ? 1 : 2;
  return sum;
});

function sideScore(cells, player, counts) {
  let n = 0, sc = 0, sr = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === player) { n++; sc += col(id); sr += row(id); }
  if (n <= 1) return 0;
  const cx = sc / n, cy = sr / n;
  let dist = 0;
  for (let id = 0; id < SIZE; id++) {
    if (cells[id] === player) dist += Math.max(Math.abs(col(id) - cx), Math.abs(row(id) - cy));
  }
  const spread = (dist - (n < LEAST.length ? LEAST[n] : 2 * n)) / n;
  const off = Math.max(Math.abs(cx - 3.5), Math.abs(cy - 3.5));
  let mobility = 0;
  eachMove(cells, player, (a, b) => {
    const c = col(b), r = row(b);
    mobility += c === 0 || c === 7 || r === 0 || r === 7 ? 1 : 2;
  }, counts);
  let central = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === player) central += CENTRALITY[id];
  return -120 * spread - 25 * (groups(cells, player).count - 1) - 8 * off + 2 * mobility + 3 * central / n;
}

function evaluate(s, player) {
  const counts = lineCounts(s.cells);
  return Math.round(sideScore(s.cells, player, counts) - sideScore(s.cells, other(player), counts));
}

const game = {
  id: "lines-of-action",
  title: "Lines of Action",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    setup: {
      label: "Setup",
      choices: [{ value: "standard", label: "Standard" }, { value: "scrambled", label: "Scrambled Eggs" }],
      default: "standard",
    },
    both: {
      label: "Both united",
      choices: [{ value: "draw", label: "Draw" }, { value: "mover", label: "Mover wins" }],
      default: "draw",
    },
  },
  colorSchemes: {
    brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
    blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
  },
  schemesInText: true,
  moveLabels: { [PASS]: "Pass" },

  createBoard: cachedBoards(() => "8", () => squareBoard({ cols: N, rows: N, look: "lichess" })),

  initialState(board, opts) {
    const cells = new Uint8Array(SIZE);
    const [black, white] = SETUPS[opts.setup];
    for (const n of black) cells[square(n)] = BLACK;
    for (const n of white) cells[square(n)] = WHITE;
    const s = {
      board,
      cells,
      both: opts.both,    // "draw" or "mover": a move uniting both sides
      turn: BLACK,
      moves: [],          // the legal moves for the player to move
      seen: [],           // position keys since the last capture, for repetition
      last: null,         // the last move
      captured: false,    // whether it captured
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    s.moves = movesOf(cells, BLACK);
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: v, image: IMAGES[v] }); });
    return out;
  },

  // "b1–b3" for a move, "d1×a4" for a capture.
  moveText(s, move, info) {
    if (move === PASS) return null;
    const name = (id) => s.board.cells[id].tags.name;
    return `${name(move[0])}${info?.captured ? "×" : "–"}${name(move[1])}`;
  },

  // The last move's squares tinted, the destination red after a capture.
  markers(s) {
    if (!Array.isArray(s.last)) return [];
    return [
      { id: s.last[0], kind: "tint" },
      s.captured ? { id: s.last[1], kind: "tint", color: CAPTURED } : { id: s.last[1], kind: "tint" },
    ];
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    return s.moves[0] === PASS ? `${name} cannot move and must pass.` : `${name} to move.`;
  },

  // A player's groups, and pieces on the board.
  scoreSummary(s, player) {
    const { count } = groups(s.cells, player);
    let pieces = 0;
    for (const v of s.cells) if (v === player) pieces++;
    return {
      main: String(count),
      sub: `${count === 1 ? "group" : "groups"} · ${pieces} ${pieces === 1 ? "piece" : "pieces"}`,
      title: `${PLAYERS[player].name} has ${pieces} ${pieces === 1 ? "piece" : "pieces"} in ${count} ${count === 1 ? "group" : "groups"}`,
    };
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name;
    return [{
      united: `${winner}'s pieces are all connected.`,
      both: s.winner ? `The move connected both sides' pieces, and ${winner} made it.` : "The move connected both sides' pieces.",
      repeated: "The same position came up a third time.",
      stuck: "Neither player can move.",
    }[s.reason]].filter(Boolean);
  },

  // Alpha-beta on concentration, groups and mobility.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,
    order(s, move) {
      if (move === PASS) return 0;
      const [from, to] = move;
      return (s.cells[to] ? 20 : 0) + CENTRALITY[to] - CENTRALITY[from];
    },
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, PASS, movesOf, groups, united, positionKey, lineCounts, evaluate, square };
