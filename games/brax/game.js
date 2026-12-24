// Brax, by Frederic B. Denham (US patent 406,632, 1889), after the rules in
// The Book of Classic Board Games (Klutz Press, 1991). Pure: no DOM.
//
// Played on the 9 x 9 points of a grid whose lines are half white, half red;
// half a turn of the board exchanges the colors. White and Red each start
// with seven pieces on the middle points of their home row. A move is one
// point along any line, or two points, straight or bent, along lines of the
// mover's own color. Pieces never move onto or past a friendly piece; an
// enemy piece moved onto is captured, both of them on a two-point move over
// two. No square of the grid has all four sides one color, so at most one
// two-point route joins two points, and [from, to] says it all.
//
// After a move that leaves any enemy piece under threat, the mover may call
// "Brax" (a ply of its own: "brax" or "quiet"). The opponent must then move
// a threatened piece to a point where it is not threatened, or capture a
// threatening piece (with any piece). The book doesn't say what happens if
// neither is possible; here a threatened piece must move anyway, as in the
// patent, and if none can move, any piece may.
//
// A player with one piece may not call, nor may one with two pieces against
// one. Capturing every enemy piece wins. From the patent: with one piece
// each, the game is drawn after five more moves by each side. As in Lines of
// Action, a position that comes up a third time is also a draw.
//
// A player always has a move: a piece is blocked only by friendly pieces,
// and seven cannot all block one another.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";

const WHITE = 1, RED = 2;
const N = 9, SIZE = N * N;
const LONE_PLIES = 10;   // moves left once each side has one piece

const PLAYERS = {
  [WHITE]: { name: "White", fill: "#f7f3e8", mark: "#0e0f13" },
  [RED]: { name: "Red", fill: "#b3202a", mark: "#ffffff" },
};
const LINES = { [WHITE]: "#fdf8ea", [RED]: "#b3202a" };
// The book's board is a woven rug: orange squares, a red cross and a green
// center, on a dark ground.
const RUG = { ground: "#2e2522", orange: "#d98a35", cross: "#d4704a", center: "#98a07a" };
const THREAT = "#1f5fbf";

const other = (p) => 3 - p;

// ---- the board -----------------------------------------------------------

// The color of a line, by the column and the row from the top (as the book
// prints the board) of its left or top end.
const horizontal = (c, r) => ((r % 2 ? c % 2 === 1 : (c % 4 < 2) === (r % 4 === 0)) ? WHITE : RED);
const vertical = (c, r) => ((c % 2 ? r % 2 === 0 : (r % 4 < 2) === (c % 4 === 0)) ? WHITE : RED);

const idOf = (c, r) => (N - 1 - r) * N + c;

// EDGES: [a, b, color] for each line between neighboring points.
const EDGES = [];
for (let r = 0; r < N; r++) {
  for (let c = 0; c < N; c++) {
    if (c < N - 1) EDGES.push([idOf(c, r), idOf(c + 1, r), horizontal(c, r)]);
    if (r < N - 1) EDGES.push([idOf(c, r), idOf(c, r + 1), vertical(c, r)]);
  }
}

// ONE[id]: the points next to id. TWO[p][id]: [mid, to] for each two-point
// move along p's lines.
const ONE = Array.from({ length: SIZE }, () => []);
const OWN = { [WHITE]: ONE.map(() => []), [RED]: ONE.map(() => []) };
for (const [a, b, color] of EDGES) {
  ONE[a].push(b);
  ONE[b].push(a);
  OWN[color][a].push(b);
  OWN[color][b].push(a);
}
const twoFor = (own) => own.map((mids, from) =>
  mids.flatMap((mid) => own[mid].filter((to) => to !== from).map((to) => [mid, to])));
const TWO = { [WHITE]: twoFor(OWN[WHITE]), [RED]: twoFor(OWN[RED]) };

// The point a move by p passes over, or -1 for a one-point move.
function midOf(p, from, to) {
  const step = TWO[p][from].find((t) => t[1] === to);
  return step ? step[0] : -1;
}

// ---- moves ---------------------------------------------------------------

function countOf(cells, p) {
  let n = 0;
  for (let id = 0; id < SIZE; id++) if (cells[id] === p) n++;
  return n;
}

// Every move of p's pieces, ignoring a call of Brax.
function freeMoves(cells, p) {
  const out = [];
  for (let from = 0; from < SIZE; from++) {
    if (cells[from] !== p) continue;
    for (const to of ONE[from]) if (cells[to] !== p) out.push([from, to]);
    for (const [mid, to] of TWO[p][from]) if (cells[mid] !== p && cells[to] !== p) out.push([from, to]);
  }
  return out;
}

// The points of p's pieces that could capture a piece on `id`. (Routes are
// the same in both directions.)
function attackers(cells, id, p) {
  const out = ONE[id].filter((n) => cells[n] === p);
  for (const [mid, from] of TWO[p][id]) if (cells[from] === p && cells[mid] !== p) out.push(from);
  return out;
}

// p's pieces that the opponent threatens to capture.
function threatened(cells, p) {
  const out = [];
  for (let id = 0; id < SIZE; id++) if (cells[id] === p && attackers(cells, id, other(p)).length) out.push(id);
  return out;
}

// The enemy points a move captures on, in order.
function captures(cells, p, [from, to]) {
  const mid = midOf(p, from, to);
  return [mid, to].filter((id) => id >= 0 && cells[id] === other(p));
}

// Play a move on `cells`, returning the captured points.
function shift(cells, p, move) {
  const taken = captures(cells, p, move);
  for (const id of taken) cells[id] = 0;
  cells[move[0]] = 0;
  cells[move[1]] = p;
  return taken;
}

// The answers to a call of Brax.
function answers(cells, p) {
  const moves = freeMoves(cells, p);
  const targets = new Set(threatened(cells, p));
  const threats = new Set([...targets].flatMap((id) => attackers(cells, id, other(p))));
  const good = moves.filter((m) => {
    if (captures(cells, p, m).some((id) => threats.has(id))) return true;
    if (!targets.has(m[0])) return false;
    const after = cells.slice();
    shift(after, p, m);
    return !attackers(after, m[1], other(p)).length;
  });
  if (good.length) return good;
  const forced = moves.filter((m) => targets.has(m[0]));
  return forced.length ? forced : moves;
}

function movesFor(s) {
  if (!s.moves) {
    s.moves = s.calling ? ["brax", "quiet"]
      : s.called ? answers(s.cells, s.turn) : freeMoves(s.cells, s.turn);
  }
  return s.moves;
}

// Whether p may call Brax: a threat, and enough pieces.
function mayCall(cells, p) {
  const mine = countOf(cells, p), theirs = countOf(cells, other(p));
  return mine > (theirs === 1 ? 2 : 1) && threatened(cells, other(p)).length > 0;
}

const positionKey = (s) =>
  String.fromCharCode(s.turn + (s.called ? 2 : 0) + (s.calling ? 4 : 0), s.lone + 1, ...s.cells);

function endTurn(s, called) {
  s.calling = false;
  s.called = called;
  s.turn = other(s.turn);
  if (s.lone === 0) {
    s.winner = 0;
    s.reason = "lone";
    return;
  }
  const key = positionKey(s);
  s.seen = s.captured.length ? [key] : [...s.seen, key];
  if (s.seen.filter((k) => k === key).length >= 3) {
    s.winner = 0;
    s.reason = "repeated";
  }
}

function play(s, move) {
  s.moves = null;
  if (typeof move === "string") {
    endTurn(s, move === "brax");
    return { captured: [] };
  }
  const p = s.turn;
  const captured = shift(s.cells, p, move);
  s.last = move.slice();
  s.captured = captured;
  s.called = false;
  if (!countOf(s.cells, other(p))) {
    s.winner = p;
    s.reason = "captured";
    return { captured };
  }
  if (s.lone > 0) s.lone--;
  else if (captured.length && countOf(s.cells, p) === 1 && countOf(s.cells, other(p)) === 1) s.lone = LONE_PLIES;
  if (mayCall(s.cells, p)) s.calling = true;
  else endTurn(s, false);
  return { captured };
}

// ---- the AI's evaluation -------------------------------------------------

// How many points a piece reaches from each point of an empty board.
const REACH = { [WHITE]: null, [RED]: null };
for (const p of [WHITE, RED]) REACH[p] = ONE.map((near, id) => near.length + TWO[p][id].length);

// By the row a piece has reached, from its home row.
const ADVANCE = [0, 6, 12, 18, 22, 24, 22, 20, 18];

const distance = (a, b) => Math.abs((a % N) - (b % N)) + Math.abs(((a / N) | 0) - ((b / N) | 0));

// Pieces (worth more as fewer are left, so the leader trades), the reach of
// each and how far it has advanced (or two equal sides only shuffle), and
// for the leader how near its pieces are to the enemy's.
function standing(cells, p) {
  const at = { [WHITE]: [], [RED]: [] };
  let v = 0;
  for (let id = 0; id < SIZE; id++) {
    const c = cells[id];
    if (!c) continue;
    at[c].push(id);
    const row = (id / N) | 0, value = REACH[c][id] + ADVANCE[c === WHITE ? row : N - 1 - row];
    v += c === p ? value : -value;
  }
  const mine = at[p].length, theirs = at[other(p)].length, lead = mine - theirs;
  v += lead * (100 + 10 * (14 - mine - theirs));
  if (lead) {
    const ahead = lead > 0 ? p : other(p);
    let far = 0;
    for (const a of at[ahead]) far += Math.min(...at[other(ahead)].map((b) => distance(a, b)), 2 * N);
    v += lead > 0 ? -far : far;
  }
  return v;
}

// Follow captures until p, to move, does best to stop. This is done here,
// not by the search's own quiescence, as that would let the mover stand pat
// at the choice to call, before the opponent recaptures.
function settle(cells, p, alpha, beta, moves, depth) {
  const stand = standing(cells, p);
  if (stand >= beta || !depth || !countOf(cells, p) || !countOf(cells, other(p))) return stand;
  let best = stand;
  if (best > alpha) alpha = best;
  for (const m of moves || freeMoves(cells, p)) {
    if (!captures(cells, p, m).length) continue;
    const after = cells.slice();
    shift(after, p, m);
    const v = -settle(after, other(p), -beta, -alpha, null, depth - 1);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

function evaluate(s, player) {
  const mover = s.calling ? other(s.turn) : s.turn;
  const v = settle(s.cells, mover, -Infinity, Infinity, s.called ? movesFor(s) : null, 8);
  return mover === player ? v : -v;
}

// ---- the game ------------------------------------------------------------

const DIAMOND = 0.24;
const PIECE = 0.64;   // small enough to show the lines between neighbors

const game = {
  id: "brax",
  title: "Brax",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: {
    rug: { name: "Rug", cellFill: () => "transparent" },
  },
  moveLabels: { brax: "Call “Brax”", quiet: "Don't call" },

  createBoard: cachedBoards(() => N, () => {
    const board = squareBoard({ cols: N, style: "points" });
    board.lines = [];   // boardDecor draws them in color
    return board;
  }),

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    for (let c = 1; c < N - 1; c++) {
      cells[idOf(c, N - 1)] = WHITE;
      cells[idOf(c, 0)] = RED;
    }
    const s = {
      board,
      cells,
      turn: WHITE,
      calling: false,   // the player to move has moved, and may call Brax
      called: false,    // the player to move must answer a call
      lone: -1,         // moves left with one piece each (-1: not yet)
      moves: null,      // cached legal moves
      seen: [],         // position keys since the last capture
      last: null,       // the last move, and the points it captured on
      captured: [],
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,     // "captured", "lone" or "repeated"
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
    return s.winner === null ? movesFor(s) : [];
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((player, id) => { if (player) out.push({ id, player, size: PIECE }); });
    return out;
  },

  // The rug, the colored lines, and a diamond on each starting point.
  boardDecor(board) {
    const at = (id) => [board.cells[id].x, board.cells[id].y];
    const d = DIAMOND * board.unit;
    const lines = (p) => ({
      segments: EDGES.filter((e) => e[2] === p).map(([a, b]) => [at(a), at(b)]),
      stroke: LINES[p],
      width: 0.11,
    });
    const diamonds = (p, row) => ({
      polygons: Array.from({ length: N - 2 }, (_, i) => {
        const [x, y] = at(idOf(i + 1, row));
        return [[x - d, y], [x, y - d], [x + d, y], [x, y + d]];
      }),
      fill: LINES[p],
      stroke: "#4a2c1a",
      width: 0.03,
      tiles: true,
    });
    const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const half = board.unit / 2;
    const [x0, y0] = at(idOf(0, 0)), [x1, y1] = at(idOf(N - 1, N - 1));
    const squares = { orange: [], cross: [], center: [] };
    const middle = (i) => i === 3 || i === 4;
    for (let r = 0; r < N - 1; r++) {
      for (let c = 0; c < N - 1; c++) {
        const kind = middle(r) && middle(c) ? "center" : middle(r) || middle(c) ? "cross" : "orange";
        squares[kind].push(box(...at(idOf(c, r)), ...at(idOf(c + 1, r + 1))));
      }
    }
    const rug = [
      { polygons: [box(x0 - half, y0 - half, x1 + half, y1 + half)], fill: RUG.ground },
      ...Object.keys(squares).map((k) => ({ polygons: squares[k], fill: RUG[k] })),
    ];
    return [...rug, lines(WHITE), lines(RED), diamonds(WHITE, N - 1), diamonds(RED, 0)];
  },

  // The last move, and after a call the pieces it threatens.
  markers(s) {
    if (!s.last) return [];
    const out = [{ id: s.last[0], kind: "dot" }, { id: s.last[1], kind: "ring", size: 0.36 }];
    if (s.called && s.winner === null) {
      for (const id of threatened(s.cells, s.turn)) out.push({ id, kind: "ring", color: THREAT, size: 0.78 });
    }
    return out;
  },

  // "c3–c5", or "c3×c5" with "×2" after a double capture.
  moveText(s, move) {
    if (move === "brax") return "“Brax!”";
    if (move === "quiet") return "";
    const [from, to] = move.map((id) => s.board.cells[id].tags.name);
    const taken = captures(s.cells, s.turn, move);
    if (!taken.length) return `${from}–${to}`;
    // A piece captured only in passing is named: "c3–c5 (×c4)".
    if (!taken.includes(move[1])) return `${from}–${to} (×${s.board.cells[taken[0]].tags.name})`;
    return `${from}×${to}${taken.length > 1 ? " (two pieces)" : ""}`;
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    if (s.calling) return `${name} threatens a capture and may call “Brax.”`;
    if (s.called) return `“Brax!” ${name} must move a threatened piece to safety or capture a piece threatening it.`;
    if (s.lone > 0) return `${name} to move. The game is a draw after ${s.lone} more ${s.lone === 1 ? "move" : "moves"}.`;
    return `${name} to move.`;
  },

  scoreSummary(s, player) {
    const n = countOf(s.cells, player), pieces = n === 1 ? "piece" : "pieces";
    return { main: String(n), sub: pieces, title: `${PLAYERS[player].name} has ${n} ${pieces} left` };
  },

  outcomeLines(s) {
    if (s.reason === "captured") return [`${PLAYERS[s.winner].name} captured every enemy piece.`];
    if (s.reason === "lone") return ["Each player has made five moves with one piece each."];
    return ["The same position came up a third time."];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,   // evaluate follows captures itself
    order: (s, move) => (typeof move === "string" ? 0 : captures(s.cells, s.turn, move).length),
  },
};

export default game;

// For tests.
export const internals = { WHITE, RED, EDGES, ONE, TWO, idOf, positionKey, evaluate };
