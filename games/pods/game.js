// Pods, one of Dale Walton's Natal Seas games, from the designer's rules
// sheet. Pure: no DOM. The sheet's Orca is Black here and its Humpback White.
//
// Board: a hexagon of hexagons. Black, then White, places a stone on any
// space but the center. After that a turn is one of:
//   [id]        place a stone on an empty space with more friendly than
//               enemy stones next to it;
//   [from, to]  migrate: move a stone by one or more dives. A dive goes to
//               an empty neighboring space, where the enemy stones must not
//               outnumber the friendly ones (the diver included), and some
//               stone must be next to the diver both before and after it.
// Only the ends of a migration matter, so a move doesn't give its path.
//
// Territory is a player's stones and the spaces the opponent cannot enter;
// more than half the board wins. "Cannot enter" is read as never, however
// often the opponent moves while the player's stones stay put (reach() in
// position.js), which gives every space of the sheet's two territory
// diagrams as drawn. It can, rarely, count a space short, as reach() may
// overstate the opponent's. It is counted after each turn from White's
// first on.
//
// A player always has a move while the game is on: with none, their reach
// would be their stones alone, so the two territories would add up to more
// than the board and one of them to more than half. As the number of spaces
// is odd, a draw comes only from repetition, which the sheet doesn't
// mention: here a position occurring for the third time, with the same
// player to move, is a draw.
//
// The option "Swap rule" (off by default, not in the sheet) lets White swap
// instead of placing the second stone (common/swap.js).
//
// The sheet's drawing of a long migration ends with a dive that breaks the
// rule in its text (the diver, alone, beside two enemies). The text and the
// sheet's other examples are followed. Abstract Play's implementation
// (abstract-play/gameslib, src/games/pods.ts) reads it the same way: its
// legal moves matched these over 8,900 random positions, and so did its
// wins. It allows the center on the first turns, which the sheet doesn't.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { mcts, now } from "../../common/ai/mcts.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { randInt } from "../../common/rng.js";
import { SWAP, withSwap, swapStones } from "../../common/swap.js";
import { canPlace, placements, migrations, migrationPath, territories } from "./position.js";

const BLACK = 1, WHITE = 2;
const NAMES = { [BLACK]: "Black", [WHITE]: "White" };
const TRAIL = "#d8483e";
const other = (p) => 3 - p;
const opening = (s) => s.stones < 2;
const need = (s) => (s.board.size + 1) / 2;

const SAND = {
  name: "Sand", cellFill: () => "#ffd890",
  ownTint: { [BLACK]: "rgba(32, 35, 41, 0.2)", [WHITE]: "rgba(255, 255, 255, 0.6)" },
  dark: {
    cellFill: () => "#976b57",
    ownTint: { [BLACK]: "rgba(32, 35, 41, 0.3)", [WHITE]: "rgba(255, 255, 255, 0.3)" },
  },
};

function buildBoard({ size }) {
  const board = hexHexBoard(size);
  board.center = board.at(0, 0);
  return board;
}

function legalMoves(s) {
  if (s.winner !== null) return [];
  const { cells, board, turn } = s, { neighbours } = board;
  const out = [];
  if (opening(s)) {
    for (let id = 0; id < cells.length; id++) if (!cells[id] && id !== board.center) out.push([id]);
    return out;
  }
  for (const id of placements(neighbours, cells, turn)) out.push([id]);
  for (let from = 0; from < cells.length; from++) {
    if (cells[from] !== turn) continue;
    for (const to of migrations(neighbours, cells, from).keys()) {
      out.push([from, to]);
    }
  }
  return out;
}

// The moves worth a look to the AI: without migrations to spaces where the
// player could place, as placing there gains a stone.
function usefulMoves(s) {
  const { neighbours } = s.board;
  return legalMoves(s).filter((m) => m.length === 1 || !canPlace(neighbours, s.cells, m[1], s.turn));
}

// The moves the AI searches: of the useful migrations to a space, only that
// of the stone with the most friendly neighbors, which is likely to be
// missed least. Many stones can often reach the same spaces.
function searchMoves(s) {
  const { cells, turn, board } = s, out = [], best = new Map();
  for (const m of usefulMoves(s)) {
    if (m.length === 1) {
      out.push(m);
      continue;
    }
    let friends = 0;
    for (const j of board.neighbours[m[0]]) if (cells[j] === turn) friends++;
    const old = best.get(m[1]);
    if (!old || friends > old.friends) best.set(m[1], { move: m, friends });
  }
  for (const { move } of best.values()) out.push(move);
  return out;
}

// A move that wins at once, or null.
function winningMove(s) {
  if (opening(s)) return null;
  for (const move of usefulMoves(s)) {
    const t = base.clone(s);
    applyMove(t, move);
    if (t.winner === s.turn) return move;
  }
  return null;
}

function applyMove(s, move) {
  const { cells, turn } = s;
  if (move.length === 1) {
    cells[move[0]] = turn;
    s.stones++;
    s.seen = [];   // no earlier position can come back
  } else {
    cells[move[0]] = 0;
    cells[move[1]] = turn;
  }
  s.turn = other(turn);
  if (opening(s)) return null;

  s.territory = null;
  const { counts } = territory(s);
  // The mover first; no position is known where both have over half.
  for (const p of [turn, s.turn]) {
    if (s.winner === null && counts[p - 1] >= need(s)) s.winner = p;
  }
  const key = String.fromCharCode(...cells) + s.turn;
  s.seen = [...s.seen, key];
  if (s.winner === null && s.seen.filter((k) => k === key).length >= 3) s.winner = 0;
  return null;
}

function territory(s) {
  return s.territory || (s.territory = territories(s.board.neighbours, s.cells));
}

// Random placements on `s` until neither player has any. -> the territories,
// [Black's, White's].
function fill(s, rng) {
  const { cells, board } = s, { neighbours } = board, n = cells.length;
  while (opening(s)) {
    const id = randInt(rng, n);
    if (cells[id] || id === board.center) continue;
    cells[id] = s.turn;
    s.stones++;
    s.turn = other(s.turn);
  }
  // lead[id]: Black stones less White stones next to id. open[p]: the
  // spaces p may place on, with their index in slot[p] (-1: not there).
  const lead = new Int8Array(n), open = [null, [], []], slot = [null, new Int16Array(n).fill(-1), new Int16Array(n).fill(-1)];
  const set = (p, id, on) => {
    const list = open[p], at = slot[p];
    if (on === at[id] >= 0) return;
    if (on) {
      at[id] = list.length;
      list.push(id);
    } else {
      const last = list.pop();
      if (last !== id) {
        list[at[id]] = last;
        at[last] = at[id];
      }
      at[id] = -1;
    }
  };
  const update = (id) => {
    set(BLACK, id, !cells[id] && lead[id] > 0);
    set(WHITE, id, !cells[id] && lead[id] < 0);
  };
  for (let id = 0; id < n; id++) {
    for (const j of neighbours[id]) lead[id] += cells[j] === BLACK ? 1 : cells[j] === WHITE ? -1 : 0;
    update(id);
  }
  let p = s.turn;
  while (open[BLACK].length || open[WHITE].length) {
    const list = open[p];
    if (list.length) {
      const id = list[randInt(rng, list.length)];
      cells[id] = p;
      update(id);
      for (const j of neighbours[id]) {
        lead[j] += p === BLACK ? 1 : -1;
        update(j);
      }
    }
    p = other(p);
  }
  return territories(neighbours, cells).counts;
}

function playout(s, rng) {
  if (s.winner !== null) return s.winner;
  const [black, white] = fill(s, rng);
  s.winner = black > white ? BLACK : white > black ? WHITE : 0;
  return s.winner;
}

// Black's chance of winning, for the AI: half from who wins a playout and
// half from the margin, which tells close positions apart and gets a won
// game finished.
function winChance(s, rng) {
  const [black, white] = fill(s, rng);
  return 0.5 + 0.25 * Math.sign(black - white) + 0.25 * Math.tanh((black - white) / 12);
}

const base = {
  id: "pods",
  title: "Pods",
  url: import.meta.url,
  players: { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER },
  options: {
    size: { label: "Board size", choices: [5, 6, 7, 8], default: 6 },
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "off",
    },
  },
  colorSchemes: { sand: SAND },

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board, { swap }) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: BLACK,
      stones: 0,
      swapRule: swap === "on",
      winner: null,      // 0: a draw
      territory: null,   // territories() of the position, once asked for
      seen: [],          // the positions since the last placement
    };
  },
  // territory and seen are replaced, never changed, so copies may share them.
  clone: (s) => ({ ...s, cells: s.cells.slice() }),
  toMove: (s) => s.turn,
  legalMoves,
  applyMove,
  swapColours: swapStones,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  playout,

  // A ring on the last stone moved, and a migration's shortest path.
  markers(s, move) {
    if (move === SWAP) return [{ id: s.cells.findIndex(Boolean), kind: "ring" }];
    const to = move[move.length - 1], out = [];
    if (move.length === 2) {
      const cells = s.cells.slice();
      cells[move[0]] = cells[to];
      cells[to] = 0;
      const ids = migrationPath(s.board.neighbours, cells, move[0], to);
      if (ids) out.push({ id: move[0], kind: "path", ids, color: TRAIL, width: 0.08 });
    }
    out.push({ id: to, kind: "ring" });
    return out;
  },
  // The aid tints the empty spaces of each territory in its owner's color.
  markerAid: "Territory",
  aidMarkers(s, scheme) {
    if (opening(s)) return [];
    const tint = (scheme || SAND).ownTint, land = territory(s), out = [];
    for (let id = 0; id < s.cells.length; id++) {
      if (s.cells[id]) continue;
      for (const p of [BLACK, WHITE]) if (land[p][id]) out.push({ id, kind: "tint", color: tint[p] });
    }
    return out;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    return opening(s)
      ? `${NAMES[s.turn]}: place a stone on any empty space except the center.`
      : `${NAMES[s.turn]} to place a stone or migrate one.`;
  },
  scoreSummary(s, p) {
    const main = opening(s) ? 0 : territory(s).counts[p - 1];
    return { main, sub: `of ${need(s)}`, title: `Territory: your stones and the spaces your opponent cannot enter. ${need(s)} wins.` };
  },
  outcomeLines(s) {
    const [black, white] = territory(s).counts;
    const lines = [`Territory: Black ${black}, White ${white}.`];
    if (s.winner === 0) lines.unshift("The position occurred for the third time.");
    return lines;
  },
};

const offer = (s) => s.swapRule && s.stones === 1 && s.turn === WHITE;
const game = withSwap(base, { offer });
const searchGame = withSwap({ ...base, legalMoves: searchMoves, winChance, exploration: 0.2 }, { offer });
// It takes a win at once, which the search can miss far ahead, when nearly
// every move looks won, or when searchMoves leaves it out.
game.aiMove = (s, { timeMs, ...opts }) => {
  const start = now(), win = winningMove(s);
  return win || mcts(searchGame, s, { ...opts, timeMs: timeMs - (now() - start) });
};

export default game;

export const internals = { BLACK, WHITE, searchGame, usefulMoves, searchMoves };
