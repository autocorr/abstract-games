// Causeway, by Brian Svoboda: whittle a full board of stones down to one
// chain joining two opposite sides, and hold most of it. Pure: no DOM.
//
// The board is a square grid turned 45 degrees: diamonds at the points (x, y)
// with x + y even, 0 <= y <= 2n and 1 <= x <= 2n + 1, each adjacent to the
// four at (x +- 1, y +- 1). It starts full, a checkerboard of the diamonds,
// which here means rows of one color: black for even y, white for odd. Both
// colors have n (n + 1) stones, and a quarter turn swaps them.
//
// A turn has two plies. First a capture: one of your stones moves onto an
// adjacent stone of either color, which is removed. Then, if you like, a step:
// any one of your stones moves to an adjacent empty cell, or, by option, up to
// two cells through empty ones; "stay" declines it (and is played for you when
// there is no step to make). When the turn ends,
// a chain (of stones of either color) must join top to bottom or left to
// right. The capture may break every chain if a step can mend one, and that
// step must then be made. Stones on no chain stay. If you have no capture, you
// pass, without a step.
//
// The game ends when neither player has a capture. Every turn but a pass
// removes a stone, so it does end. A spare stone joined to a chain could
// always capture, so what is left there is a bare chain, the causeway, though
// loose stones may stand elsewhere. Most stones in the causeway wins.
//
// Why there are no ties: adjacent cells differ by one in y and by one in x. A
// bare chain runs from y = 0 to y = 2n, or from x = 1 to x = 2n + 1, with no cell
// to spare, so in an even number of steps: an odd number of stones.

import { makeBoard, gridName } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { search } from "./ai.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const CHAIN_COLOR = "#e0702a";   // the causeway's cells, and dots on stones that every chain needs

function causewayBoard(n) {
  const far = 2 * n, specs = [];
  for (let y = 0; y <= far; y++) {
    for (let x = 1; x <= far + 1; x++) {
      if ((x + y) % 2) continue;
      const edges = [];
      if (y === 0) edges.push("N");
      if (y === far) edges.push("S");
      if (x === 1) edges.push("W");
      if (x === far + 1) edges.push("E");
      specs.push({
        x, y,
        poly: [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]],
        coord: { col: x - 1, row: far - y },
        tags: { name: gridName(x - 1, far - y), dark: y % 2 === 0, edges },
      });
    }
  }
  const board = makeBoard(specs);
  // The two pairs of opposite sides, each side as the set of its cells.
  const side = (name) => new Set(board.cells.filter((c) => c.tags.edges.includes(name)).map((c) => c.id));
  board.spans = [[side("N"), side("S")], [side("W"), side("E")]];
  return board;
}

// A shortest chain of stones joining two opposite sides, leaving out the cell
// `skip` (-1 for none), as ids from side to side, or null if there is none.
function findChain(board, cells, skip = -1) {
  for (const [starts, goals] of board.spans) {
    const from = new Int16Array(board.size).fill(-2);   // -2 unseen, -1 a start
    const queue = [];
    for (const id of starts) if (cells[id] && id !== skip) { from[id] = -1; queue.push(id); }
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (goals.has(id)) {
        const chain = [];
        for (let at = id; at >= 0; at = from[at]) chain.push(at);
        return chain;
      }
      for (const n of board.neighbours[id]) {
        if (cells[n] && n !== skip && from[n] === -2) { from[n] = id; queue.push(n); }
      }
    }
  }
  return null;
}

// s.chain is some shortest chain found earlier and still whole (or null in the
// middle of a turn that has broken them all), so a stone off it can leave
// freely, and only a stone on it needs a search.
const canLeave = (s, id) => !s.chain.includes(id) || findChain(s.board, s.cells, id) !== null;

const countStones = (s, p) => s.cells.reduce((sum, v) => sum + (v === p), 0);

const stonesBeside = (s, id) => s.board.neighbours[id].filter((n) => s.cells[n]);

// The empty cells that a step from the cell `id` can reach: adjacent, or two
// away through an empty one, turning or not. This works both ways, so from an
// empty cell the set `stones` gets the stones that can reach it.
function reachable(s, id, stones = null) {
  const { cells, board: { neighbours } } = s, out = [];
  const visit = (n) => {
    if (cells[n]) { if (stones) stones.add(n); }
    else if (n !== id && !out.includes(n)) out.push(n);
  };
  neighbours[id].forEach(visit);
  if (s.reach === 2) for (const near of out.slice()) neighbours[near].forEach(visit);
  return out;
}

// The empty cells where one more stone would complete a chain.
function gaps(board, cells) {
  const out = new Set();
  for (const sides of board.spans) {
    const [a, b] = sides.map((side) => {
      const near = new Uint8Array(board.size), queue = [];   // on the side, or beside stones joined to it
      for (const id of side) near[id] = 1;
      for (const id of side) if (cells[id]) queue.push(id);
      for (const id of queue) for (const n of board.neighbours[id]) if (!near[n]) { near[n] = 1; if (cells[n]) queue.push(n); }
      return near;
    });
    for (let id = 0; id < cells.length; id++) if (!cells[id] && a[id] && b[id]) out.add(id);
  }
  return out;
}

// Whether a chain stands after the stone on `from` steps to the empty cell `to`.
function holds(s, from, to) {
  if (s.chain && !s.chain.includes(from)) return true;
  const { cells } = s, v = cells[from];
  cells[from] = 0;
  cells[to] = v;
  const chain = findChain(s.board, cells);
  cells[to] = 0;
  cells[from] = v;
  return chain !== null;
}

// The steps of either color's stones that mend a broken chain, passed to
// `found` until it returns true.
function eachMend(s, found) {
  for (const to of gaps(s.board, s.cells)) {
    const stones = new Set();
    reachable(s, to, stones);
    for (const from of stones) if (holds(s, from, to) && found(from, to)) return;
  }
}

// The steps of the player to move that mend a broken chain; with `any`, at most one.
function mendingSteps(s, any = false) {
  const out = [];
  eachMend(s, (from, to) => s.cells[from] === s.turn && out.push([from, to]) > 0 && any);
  return out;
}

// Which of the stones beside `from`, a stone of player p that every chain
// needs, it may capture: a step must be able to mend a chain afterwards. One
// of p's other stones may do so whatever was captured, or else the capturing
// stone itself, from where it lands.
function daringCaptures(s, p, from, targets) {
  const cells = s.cells.slice(), menders = new Set();
  cells[from] = 0;
  let free = false;
  eachMend({ ...s, cells, chain: null }, (stone) => {
    menders.add(stone);
    return (free = cells[stone] === p);
  });
  return free ? targets : targets.filter((n) => menders.has(n));
}

// Player p's captures; with `any`, one or more of them if there are any.
function captures(s, p = s.turn, any = false) {
  const out = [];
  for (let id = 0; id < s.cells.length; id++) {
    if (s.cells[id] !== p) continue;
    let targets = stonesBeside(s, id);
    if (targets.length && !canLeave(s, id)) targets = daringCaptures(s, p, id, targets);
    for (const n of targets) out.push([id, n]);
    if (any && out.length) break;
  }
  return out;
}

// The second ply of a turn.
function steps(s) {
  if (!s.chain) return mendingSteps(s);
  const out = [];
  s.cells.forEach((v, id) => {
    if (v === s.turn) for (const n of reachable(s, id)) if (holds(s, id, n)) out.push([id, n]);
  });
  return [...out, "stay"];
}

// Whether the player to move has any step, a chain standing.
const canStep = (s) => s.cells.some((v, id) => v === s.turn && reachable(s, id).some((n) => holds(s, id, n)));

function generateMoves(s) {
  if (s.stepping) return steps(s);
  const out = captures(s);
  return out.length ? out : ["pass"];
}

// The turn is over: the other player's, or the end if neither has a capture.
function endTurn(s) {
  s.stepping = false;
  s.turn = other(s.turn);
  if (captures(s, s.turn, true).length || captures(s, other(s.turn), true).length) return;
  const lead = s.chain.reduce((sum, id) => sum + (s.cells[id] === BLACK ? 1 : -1), 0);
  s.winner = lead > 0 ? BLACK : WHITE;
}

function play(s, move) {
  s.moves = null;
  if (move === "pass") {
    s.last = [];
    s.turn = other(s.turn);
    return;
  }
  if (move === "stay") return endTurn(s);
  const [from, to] = move;
  s.cells[to] = s.turn;
  s.cells[from] = 0;
  if (!s.chain || s.chain.includes(from)) s.chain = findChain(s.board, s.cells);
  if (s.stepping) {
    s.last = [...s.last, move];
    return endTurn(s);
  }
  s.last = [move];
  s.stepping = true;
  if (s.chain && !canStep(s)) endTurn(s);
}

// The AI: { move, winner, iterations } (see search).
const think = (s, opts) => search({ clone: game.clone, legalMoves: game.legalMoves, play, mendingSteps }, s, opts);

const game = {
  id: "causeway",
  title: "Causeway",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: {
      label: "Board",
      choices: [4, 5, 6, 7].map((n) => ({ value: n, label: `${2 * n * (n + 1)} cells` })),
      default: 5,
    },
    step: { label: "After capturing", choices: [{ value: 1, label: "Single step" }, { value: 2, label: "Double step" }], default: 1 },
  },
  // Murus Gallicus's boards: parchment, and terracotta with the dark theme.
  colorSchemes: {
    parchment: { name: "Parchment", cellFill: () => "#f1ebcf", dark: { cellFill: () => "#7a5848" } },
  },
  moveLabels: { pass: "Pass", stay: "No step" },

  createBoard: cachedBoards((o) => o.size, (o) => causewayBoard(o.size)),

  initialState(board, opts) {
    const cells = Uint8Array.from(board.cells, (c) => (c.tags.dark ? BLACK : WHITE));
    return {
      board,
      cells,
      turn: BLACK,
      reach: opts.step,                 // how many cells a step may go
      stepping: false,                  // whether the turn's capture is made, and its step is to come
      chain: findChain(board, cells),   // a chain joining two sides, or null if a capture has broken them all; the causeway once the game is over
      moves: null,                      // cached legal moves
      last: [],                         // the last turn's capture and step
      winner: null,
    };
  },

  // chain, moves and last are replaced, never changed in place, so copies share them.
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    if (s.winner !== null) return [];
    if (!s.moves) s.moves = generateMoves(s);
    return s.moves;
  },

  applyMove: play,

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  aiMove: (s, opts) => think(s, opts).move,

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    if (s.stepping) return s.chain ? `${name} may step to an empty cell.` : `${name} must mend the chain with a step.`;
    return game.legalMoves(s)[0] === "pass" ? `${name} has no capture and must pass.` : `${name} to capture.`;
  },

  // A capture is "e4×f5" and a step "e4–d5"; declining one goes unsaid.
  moveText(s, move) {
    if (move === "stay") return "";
    if (move === "pass" || s.stepping) return null;
    return move.map((id) => s.board.cells[id].tags.name).join("×");
  },

  markers(s) {
    const out = [];
    if (s.winner !== null) for (const id of s.chain) out.push({ id, kind: "tint", color: CHAIN_COLOR });
    for (const [from, to] of s.last) {
      if (!s.cells[from]) out.push({ id: from, kind: "tint" });
      if (s.cells[to]) out.push({ id: to, kind: "ring" });
    }
    return out;
  },

  markerAid: "Stones that every chain needs",
  aidMarkers(s) {
    if (s.winner !== null || !s.chain) return [];
    return s.chain.filter((id) => !canLeave(s, id)).map((id) => ({ id, kind: "dot", color: CHAIN_COLOR }));
  },

  scoreSummary(s, player) {
    const n = countStones(s, player);
    return { main: n, sub: n === 1 ? "stone" : "stones", title: `${PLAYERS[player].name}'s stones on the board` };
  },

  outcomeLines(s) {
    if (s.winner === null) return [];
    return [`${PLAYERS[s.winner].name} holds ${s.chain.filter((id) => s.cells[id] === s.winner).length} of the causeway's ${s.chain.length} stones.`];
  },
};

export default game;

// For tests.
export const internals = { BLACK, WHITE, findChain, canLeave, captures, think };
