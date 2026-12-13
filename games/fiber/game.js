// Fiber: rules engine (pure, no DOM). See index.html for the rules text.
//
// Players alternately place stones on empty cells of a Cairo pentagonal
// patch (Filament's boards), Black first. A stone may go only on a cell
// where fewer than half of the neighbours hold the mover's own stones: at
// most two of five, or one of three. Every cell has an odd number of
// neighbours, so no empty cell is closed to both players, and a cell closed
// to a player stays closed (stones never leave). A player with no legal
// placement passes ("pass"); the other can always move, so the board always
// fills, and the game ends when it is full.
//
// Largest groups cascading decides (common/largest-groups.js): the player
// with the larger largest group wins, ties going to the next largest, and
// so on. Identical lists go to the owner of the first stone (`first`).
//
// Opening (two-stone swap, common/swap.js): Black's first turn places a
// black stone and then a white one. White then chooses a side: "keep"
// stays White, and Black places next; "swap" exchanges the two stones'
// colours, and White, now owning the first stone, places next. Either way
// the owner of the first stone places next and wins ties: the side the rules
// text calls Black, as players there trade colours instead.
//
// Mirror play: both boards have 180° rotational symmetry with no cell at
// the centre. The second player can answer every placement with its point
// reflection: the reflected cell has as many of their stones around it as
// the original had of the opponent's before that stone, so the reply is
// always legal, and the final position is its own colour-swapped mirror
// image, with identical lists. Were that a draw, the second player could
// force one whenever the opening stones are a reflected pair; giving it to
// the first stone's owner, who places first after the opening, makes
// mirroring lose instead.
//
// AI: MCTS with RAVE over the cells; playouts place at random among each
// player's legal cells, tracking per-cell neighbour counts.

import { cairoBoard } from "../../common/board/cairo.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";
import { analyzeGroups, cascadeWinner, largestGroupsHooks } from "../../common/largest-groups.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { BOARDS, ROTATION } from "../filament/boards.js";
import filament from "../filament/game.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const PASS = "pass";
const KEEP = "keep";
const other = (p) => 3 - p;

// Whether `player` may place on empty cell `id`: fewer than half of its
// neighbours hold their stones.
export function canPlace(cells, neighbours, id, player) {
  const ns = neighbours[id];
  let own = 0;
  for (const n of ns) if (cells[n] === player) own++;
  return 2 * own < ns.length;
}

function placeable(s, player) {
  const out = [];
  const { cells } = s, { neighbours } = s.board;
  for (let id = 0; id < cells.length; id++) {
    if (!cells[id] && canPlace(cells, neighbours, id, player)) out.push(id);
  }
  return out;
}

// Largest groups cascading; identical lists go to the first stone's owner.
export function decideWinner(s) {
  const winner = cascadeWinner(analyzeGroups(s.board, s.cells));
  return winner || (s.first >= 0 ? s.cells[s.first] : 0);
}

// Random playout. own[p * n + id] counts p's stones around cell id, and
// each player keeps a swap-remove list of the empty cells open to them; a
// cell leaves a player's list when it is filled or closes to them.
function playout(s, rng) {
  // Finish the opening at random, keeping the colours.
  while (opening(s)) {
    const moves = base.legalMoves(s);
    base.applyMove(s, moves[Math.floor(rng() * moves.length)]);
  }
  const { cells } = s, { neighbours } = s.board;
  const n = cells.length;
  const own = new Uint8Array(3 * n);
  const open = [null, [], []];
  const pos = [null, new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
  for (let id = 0; id < n; id++) {
    for (const nb of neighbours[id]) if (cells[nb]) own[cells[nb] * n + id]++;
  }
  for (let id = 0; id < n; id++) {
    if (cells[id]) continue;
    for (const p of [BLACK, WHITE]) {
      if (2 * own[p * n + id] < neighbours[id].length) { pos[p][id] = open[p].length; open[p].push(id); }
    }
  }
  const remove = (p, id) => {
    const i = pos[p][id];
    if (i < 0) return;
    const list = open[p], last = list.pop();
    if (last !== id) { list[i] = last; pos[p][last] = i; }
    pos[p][id] = -1;
  };
  let empty = s.empty, player = s.turn;
  while (empty) {
    const list = open[player];
    if (list.length) {
      const id = list[Math.floor(rng() * list.length)];
      cells[id] = player;
      empty--;
      remove(BLACK, id);
      remove(WHITE, id);
      for (const nb of neighbours[id]) {
        const k = player * n + nb;
        own[k]++;
        if (!cells[nb] && 2 * own[k] >= neighbours[nb].length) remove(player, nb);
      }
    }
    player = other(player);
  }
  s.empty = 0;
  s.turn = player;
  return decideWinner(s);
}

const hooks = largestGroupsHooks(PLAYERS);
const name = (p) => PLAYERS[p].name;

// Stones placed so far, and whether the opening (two stones and the
// choice of side) is still under way.
const placed = (s) => s.cells.length - s.empty;
const opening = (s) => !s.chosen;
const choosing = (s) => !s.chosen && placed(s) === 2;

const base = {
  id: "fiber",
  title: "Fiber",
  url: import.meta.url,
  players: PLAYERS,
  options: filament.options,
  // Filament's sand, and terracotta (as in Murus Gallicus) with the dark
  // theme. ownTint: per player, the tint of the cells only they may take.
  colorSchemes: {
    sand: {
      name: "Sand", cellFill: () => "#ffd890",
      ownTint: { [BLACK]: "rgba(32, 35, 41, 0.2)", [WHITE]: "rgba(255, 255, 255, 0.6)" },
      dark: {
        cellFill: () => "#976b57",
        ownTint: { [BLACK]: "rgba(32, 35, 41, 0.3)", [WHITE]: "rgba(255, 255, 255, 0.3)" },
      },
    },
  },
  pieceLabels: "Group sizes",   // Setup can show the group size on each stone
  pieceLabelsDefault: "off",
  moveLabels: { [PASS]: "Pass", [KEEP]: "Keep" },

  createBoard: cachedBoards((o) => o.size, ({ size }) => cairoBoard(BOARDS[size], { rotate: ROTATION[size] || 0 })),

  initialState(board) {
    return { board, cells: new Int8Array(board.size), turn: BLACK, empty: board.size, last: -1, first: -1, chosen: false };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove: (s) => s.turn,

  legalMoves(s) {
    if (!s.empty) return [];
    if (choosing(s)) return [KEEP];   // withSwap adds the swap
    if (opening(s)) return placeable(s, BLACK).map((id) => [id]);
    const ids = placeable(s, s.turn);
    return ids.length ? ids.map((id) => [id]) : [PASS];
  },
  applyMove(s, move) {
    if (opening(s)) {
      if (move === KEEP) {
        s.chosen = true;
        s.turn = BLACK;
      } else {
        // Black's first turn: a black stone, then a white one.
        s.cells[move[0]] = placed(s) ? WHITE : BLACK;
        s.empty--;
        s.last = move[0];
        if (s.first < 0) s.first = move[0];
        if (placed(s) === 2) s.turn = WHITE;
      }
      return null;
    }
    if (move === PASS) {
      s.last = -1;
    } else {
      s.cells[move[0]] = s.turn;
      s.empty--;
      s.last = move[0];
      if (s.first < 0) s.first = move[0];
    }
    s.turn = other(s.turn);
    return null;
  },
  outcome: (s) => (s.empty ? null : { winner: decideWinner(s) }),
  // The swap: the two stones exchange colours, and White, now owning the
  // first stone, places next.
  swapColours(s) {
    swapStones(s);
    s.chosen = true;
    s.turn = WHITE;
  },

  playout,
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  // The aid tints each empty cell closed to one player in the other's
  // color: only they may place there.
  markerAid: "Owned cells",
  aidMarkers(s, scheme) {
    const tint = (scheme || base.colorSchemes.sand).ownTint;
    const { cells } = s, { neighbours } = s.board;
    const out = [];
    for (let id = 0; id < cells.length; id++) {
      if (cells[id]) continue;
      for (const p of [BLACK, WHITE]) {
        if (!canPlace(cells, neighbours, id, p)) out.push({ id, kind: "tint", color: tint[other(p)] });
      }
    }
    return out;
  },

  markers(s, move) {
    return Array.isArray(move) ? [{ id: move[0], kind: "ring" }] : [];
  },
  turnHint(s) {
    if (!s.empty) return "";
    if (choosing(s)) {
      return `${name(WHITE)}: keep, and ${name(BLACK)} places next; or swap: the two stones exchange colors, and ${name(WHITE)} places next.`;
    }
    if (opening(s)) return `${name(BLACK)}: place a ${placed(s) ? "white" : "black"} stone.`;
    if (!placeable(s, s.turn).length) return `${name(s.turn)} cannot place a stone and must pass.`;
    return `${name(s.turn)} to place a stone.`;
  },
  ...hooks,
  outcomeLines(s) {
    const lines = hooks.outcomeLines(s);
    if (!lines[0] && s.first >= 0) lines[0] = `Every group size matches; ${name(s.cells[s.first])} placed first after the opening and wins.`;
    return lines.filter(Boolean);
  },
};

const game = withSwap(base, { offer: choosing });
game.turnHint = base.turnHint;
export default game;
