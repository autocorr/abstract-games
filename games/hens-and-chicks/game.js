// Hens and Chicks, by James Ernest (Crab Fragment Labs, open beta rules 1.1,
// 2024): a checkers-like race for two sorts of pieces. Pure: no DOM.
//
// 8x8 board, White first, moving up the board. Each side has six hens (b-g
// of its first rank) and ten chicks (its first rank's corners and its second
// rank). Every move goes forward.
//
// A hen moves one or two squares in a line, straight or diagonally forward,
// over empty squares only; or it jumps an adjacent piece of either side in
// one of those directions, onto the empty square beyond, once or twice,
// turning between jumps if it likes. Enemy pieces it jumps are captured.
//
// A chick moves any distance diagonally forward over empty squares. If it
// stops with exactly one enemy piece beside it on its rank, it pins that
// piece: a chick is captured, and a hen is too if another piece of the
// chick's side touches the hen (sharing an edge). Between two enemy pieces
// it captures neither.
//
// Moves are cell paths: [from, to] for a move or a jump, [from, mid, to] for
// two jumps. The two never clash: a hen goes to a square two away by moving
// if the square between is empty, and by jumping if it is not.
//
// You win by reaching the opponent's first rank or capturing all their hens.
// Neither the rules sheet nor Abstract Play's version says what happens to a
// player who cannot move; here that player loses. As every move goes forward,
// a game always ends.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const WHITE = 1, BLACK = 2;
const HEN = 4;                 // bit set on a hen's cell value
const N = 8;

const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };

// Chicks are discs and hens triangles, both sides' pointing up, drawn a full
// cell wide on a 45-unit square as the Cburnett pieces are. The triangle is
// that of common/pieces/triangles.js, its mid-height level with the discs'
// centres.
function pieceImage(player, shape) {
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<g fill="${PLAYERS[player].fill}" stroke="#000" stroke-width="1.5" stroke-linejoin="round">${shape}</g></svg>`);
}
const CHICK_SHAPE = `<circle cx="22.5" cy="22.5" r="13.5"/>`;
const HEN_SHAPE = `<polygon points="22.5,9.5 37.5,35.5 7.5,35.5"/>`;
const IMAGES = {
  [WHITE]: pieceImage(WHITE, CHICK_SHAPE), [WHITE | HEN]: pieceImage(WHITE, HEN_SHAPE),
  [BLACK]: pieceImage(BLACK, CHICK_SHAPE), [BLACK | HEN]: pieceImage(BLACK, HEN_SHAPE),
};
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured piece's square

const other = (p) => 3 - p;
const at = (col, row) => row * N + col;
const colOf = (id) => id % N;
const rowOf = (id) => (id - (id % N)) / N;
const goalRow = (p) => (p === WHITE ? N - 1 : 0);
const ownerOf = (v) => v & 3;

// The square one row forward of `id` for player p and dc columns across, or
// -1 off the board.
function ahead(id, p, dc) {
  const c = colOf(id) + dc, r = rowOf(id) + (p === WHITE ? 1 : -1);
  return c < 0 || c >= N || r < 0 || r >= N ? -1 : at(c, r);
}

// Where a jump from `id` lands, or -1 if there is none: a piece ahead and
// an empty square beyond it.
function jump(cells, id, p, dc) {
  const over = ahead(id, p, dc);
  if (over < 0 || !cells[over]) return -1;
  const land = ahead(over, p, dc);
  return land >= 0 && !cells[land] ? land : -1;
}

function generateMoves(cells, p) {
  const out = [];
  for (let id = 0; id < N * N; id++) {
    const v = cells[id];
    if (ownerOf(v) !== p) continue;
    for (let dc = -1; dc <= 1; dc++) {
      if (!(v & HEN)) {
        if (dc) for (let to = ahead(id, p, dc); to >= 0 && !cells[to]; to = ahead(to, p, dc)) out.push([id, to]);
        continue;
      }
      const one = ahead(id, p, dc);
      if (one < 0) continue;
      if (!cells[one]) {
        out.push([id, one]);
        const two = ahead(one, p, dc);
        if (two >= 0 && !cells[two]) out.push([id, two]);
        continue;
      }
      const mid = jump(cells, id, p, dc);
      if (mid < 0) continue;
      out.push([id, mid]);
      // Jumps go forward, so the second never meets the first's squares.
      for (let dc2 = -1; dc2 <= 1; dc2++) {
        const to = jump(cells, mid, p, dc2);
        if (to >= 0) out.push([id, mid, to]);
      }
    }
  }
  return out;
}

// Whether `p` can move: any move starts with a chick's step, or a hen's step
// or jump.
function canMove(cells, p) {
  for (let id = 0; id < N * N; id++) {
    const v = cells[id];
    if (ownerOf(v) !== p) continue;
    for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !(v & HEN)) continue;
      const one = ahead(id, p, dc);
      if (one >= 0 && (!cells[one] || ((v & HEN) && jump(cells, id, p, dc) >= 0))) return true;
    }
  }
  return false;
}

// Whether a piece of `p` other than one on `except` (or one that has left
// `from`) shares an edge with `id`.
function touched(cells, id, p, except, from) {
  const c = colOf(id), r = rowOf(id);
  const mine = (n) => n !== except && n !== from && ownerOf(cells[n]) === p;
  return (c > 0 && mine(id - 1)) || (c < N - 1 && mine(id + 1)) ||
    (r > 0 && mine(id - N)) || (r < N - 1 && mine(id + N));
}

// The squares of the pieces a move captures, before it is played.
function capturedBy(cells, move) {
  const from = move[0], v = cells[from], p = ownerOf(v), foe = other(p);
  const out = [];
  if (v & HEN) {
    for (let i = 1; i < move.length; i++) {
      if (Math.abs(rowOf(move[i]) - rowOf(move[i - 1])) !== 2) continue;
      const over = (move[i - 1] + move[i]) / 2;
      if (ownerOf(cells[over]) === foe) out.push(over);
    }
    return out;
  }
  const to = move[1], c = colOf(to);
  const left = c > 0 && ownerOf(cells[to - 1]) === foe;
  const right = c < N - 1 && ownerOf(cells[to + 1]) === foe;
  if (left === right) return out;   // nobody to pin, or attention divided
  const target = left ? to - 1 : to + 1;
  if (!(cells[target] & HEN) || touched(cells, target, p, to, from)) out.push(target);
  return out;
}

function countPieces(cells, p) {
  let hens = 0, chicks = 0;
  for (const v of cells) {
    if (ownerOf(v) !== p) continue;
    if (v & HEN) hens++; else chicks++;
  }
  return { hens, chicks };
}

function play(s, move) {
  const p = s.turn, foe = other(p), cells = s.cells;
  const from = move[0], to = move[move.length - 1];
  const captured = capturedBy(cells, move);
  let henTaken = false;
  for (const id of captured) {
    if (cells[id] & HEN) henTaken = true;
    cells[id] = 0;
  }
  cells[to] = cells[from];
  cells[from] = 0;
  s.last = move.slice();
  s.captured = captured;
  s.turn = foe;
  s.moves = null;
  if (rowOf(to) === goalRow(p)) s.reason = "goal";
  else if (henTaken && !countPieces(cells, foe).hens) s.reason = "hens";
  else if (!canMove(cells, foe)) s.reason = "stuck";
  if (s.reason) s.winner = p;
  return { captured };
}

function movesFor(s) {
  if (!s.moves) s.moves = generateMoves(s.cells, s.turn);
  return s.moves;
}

// The AI's evaluation, for `player`: pieces, a hen worth more the fewer are
// left, and a little for advance.
const HENS_VALUE = [0, 500, 850, 1130, 1380, 1610, 1830];
function evaluate(s, player) {
  const score = [0, 0, 0], hens = [0, 0, 0];
  for (let id = 0; id < N * N; id++) {
    const v = s.cells[id];
    if (!v) continue;
    const p = ownerOf(v), advance = Math.abs(rowOf(id) - goalRow(other(p)));
    if (v & HEN) hens[p]++; else score[p] += 100;
    score[p] += advance * 4;
  }
  const foe = other(player);
  return score[player] + HENS_VALUE[hens[player]] - score[foe] - HENS_VALUE[hens[foe]];
}

const game = {
  id: "hens-and-chicks",
  title: "Hens and Chicks",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: {
    brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
    blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
  },
  schemesInText: true,

  createBoard: cachedBoards(() => "8", () => squareBoard({ cols: N, look: "lichess" })),

  initialState(board) {
    const cells = new Uint8Array(N * N);
    for (let c = 0; c < N; c++) {
      const hen = c > 0 && c < N - 1 ? HEN : 0;
      cells[at(c, 0)] = WHITE | hen;
      cells[at(c, 1)] = WHITE;
      cells[at(c, N - 1)] = BLACK | hen;
      cells[at(c, N - 2)] = BLACK;
    }
    return {
      board,
      cells,
      turn: WHITE,
      moves: null,      // cached legal moves for the player to move
      last: null,       // the last move's path
      captured: [],     // squares of the pieces it captured
      winner: null,     // null while on, else the winner
      reason: null,     // "goal", "hens" or "stuck"
    };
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
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: ownerOf(v), image: IMAGES[v] }); });
    return out;
  },

  markers(s) {
    const out = [];
    if (s.last) for (const id of s.last) out.push({ id, kind: "tint" });
    for (const id of s.captured) out.push({ id, kind: "tint", color: CAPTURED });
    return out;
  },

  // "b1–b3" for a move or a jump, "b1–b3–d5" for two jumps, then the pieces
  // captured: "a2–c4 ×b4".
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    return move.map(name).join("–") + capturedBy(s.cells, move).map((id) => ` ×${name(id)}`).join("");
  },

  scoreSummary(s, player) {
    const { hens, chicks } = countPieces(s.cells, player);
    return {
      sub: `${hens} ${hens === 1 ? "hen" : "hens"}, ${chicks} ${chicks === 1 ? "chick" : "chicks"}`,
      title: `${PLAYERS[player].name} wins on rank ${goalRow(player) + 1}`,
    };
  },

  outcomeLines(s) {
    if (!s.winner) return [];
    const winner = PLAYERS[s.winner].name, loser = PLAYERS[other(s.winner)].name;
    return [{
      goal: `${winner} reached ${loser}'s first row.`,
      hens: `${winner} captured all of ${loser}'s hens.`,
      stuck: `${loser} cannot move.`,
    }[s.reason]];
  },

  // Alpha-beta on material and advance. The quiescence search follows only
  // winning runs and captures of hens: following every capture costs about a
  // ply of depth, and lost 30 of 44 games to this.
  alphaBeta: {
    evaluate,
    key: (s) => String.fromCharCode(s.turn, ...s.cells),
    noisy: (s, move) => rowOf(move[move.length - 1]) === goalRow(s.turn) || capturedBy(s.cells, move).some((id) => s.cells[id] & HEN),
    order(s, move) {
      const to = move[move.length - 1];
      if (rowOf(to) === goalRow(s.turn)) return 10000;
      let score = Math.abs(rowOf(to) - rowOf(move[0])) / 10;
      for (const id of capturedBy(s.cells, move)) score += s.cells[id] & HEN ? 300 : 100;
      return score;
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, HEN, capturedBy, canMove, generateMoves, evaluate };
