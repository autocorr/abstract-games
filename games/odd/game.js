// Odd (Nick Bentley, 2007): make the number of large groups odd, or even.
// Pure: no DOM.
//
// Board: a hexagon of hexagons, 5 on a side (61 cells). Neither colour
// belongs to a player: on a turn, either player places a black or a white
// stone on an empty cell. The first player is Odd, the second Even. When the
// board is full, count the scoring groups (connected stones of one colour,
// five or more of them) of both colours together: Odd wins if the count is
// odd, Even if it is even (zero included). There are no draws.
//
// The shared supply is two pockets on the board, light grey hexagons below
// it holding a black and a white stone: cells CELLS and CELLS + 1, past the
// playing cells and joined to none of them. A move is [pocket, cell].
//
// AI: MCTS with RAVE (see `amaf` in common/ai/mcts.js), one slot per cell
// and colour: a stone counts as a move of the player who placed it. In
// self-play (0.2 s a move) RAVE beat plain MCTS in 19 of 20 games.

import { hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { makeBoard, attachGrid } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const ODD = 1, EVEN = 2;
const PLAYERS = {
  [ODD]: { name: "Odd", fill: "#d55e00", mark: "#ffffff" },
  [EVEN]: { name: "Even", fill: "#0072b2", mark: "#ffffff" },
};
const BLACK = 1, WHITE = 2;
const STONES = {
  [BLACK]: { name: "black", fill: BLACK_PLAYER.fill, mark: BLACK_PLAYER.mark },
  [WHITE]: { name: "white", fill: WHITE_PLAYER.fill, mark: WHITE_PLAYER.mark },
};
const SIDE = 5;
const CELLS = 3 * SIDE * (SIDE - 1) + 1;   // 61 playing cells
const SCORING = 5;   // a group of this many stones or more scores
const POCKET_FILL = "#d9d9d9";
const POCKET_GAP = 0.4;   // between the board's bottom row and the pockets

const pocketOf = (colour) => CELLS + colour - 1;
const colourOf = (pocket) => pocket - CELLS + 1;

// The hex-hex board with the two pockets side by side below its bottom row.
function buildBoard() {
  const base = hexHexBoard(SIDE);
  const specs = base.cells.map(({ x, y, poly, coord, tags }) => ({ x, y, poly, coord, tags }));
  const bottom = Math.max(...base.cells.map((c) => c.y));
  const y = bottom + 1.5 + POCKET_GAP, half = Math.sqrt(3) / 2;
  for (const colour of [BLACK, WHITE]) {
    const x = colour === BLACK ? -half : half;
    const poly = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (60 * k - 30);
      poly.push([x + Math.cos(a), y + Math.sin(a)]);
    }
    const name = `${STONES[colour].name} stones`;
    specs.push({ x, y, poly, coord: { q: 100, r: 100 + colour }, tags: { name, pocket: colour } });
  }
  const board = makeBoard(specs, { neighbours: [...base.neighbours, [], []] });
  return attachGrid(board, DIRS6,
    (c) => (Array.isArray(c) ? c.join(",") : `${c.q},${c.r}`),
    (c, [dq, dr]) => [c.q + dq, c.r + dr]);
}

// ---- groups --------------------------------------------------------------

// Groups of connected same-coloured stones: group[id] is the stone's group
// index (-1 if empty), size[g] and colour[g] describe group g.
function analyze(board, cells) {
  const group = new Int16Array(cells.length).fill(-1);
  const size = [], colour = [];
  const stack = [];
  for (let start = 0; start < cells.length; start++) {
    const c = cells[start];
    if (!c || group[start] >= 0) continue;
    const g = size.length;
    let n = 0;
    group[start] = g;
    stack.push(start);
    while (stack.length) {
      const id = stack.pop();
      n++;
      for (const nb of board.neighbours[id]) {
        if (cells[nb] === c && group[nb] < 0) { group[nb] = g; stack.push(nb); }
      }
    }
    size.push(n);
    colour.push(c);
  }
  return { group, size, colour };
}

// Scoring groups of each colour: [total, black, white].
function scoring(a) {
  let black = 0, white = 0;
  for (let g = 0; g < a.size.length; g++) {
    if (a.size[g] < SCORING) continue;
    if (a.colour[g] === BLACK) black++;
    else white++;
  }
  return [black + white, black, white];
}

const winnerOf = (cells, board) => (scoring(analyze(board, cells))[0] % 2 ? ODD : EVEN);

// ---- moves ---------------------------------------------------------------

function place(s, colour, id) {
  s.cells[id] = colour;
  s.by[id] = s.turn;
  s.stones++;
  if (s.stones === s.cells.length) s.winner = winnerOf(s.cells, s.board);
  else s.turn = 3 - s.turn;
}

// ---- text ----------------------------------------------------------------

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function countText(s) {
  const [total, black, white] = scoring(analyze(s.board, s.cells));
  if (!total) return "no scoring groups";
  return `${plural(total, "scoring group")} (${black} black, ${white} white)`;
}

export default {
  id: "odd",
  title: "Odd",
  url: import.meta.url,
  players: PLAYERS,
  options: {},

  // The board's usual colour, with the pockets light grey.
  colorSchemes: {
    sand: { name: "Sand", cellFill: (cell) => (cell.tags.pocket ? POCKET_FILL : "#ffd890") },
  },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(CELLS),   // 0 empty, else BLACK or WHITE (pockets excluded)
      by: new Uint8Array(CELLS),      // the player who placed each stone
      turn: ODD,
      stones: 0,
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice(), by: s.by.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.winner !== null) return [];
    const out = [];
    for (const colour of [BLACK, WHITE]) {
      const pocket = pocketOf(colour);
      for (let id = 0; id < CELLS; id++) if (!s.cells[id]) out.push([pocket, id]);
    }
    return out;
  },
  applyMove(s, [pocket, id]) {
    place(s, colourOf(pocket), id);
    return null;
  },
  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // Fill the empty cells in random order with random colours, the players
  // taking turns.
  playout(s, rng) {
    const { cells, by } = s;
    const empty = [];
    for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
    let player = s.turn;
    for (let i = empty.length - 1; i >= 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      cells[empty[j]] = rng() < 0.5 ? BLACK : WHITE;
      by[empty[j]] = player;
      player = 3 - player;
      empty[j] = empty[i];
    }
    s.stones = cells.length;
    s.winner = winnerOf(cells, s.board);
    return s.winner;
  },

  // RAVE slots: 2 * cell + colour - 1, owned by whoever placed that stone.
  amaf: {
    index: ([pocket, id]) => 2 * id + pocket - CELLS,
    owners(s) {
      const out = new Uint8Array(2 * s.cells.length);
      for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out[2 * id + s.cells[id] - 1] = s.by[id];
      return out;
    },
  },

  // Neutral stones, and one in each pocket; the shell rings the last stone
  // placed in its contrasting colour.
  piecesOf(s) {
    const out = [BLACK, WHITE].map((c) => ({ id: pocketOf(c), player: null, fill: STONES[c].fill, mark: STONES[c].mark }));
    for (let id = 0; id < s.cells.length; id++) {
      const c = s.cells[id];
      if (c) out.push({ id, player: null, fill: STONES[c].fill, mark: STONES[c].mark });
    }
    return out;
  },
  // "black d5".
  moveText(s, [pocket, id]) {
    return `${STONES[colourOf(pocket)].name} ${s.board.cells[id].tags.name}`;
  },
  scoreSummary(s, player) {
    const name = PLAYERS[player].name;
    return { sub: name, title: `${name} wins with ${player === ODD ? "an odd" : "an even"} number of scoring groups` };
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const [total] = scoring(analyze(s.board, s.cells));
    return `${PLAYERS[s.turn].name}: place a black or white stone. Scoring groups now: ${total}.`;
  },
  outcomeLines(s) {
    return [`${countText(s)[0].toUpperCase()}${countText(s).slice(1)}.`];
  },
};

export const internals = { analyze, scoring, SCORING, CELLS, pocketOf };
