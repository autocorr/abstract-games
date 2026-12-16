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
// Catapult (the book's alternative rule, an option): the square the knight
// leaves stays empty, and the mover instead puts the stone on any empty
// square a knight's move from where the knight landed (the square it left
// counts, so there is always one).
//
// Cells hold EMPTY, a player number (WHITE, BLACK) for a knight, or STONE.
// A placement is [to], a knight's move [from, to], or with Catapult
// [from, to, stone]. White moves first.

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

// The knight moves of `player`, as [from, to], or [from, to, stone] with
// Catapult.
function movesFor(s, player) {
  const from = s.knight[player], leaps = s.board.leaps, out = [];
  for (const to of leaps[from]) {
    if (s.cells[to] !== EMPTY) continue;
    if (!s.catapult) { out.push([from, to]); continue; }
    for (const stone of leaps[to]) if (stone === from || s.cells[stone] === EMPTY) out.push([from, to, stone]);
  }
  return out;
}

// The cells after `move` from `s`, without playing it (for move scores):
// [the mover's knight's square, is empty(id)].
function after(s, move) {
  const [from, to, stone = from] = move.length === 1 ? [-1, move[0], -1] : move;
  return (id) => id !== to && id !== stone && (id === from || s.cells[id] === EMPTY);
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
    const to = m.length === 1 ? m[0] : m[1], empty = after(s, m);
    let mine = 0, theirs = 0;
    for (const id of leaps[to]) if (empty(id)) mine++;
    if (s.knight[opp] >= 0) for (const id of leaps[s.knight[opp]]) if (empty(id)) theirs++;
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
    catapult: { label: "Catapult", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }], default: "off" },
  },
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),

  initialState(board, opts) {
    return {
      board,
      catapult: opts.catapult === "on",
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
    const p = s.turn, to = move.length === 1 ? move[0] : move[1];
    if (move.length > 1) {
      s.cells[move[0]] = EMPTY;
      s.cells[move.length === 3 ? move[2] : move[0]] = STONE;
    }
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

  // "c1" for a placement, "c1–d3" for a move, "c1–d3, stone b4" with Catapult.
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    const text = move.slice(0, 2).map(name).join("–");
    return move.length === 3 ? `${text}, stone ${name(move[2])}` : text;
  },

  // With Catapult, once the landing square is chosen, the knight is drawn
  // there while the stone's square is picked.
  selectionPieces(s, selection) {
    if (!s.catapult || selection.length < 2) return null;
    const preview = game.clone(s);
    preview.cells[selection[0]] = EMPTY;
    preview.cells[selection[1]] = s.turn;
    return game.piecesOf(preview);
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
      const to = move.length === 1 ? move[0] : move[1], empty = after(s, move), leaps = s.board.leaps;
      const opp = s.knight[other(s.turn)];
      let n = 0;
      for (const id of leaps[to]) if (empty(id)) n++;
      if (opp >= 0) for (const id of leaps[opp]) if (empty(id)) n--;
      return n;
    },
  },
};

export default game;

// For tests.
export const internals = { EMPTY, WHITE, BLACK, STONE, placements, mobility };
