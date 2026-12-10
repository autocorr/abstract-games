// Bogey Hex: Hex in which a die roll may push each new stone aside. Pure: no DOM.
//
// The board is Hex's: a rhombus of hexagons drawn as a diamond (long diagonal
// horizontal), so the cells are flat-topped, and as in Hex turned by -60
// degrees on portrait screens (a second layout rather than `rotatable`, so
// the compass can move to a corner left empty). The die's directions belong
// to the board, not the screen: on the diamond 1 points straight up and the
// faces go round clockwise. A compass beside the board shows them.
//
// A turn is two plies: the mover places a stone on an empty cell ([id]), then
// the bogey rolls a die (a chance ply, "roll:N"; see common/dice.js) and
// moves that stone one cell in the rolled direction, if that cell is on the
// board and empty. Only then is the mover's connection checked: a stone that
// connects where it was placed but is pushed off the line does not win, and
// one pushed into a gap may. A turn changes only the mover's stones, so a
// connection can only appear at the end of its owner's turn.
//
// Swap (pie rule, common/swap.js): at White's first decision, White may take
// over Black's opening stone, wherever the bogey left it, mirrored across the
// board's diagonal as in Hex.
//
// The AI is MCTS with chance nodes. Playouts play the real rules (random
// cells, random rolls, a connection test from each stone's final cell), and
// the search keeps AMAF statistics over who owns each cell at the end.

import { rhombusBoard, rhombusFrame } from "../../common/board/hex.js";
import { goalMasks, connectsSides, extendView } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel } from "../../common/dice.js";
import { withSwap } from "../../common/swap.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const PLAYERS = {
  1: { ...BLACK_PLAYER, sides: ["N", "S"] },
  2: { ...WHITE_PLAYER, sides: ["W", "E"] },
};

const FRAME_MARGIN = 0.07;    // how far the frame reaches past the cells, in cells
const COORD_SIZE = 0.32;      // coordinate labels (as in Hex), in cells
const COORD_OFFSET = 0.27;
const COORD_FILL = "rgba(58, 63, 74, 0.5)";

const SIZES = Array.from({ length: 13 }, (_, i) => 7 + i);   // 7-19

function buildBoard({ size }) {
  const board = dress(rhombusBoard(size, { rotate: -30 }));
  board.push = pushTable(board);
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  // The second layout (see `layouts`): turned by -60 degrees, an upright
  // parallelogram with Black's edges vertical, as Hex turns its board.
  board.layouts = [board, dress(rhombusBoard(size, { rotate: -90 }), board.push)];
  board.compass = compass(board, board.push);
  return board;
}

// Goals, frame, coordinates and view for one layout of the board.
function dress(board, push) {
  board.goal = goalMasks(board, PLAYERS);
  board.frame = rhombusFrame(board, FRAME_MARGIN);
  board.coords = coordLabels(board);
  extendView(board, Object.values(board.frame).flat());
  if (push) board.compass = compass(board, push);
  return board;
}

// board.push[6 * id + k]: the cell one step from `id` in die direction k + 1
// (k = 0 straight up on the diamond, then clockwise), or -1 off the board.
// Read from the drawing, so it matches the compass.
function pushTable(board) {
  const push = new Int16Array(6 * board.size).fill(-1);
  for (const c of board.cells) {
    for (const n of board.neighbours[c.id]) {
      const o = board.cells[n];
      const angle = Math.atan2(o.x - c.x, c.y - o.y) * (180 / Math.PI);   // clockwise from up
      const k = ((Math.round(angle / 60) % 6) + 6) % 6;
      push[6 * c.id + k] = n;
    }
  }
  return push;
}

// Label positions for the coordinates, as Hex draws them: each label moves
// from its cell's centre straight out across the board's edge.
function coordLabels(board) {
  const n = board.n, u = board.unit;
  const cell = (q, r) => board.cells[board.at(q, r)];
  const outward = (a, b, inner) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    if (nx * (inner.x - a.x) + ny * (inner.y - a.y) > 0) [nx, ny] = [-nx, -ny];
    return [nx, ny];
  };
  const top = outward(cell(0, 0), cell(1, 0), cell(0, 1));
  const left = outward(cell(0, 0), cell(0, 1), cell(1, 0));
  const label = (c, [nx, ny], text) => ({ x: c.x + nx * COORD_OFFSET * u, y: c.y + ny * COORD_OFFSET * u, text });
  const texts = [];
  for (let i = 0; i < n; i++) {
    const a = cell(i, 0), b = cell(0, i);
    texts.push(label(a, top, a.tags.name.slice(0, 1)), label(b, left, b.tags.name.slice(1)));
  }
  return texts;
}

// The compass, as large as fits in an empty corner of the layout: a small
// hexagon with a spoke and the die face for each direction, pointing the
// way the push table goes on this layout. Its centre is the point outside
// the frame and inside the view's top-left quarter furthest from all their
// sides (so equally far from the frame and the view's two edges), found on
// a grid. Called once the view is final.
function compass(board, push) {
  const u = board.unit;
  // The visible area: the view, frame and margin included.
  const [minX, minY, w, h] = board.viewBox.split(" ").map(Number);
  const maxX = minX + w, maxY = minY + h;
  const inBox = ([x, y]) => Math.min(x - minX, maxX - x, y - minY, maxY - y);
  // The frame's outer corners, going round, and the distance outside them.
  const { N, E, S } = board.frame;
  const rh = [N[0], N[1], E[1], S[1]];
  const cx0 = (minX + maxX) / 2, cy0 = (minY + maxY) / 2;
  const outside = ([x, y]) => Math.max(...rh.map(([ax, ay], i) => {
    const [bx, by] = rh[(i + 1) % 4];
    const side = (px, py) => ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / Math.hypot(bx - ax, by - ay);
    return -side(x, y) * Math.sign(side(cx0, cy0));
  }));
  let best = null, room = -Infinity;
  const step = u / 8;
  for (let x = minX; x <= cx0; x += step) {          // the top-left quarter: empty
    for (let y = minY; y <= cy0; y += step) {        //   on both layouts
      const p = [x, y];
      const r = Math.min(outside(p), inBox(p));
      if (r > room) [best, room] = [p, r];
    }
  }
  const [cx, cy] = best, R = (0.6 * room) / u;   // the digits' radius, in cells: the digits reach about 0.75 of room
  // Face k + 1's direction on this layout, in radians clockwise from up.
  const mid = board.cells[board.at(board.n >> 1, board.n >> 1)];
  const dir = (k) => {
    const o = board.cells[push[6 * mid.id + k]];
    return Math.atan2(o.x - mid.x, mid.y - o.y);
  };
  const at = (k, r) => [cx + Math.sin(dir(k)) * r * u, cy - Math.cos(dir(k)) * r * u];
  const vertex = (k) => {
    const t = dir(k) + Math.PI / 6;
    return [cx + Math.sin(t) * 0.3 * R * u, cy - Math.cos(t) * 0.3 * R * u];
  };
  const hex = Array.from({ length: 6 }, (_, k) => vertex(k));
  return {
    size: 0.45 * R,
    hex,
    spokes: Array.from({ length: 6 }, (_, k) => [at(k, 0.26 * R), at(k, 0.62 * R)]),
    texts: Array.from({ length: 6 }, (_, k) => {
      const [x, y] = at(k, R);
      return { x, y, text: String(k + 1) };
    }),
  };
}

// The cell mirrored across the diagonal q = r, which swaps N/S with W/E.
const mirror = (board, id) => board.at(board.cells[id].coord.r, board.cells[id].coord.q);

// Where the bogey takes the stone on `id` with roll `roll`: the next cell
// that way if it is on the board and empty, else `id` itself.
export function pushed(board, cells, id, roll) {
  const to = board.push[6 * id + roll - 1];
  return to >= 0 && !cells[to] ? to : id;
}

// Ends the mover's turn with their stone on `to`.
function endTurn(s, to) {
  if (connectsSides(s.board, s.cells, to, s.board.goal[s.turn])) s.winner = s.turn;
  s.turn = 3 - s.turn;
  s.placed = -1;
}

export default withSwap({
  id: "bogey-hex",
  title: "Bogey Hex",
  url: import.meta.url,
  players: PLAYERS,
  // On portrait screens the shell may draw the board turned by -60 degrees,
  // as Hex's, with the compass in a corner of its own.
  layouts: (board) => board.layouts,
  options: {
    size: { label: "Board size", choices: SIZES, default: 9, testDefault: true },
  },
  placementAid: true,

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board) {
    return {
      board,
      cells: new Uint8Array(board.size),
      turn: 1,
      placed: -1,   // the stone awaiting the bogey's roll, else -1
      from: -1,     // the last turn's stone: where it was placed,
      to: -1,       //   where the bogey left it,
      roll: 0,      //   and the roll
      winner: null,
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.placed >= 0 ? CHANCE : s.turn;
  },
  currentPlayer(s) {
    return s.turn;
  },
  chances() {
    return rollOutcomes(6);
  },
  legalMoves(s) {
    if (s.winner) return [];
    if (s.placed >= 0) return rollOutcomes(6).map((o) => o.move);
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    return out;
  },
  applyMove(s, move) {
    if (Array.isArray(move)) {
      const id = move[0];
      s.cells[id] = s.turn;
      s.placed = s.from = s.to = id;
      s.roll = 0;
      return null;
    }
    const roll = rolledValue(move);
    const from = s.placed;
    const to = pushed(s.board, s.cells, from, roll);
    if (to !== from) {
      s.cells[to] = s.cells[from];
      s.cells[from] = 0;
    }
    s.roll = roll;
    s.to = to;
    endTurn(s, to);
    return { from, to, roll };
  },
  outcome(s) {
    return s.winner ? { winner: s.winner } : null;
  },
  swapColours(s) {
    const cells = new Uint8Array(s.cells.length);
    for (let id = 0; id < cells.length; id++) if (s.cells[id]) cells[mirror(s.board, id)] = 3 - s.cells[id];
    s.cells = cells;
    if (s.from >= 0) s.from = mirror(s.board, s.from);
    if (s.to >= 0) s.to = mirror(s.board, s.to);
    // A mirrored push goes the mirrored way, which is no die face: forget it.
    s.roll = 0;
    s.turn = 3 - s.turn;
  },

  // Rollouts by the real rules, without move lists: a random empty cell, a
  // random roll, and a connection test from where the stone ends up.
  playout(s, rng) {
    const { board, cells } = s;
    if (s.winner) return s.winner;
    const empty = [];
    for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
    let placed = s.placed;
    for (;;) {
      if (placed < 0) {
        if (!empty.length) break;
        const i = Math.floor(rng() * empty.length);
        placed = empty[i];
        empty[i] = empty[empty.length - 1];
        empty.pop();
        cells[placed] = s.turn;
      }
      const to = pushed(board, cells, placed, 1 + Math.floor(rng() * 6));
      if (to !== placed) {
        cells[to] = s.turn;
        cells[placed] = 0;
        empty[empty.indexOf(to)] = placed;
      }
      s.placed = placed;
      endTurn(s, to);
      placed = -1;
      if (s.winner) return s.winner;
    }
    throw new Error("Bogey Hex playout filled the board without a connection");
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  chanceView(s) {
    if (s.winner && s.roll === 0) return [];
    const pending = s.placed >= 0;
    if (!pending && s.roll === 0) return [];
    const owner = pending ? s.turn : 3 - s.turn;
    const result = pending ? null : s.from === s.to ? "stays" : `to ${s.board.cells[s.to].tags.name}`;
    return [dicePanel([pending ? null : s.roll], { title: "Bogey", owner, active: pending, result })];
  },
  // The stone just placed, or the last turn's: an outline where it was
  // placed, if the bogey moved it, and a ring where it is now.
  markers(s) {
    if (s.placed >= 0) return [{ id: s.placed, kind: "ring" }];
    if (s.to < 0) return [];
    const out = [{ id: s.to, kind: "ring" }];
    if (s.from !== s.to) out.unshift({ id: s.from, kind: "square" });
    return out;
  },
  moveText(before, move, info) {
    const name = (id) => before.board.cells[id].tags.name;
    if (!info || typeof move !== "string" || !move.startsWith("roll:")) return null;
    return info.from === info.to ? `rolled ${info.roll}, stays` : `rolled ${info.roll} to ${name(info.to)}`;
  },
  turnHint(s) {
    if (s.winner) return "";
    const name = PLAYERS[s.turn].name;
    return s.placed >= 0 ? "The bogey rolls…" : `${name}: place a stone.`;
  },
  scoreSummary(s, player) {
    const edges = player === 1 ? "black" : "white";
    return { sub: PLAYERS[player].name, title: `${PLAYERS[player].name} connects the two edges marked in ${edges}` };
  },
  boardDecor(board) {
    const { N, S, W, E } = board.frame;
    const { hex, spokes, texts, size } = board.compass;
    return [
      { polygons: [N, S], fill: PLAYERS[1].fill, stroke: "#0e0f13", width: 0.035 },
      { polygons: [W, E], fill: PLAYERS[2].fill, stroke: "#0e0f13", width: 0.035 },
      { texts: board.coords, size: COORD_SIZE, fill: COORD_FILL },
      { segments: [...spokes, ...hex.map((p, i) => [p, hex[(i + 1) % 6]])], stroke: "#8a8f99", width: 0.05 * size / 0.36 },
      { texts, size },
    ];
  },
});
