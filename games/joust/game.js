// Joust: an Amiga public-domain game from around 1990, author unknown, as
// given in A New Book of Classic Board Games. Pure: no DOM.
//
// Each player has one knight. White places theirs on any square of the
// first rank, then Black places theirs on any square of the last rank
// except the one directly opposite White's knight and the one White's
// knight would stand on if the board were turned half a turn. Then the
// players take turns moving their knight a knight's move to an empty
// square (not onto a stone or the other knight), leaving a neutral stone
// on the square it left. A player who cannot move on their turn loses.
//
// Cells hold EMPTY, a player number (WHITE, BLACK) for a knight, or STONE.
// A placement is [to], a knight's move [from, to]. White moves first.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const EMPTY = 0, WHITE = 1, BLACK = 2, STONE = 3;
const other = (p) => 3 - p;

const PLAYERS = {
  [WHITE]: WHITE_PLAYER,
  [BLACK]: BLACK_PLAYER,
};

// Lichess board colours: [light, dark].
const SCHEMES = {
  brown: { name: "Brown", colours: ["#f0d9b5", "#b58863"] },
  blue: { name: "Blue", colours: ["#dee3e6", "#8ca2ad"] },
};
const colorSchemes = Object.fromEntries(Object.entries(SCHEMES).map(([key, { name, colours: [light, dark] }]) =>
  [key, { name, cellFill: (cell) => (cell.tags.dark ? dark : light) }]));

const KNIGHT_URL = {
  [WHITE]: new URL("../../common/pieces/cburnett/wN.svg", import.meta.url).href,
  [BLACK]: new URL("../../common/pieces/cburnett/bN.svg", import.meta.url).href,
};
const STONE_PIECE = { player: null, fill: "#8c8c8c", mark: "#ffffff", size: 0.65, shadow: false };

const LEAPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

// The board with each square's knight moves.
function buildBoard(size) {
  const board = squareBoard({ cols: size, look: "lichess" });
  board.leaps = board.cells.map(({ coord: { col, row } }) =>
    Int16Array.from(LEAPS.map(([dc, dr]) => board.at(col + dc, row + dr)).filter((id) => id >= 0)));
  return board;
}

// The squares each player may place their knight on: all of White's first
// rank; Black's last rank except the square opposite White's knight and
// its image under a half turn.
function placements(s) {
  const { board } = s, n = board.cols;
  if (s.turn === WHITE) return Array.from({ length: n }, (_, col) => [board.at(col, 0)]);
  const col = board.cells[s.knight[WHITE]].coord.col;
  const out = [];
  for (let c = 0; c < n; c++) if (c !== col && c !== n - 1 - col) out.push([board.at(c, n - 1)]);
  return out;
}

// The knight moves of `player`, as [from, to].
function movesFor(s, player) {
  const from = s.knight[player], leaps = s.board.leaps[from], out = [];
  for (let i = 0; i < leaps.length; i++) if (s.cells[leaps[i]] === EMPTY) out.push([from, leaps[i]]);
  return out;
}

function mobility(s, player) {
  const leaps = s.board.leaps[s.knight[player]];
  let n = 0;
  for (let i = 0; i < leaps.length; i++) if (s.cells[leaps[i]] === EMPTY) n++;
  return n;
}

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// A playout move: mostly the one that leaves the mover's knight the most
// moves and the opponent's the fewest, sometimes a random one.
function playoutMove(s, moves, rng) {
  if (rng() < 0.25) return moves[Math.floor(rng() * moves.length)];
  const p = s.turn, opp = other(p), leaps = s.board.leaps;
  let best = [], bestScore = -Infinity;
  for (const m of moves) {
    const to = m[m.length - 1];
    let mine = 0, theirs = 0;
    for (const id of leaps[to]) if (s.cells[id] === EMPTY && id !== to) mine++;
    if (s.knight[opp] >= 0) for (const id of leaps[s.knight[opp]]) if (s.cells[id] === EMPTY && id !== to) theirs++;
    const score = mine - 2 * theirs;
    if (score > bestScore) { bestScore = score; best = [m]; }
    else if (score === bestScore) best.push(m);
  }
  return best[Math.floor(rng() * best.length)];
}

const game = {
  id: "joust",
  title: "Joust",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board", choices: [{ value: 8, label: "8×8" }, { value: 9, label: "9×9" }], default: 8 },
  },
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),

  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.cells.length),
      knight: { [WHITE]: -1, [BLACK]: -1 },   // each knight's square, -1 before it is placed
      turn: WHITE,
      last: null,
      winner: null,
    };
  },

  clone(s) {
    return { ...s, cells: s.cells.slice(), knight: { ...s.knight } };
  },

  toMove: (s) => s.turn,

  legalMoves(s) {
    if (s.winner !== null) return [];
    return s.knight[s.turn] < 0 ? placements(s) : movesFor(s, s.turn);
  },

  applyMove(s, move) {
    const p = s.turn, to = move[move.length - 1];
    if (move.length === 2) s.cells[move[0]] = STONE;
    s.cells[to] = p;
    s.knight[p] = to;
    s.last = move;
    s.turn = other(p);
    if (s.knight[s.turn] >= 0 && !mobility(s, s.turn)) s.winner = p;
    return null;
  },

  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    if (s.knight[s.turn] < 0) return `${name} places their knight on their nearest row.`;
    return `${name} to move.`;
  },

  outcomeLines(s) {
    return [`${PLAYERS[other(s.winner)].name} has no legal move.`];
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((x, id) => {
      if (x === STONE) out.push({ id, ...STONE_PIECE });
      else if (x) out.push({ id, player: x, image: KNIGHT_URL[x] });
    });
    return out;
  },

  markers(s) {
    // The last move's squares, tinted Lichess's green as in the chess variants.
    return s.last ? s.last.map((id) => ({ id, kind: "tint" })) : [];
  },

  playout(s, rng) {
    while (s.winner === null) game.applyMove(s, playoutMove(s, game.legalMoves(s), rng));
    return s.winner;
  },

  // Alpha-beta on mobility: the mover's knight moves against the opponent's.
  alphaBeta: {
    evaluate(s, p) {
      if (s.knight[WHITE] < 0 || s.knight[BLACK] < 0) return 0;
      return 30 * mobility(s, p) - 40 * mobility(s, other(p));
    },
    key: positionKey,
    noisy: () => false,
    order(s, move) {
      const to = move[move.length - 1];
      let n = 0;
      for (const id of s.board.leaps[to]) if (s.cells[id] === EMPTY) n++;
      return n;
    },
  },
};

export default game;

// For tests.
export const internals = { EMPTY, WHITE, BLACK, STONE, placements, mobility };
