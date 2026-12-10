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
// Moves are drops from a shared supply: [slot, cell], where slot is
// board.size for a black stone and board.size + 1 for a white one. The
// supply is shown as one hand panel, below the board, for the player to move.
//
// AI: MCTS with RAVE (see `amaf` in common/ai/mcts.js), one slot per cell
// and colour: a stone counts as a move of the player who placed it. In
// self-play (0.2 s a move) RAVE beat plain MCTS in 19 of 20 games.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { svgImage } from "../../common/pieces/svg-image.js";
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
const BOARD_SIZE = 3 * SIDE * (SIDE - 1) + 1;   // 61 cells
const SCORING = 5;   // a group of this many stones or more scores

const stoneImage = (fill) => svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
  `<circle cx="50" cy="50" r="40" fill="${fill}" stroke="#0e0f13" stroke-width="3"/></svg>`);
const IMAGES = { [BLACK]: stoneImage(STONES[BLACK].fill), [WHITE]: stoneImage(STONES[WHITE].fill) };

const slotOf = (board, colour) => board.size + colour - 1;
const colourOf = (board, slot) => slot - board.size + 1;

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
  s.last = id;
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
  pieceLabels: "Group sizes",   // Setup can hide the numbers on the stones

  createBoard: cachedBoards(() => "", () => hexHexBoard(SIDE)),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),   // 0 empty, else BLACK or WHITE
      by: new Uint8Array(board.size),      // the player who placed each stone
      turn: ODD,
      stones: 0,
      last: -1,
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
      const slot = slotOf(s.board, colour);
      for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push([slot, id]);
    }
    return out;
  },
  applyMove(s, [slot, id]) {
    place(s, colourOf(s.board, slot), id);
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
    index: ([slot, id]) => 2 * id + slot - BOARD_SIZE,
    owners(s) {
      const out = new Uint8Array(2 * s.cells.length);
      for (let id = 0; id < s.cells.length; id++) if (s.cells[id]) out[2 * id + s.cells[id] - 1] = s.by[id];
      return out;
    },
  },

  // The shared supply of both colours, for whoever is to move.
  hands(s) {
    return [{
      player: s.turn,
      side: "bottom",
      slots: [BLACK, WHITE].map((colour) => ({
        id: slotOf(s.board, colour),
        image: IMAGES[colour],
        name: `${STONES[colour].name[0].toUpperCase()}${STONES[colour].name.slice(1)} stone`,
        count: null,
      })),
    }];
  },
  // Every stone shows the size of its group.
  piecesOf(s) {
    const a = analyze(s.board, s.cells);
    const out = [];
    for (let id = 0; id < s.cells.length; id++) {
      const c = s.cells[id];
      if (c) out.push({ id, player: null, fill: STONES[c].fill, mark: STONES[c].mark, label: String(a.size[a.group[id]]) });
    }
    return out;
  },
  // An outline round the last stone placed (a ring would cover its label).
  markers(s) {
    return s.last >= 0 ? [{ id: s.last, kind: "square" }] : [];
  },
  // "black d5".
  moveText(s, [slot, id]) {
    return `${STONES[colourOf(s.board, slot)].name} ${s.board.cells[id].tags.name}`;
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

export const internals = { analyze, scoring, SCORING };
