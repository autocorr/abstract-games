// Tumbleweed (Mike Zapawa, 2020). Pure: no DOM.
//
// Board: a hexagon of hexagons 4-8 cells on a side, a neutral stack of two
// in the center. Red moves first.
//
// Opening (Zapawa's pie rule): Red places a red stack and a white stack,
// each of height 1, on empty cells (two plies, [id] each). White then
// keeps the colors ("keep": Red moves next) or swaps (common/swap.js): the
// two stacks change colors and White moves next, so whoever owns the stack
// placed first makes the first move.
//
// A turn: place a stack of your color on any cell, its height the number
// of your stacks the cell sees along the six lines (a line stops at the
// first stack, or the board's edge). The count must be greater than the
// height already there: an empty cell, your own stack (reinforcing), the
// opponent's or the neutral stack (capturing), which the new stack
// replaces. With the option "Outsighted placements: forbidden" (atariBot's
// rule), you must also see at least as many stacks as the opponent there.
// Or pass.
//
// End: two passes in a row, scored as the rules count: your stacks, plus
// the empty cells that see more of your stacks than the opponent's. Or as
// soon as the board is settled (position.js, settledOwners): each cell
// settled for exactly one player, scored by who it is settled for. Higher
// score wins; equal scores draw.
//
// AI (ai.js): PUCT search with learned pattern weights, as atariBot does.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, SWAP } from "../../common/swap.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { randInt } from "../../common/rng.js";
import { EMPTY, RED, WHITE, NEUTRAL, Position, geometry, settledOwners } from "./position.js";
import { search } from "./ai.js";

const KEEP = "keep", PASS = "pass";
const SIZES = [4, 5, 6, 7, 8];

// atariBot's colors.
const COLORS = {
  [RED]: { fill: "#f00000", stroke: "#c80000", text: "#ffffff" },
  [WHITE]: { fill: "#ffffff", stroke: "#c8c8c8", text: "#000000" },
  [NEUTRAL]: { fill: "#7f7f7f", stroke: "#646464", text: "#323232" },
};
const BOTH_THREAT = "#f88080";   // a neutral stack either player can take
const BOARD_FILL = "#ead185";
const LAST_OUTLINE = "#000000";
const TERRITORY = { [RED]: "rgba(255, 0, 0, 0.5)", [WHITE]: "rgba(255, 255, 255, 0.5)" };

const PLAYERS = {
  [RED]: { name: "Red", fill: COLORS[RED].fill, mark: "#ffffff" },
  [WHITE]: { name: "White", fill: COLORS[WHITE].fill, mark: "#000000" },
};

function buildBoard({ size }) {
  const board = hexHexBoard(size);
  board.geo = geometry(size);
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// ---- rules ------------------------------------------------------------------------

const setupPly = (s) => s.ply < 3;
const toMove = (s) => (s.ply < 2 ? RED : s.ply === 2 ? WHITE : s.turn);

function finish(s, how) {
  const [red, white] = how === "settled" ? countOwners(s.settled) : s.pos.counts();
  s.result = { winner: red > white ? RED : white > red ? WHITE : 0, red, white, how };
}

function countOwners(owners) {
  let red = 0, white = 0;
  for (const o of owners) {
    if (o === RED) red++;
    else if (o === WHITE) white++;
  }
  return [red, white];
}

function apply(s, move) {
  const { pos } = s;
  if (s.ply < 2) {
    const [id] = move;
    const color = s.ply === 0 ? RED : WHITE;
    pos.set(id, color, 1);
    s.ply++;
    s.last = id;
    return { color, height: 1, was: EMPTY };
  }
  if (s.ply === 2) {          // keep: Red moves first
    s.ply++;
    s.turn = RED;
    return null;
  }
  s.ply++;
  if (move === PASS) {
    s.passes++;
    s.last = -1;
    s.turn = 3 - s.turn;
    if (s.passes >= 2) finish(s, "passes");
    return null;
  }
  const [id] = move;
  const was = pos.color[id], wasHeight = pos.height[id];
  pos.place(id, s.turn);
  s.passes = 0;
  s.last = id;
  const info = { color: s.turn, height: pos.height[id], was, wasHeight };
  s.turn = 3 - s.turn;
  s.settled = settledOwners(pos, s.scratch || (s.scratch = new Position(pos.geo)));
  if (s.settled) finish(s, "settled");
  return info;
}

// ---- AI -----------------------------------------------------------------------------

// The AI: in the opening, Red's stack goes on a random inner cell and
// White's where a short search finds the position closest to even for
// Red to move; White keeps or swaps by whose side the search favors.
// Later it searches (ai.js), passes when it has nothing worth playing, and
// passes to end a game it leads once the opponent has passed.
function aiMove(s, { timeMs, iterations, rng }) {
  const { pos } = s, geo = pos.geo;
  if (s.ply === 0) {
    const inner = [];
    for (let id = 0; id < geo.size; id++) if (pos.color[id] === EMPTY && geo.nb[id] === 0) inner.push(id);
    return [inner[randInt(rng, inner.length)]];
  }
  if (s.ply === 1) {
    const empties = [];
    for (let id = 0; id < geo.size; id++) if (pos.color[id] === EMPTY) empties.push(id);
    const k = Math.min(12, empties.length);
    const picks = [];
    for (let i = 0; i < k; i++) picks.push(empties.splice(randInt(rng, empties.length), 1)[0]);
    let best = picks[0], bestGap = Infinity;
    for (const id of picks) {
      const p = pos.clone();
      p.set(id, WHITE, 1);
      const r = search(p, RED, id, { timeMs: timeMs / k, iterations: Math.ceil(iterations / k), rng });
      const gap = Math.abs(r.rootWinrate - 0.5);
      if (gap < bestGap) { bestGap = gap; best = id; }
    }
    return [best];
  }
  if (s.ply === 2) {
    const r = search(pos, RED, s.last, { timeMs, iterations, rng });
    return r.rootWinrate > 0.5 ? SWAP : KEEP;
  }
  const me = s.turn;
  if (s.passes) {
    const [red, white] = pos.counts();
    if ((me === RED ? red - white : white - red) > 0) return PASS;
  }
  const r = search(pos, me, s.last, { timeMs, iterations, rng });
  return r.move < 0 ? PASS : [r.move];
}

// ---- drawing ------------------------------------------------------------------------

// A stack as atariBot draws it: a hexagon nearly filling the cell in its
// color, with its height, outlined in the color of a player who could take
// it (without being outsighted), or else in black if it was placed last.
// The digit is centered by the font's metrics rather than by
// dominant-baseline, which browsers place differently: the baseline sits
// half a cap height below the center, and a "1", whose ink lies left of
// the middle of its advance in Arial (and Helvetica and Liberation Sans,
// which share its metrics), moves right about half the difference, so its
// stem and flag look centered.
const FONT_SIZE = 1.05, CAP_HEIGHT = 0.716;
const digitX = (n) => (n === 1 ? 0.02 * FONT_SIZE : 0);
const images = new Map();
function stackImage(color, height, outline) {
  const key = `${color}-${height}-${outline}`;
  if (!images.has(key)) {
    const r = 0.9, pts = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (60 * k - 30);
      pts.push(`${(r * Math.cos(a)).toFixed(4)},${(r * Math.sin(a)).toFixed(4)}`);
    }
    const c = COLORS[color];
    images.set(key, svgImage(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.866 -1 1.732 2">` +
      `<polygon points="${pts.join(" ")}" fill="${c.fill}" stroke="${outline || c.stroke}" stroke-width="0.12" stroke-linejoin="round"/>` +
      `<text x="${digitX(height).toFixed(4)}" y="${(CAP_HEIGHT * FONT_SIZE / 2).toFixed(4)}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif" ` +
      `font-weight="700" font-size="${FONT_SIZE}" text-anchor="middle" fill="${c.text}">${height}</text></svg>`));
  }
  return images.get(key);
}

const IMAGE_SIZE = [1, 2 / Math.sqrt(3)];

function outlineOf(pos, id) {
  const c = pos.color[id];
  if (c === RED || c === WHITE) return pos.legal(id, 3 - c, true) ? COLORS[3 - c].fill : "";
  const red = pos.legal(id, RED, true), white = pos.legal(id, WHITE, true);
  return red && white ? BOTH_THREAT : red ? COLORS[RED].fill : white ? COLORS[WHITE].fill : "";
}

const name = (s, id) => s.board.cells[id].tags.name;

export const internals = { RED, WHITE, NEUTRAL, EMPTY, KEEP, PASS, Position, settledOwners };

const base = {
  id: "tumbleweed",
  title: "Tumbleweed",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 6 },
    outsighted: {
      label: "Outsighted",
      choices: [{ value: "allowed", label: "Allowed" }, { value: "forbidden", label: "Forbidden" }],
      default: "allowed",
    },
  },
  moveLabels: { [PASS]: "Pass", [KEEP]: "Keep" },
  colorSchemes: { sand: { name: "Sand", cellFill: () => BOARD_FILL } },
  markerAid: "Territory",

  createBoard: cachedBoards((o) => `${o.size}`, buildBoard),
  initialState(board, { outsighted }) {
    return {
      board,
      pos: new Position(board.geo).reset(),
      ply: 0,
      turn: RED,
      passes: 0,
      last: -1,
      restrict: outsighted === "forbidden",
      settled: null,
      result: null,
      scratch: null,
    };
  },
  clone(s) {
    return { ...s, pos: s.pos.clone(), scratch: null };
  },
  toMove,
  currentPlayer: toMove,
  legalMoves(s) {
    if (s.result) return [];
    const { pos, board } = s, n = pos.geo.size;
    if (s.ply === 2) return [KEEP];
    const out = [];
    if (s.ply < 2) {
      for (let id = 0; id < n; id++) if (pos.color[id] === EMPTY) out.push(board.moves[id]);
      return out;
    }
    for (let id = 0; id < n; id++) if (pos.legal(id, s.turn, s.restrict)) out.push(board.moves[id]);
    out.push(PASS);
    return out;
  },
  applyMove: apply,
  outcome(s) {
    return s.result ? { winner: s.result.winner } : null;
  },
  // Swap at White's decision: the two stacks change colors, and White, who
  // now owns the stack placed first, moves first.
  swapColours(s) {
    const { pos } = s;
    for (let id = 0; id < pos.geo.size; id++) {
      const c = pos.color[id];
      if (c === RED || c === WHITE) pos.set(id, 3 - c, pos.height[id]);
    }
    s.ply = 3;
    s.turn = WHITE;
  },
  aiMove,

  piecesOf(s) {
    const { pos } = s, out = [];
    for (let id = 0; id < pos.geo.size; id++) {
      const c = pos.color[id];
      if (c === EMPTY) continue;
      const outline = (setupPly(s) ? "" : outlineOf(pos, id)) || (id === s.last ? LAST_OUTLINE : "");
      out.push({
        id, player: c === NEUTRAL ? null : c, ...(c === NEUTRAL ? { fill: COLORS[NEUTRAL].fill } : {}),
        image: stackImage(c, pos.height[id], outline), imageSize: IMAGE_SIZE,
      });
    }
    return out;
  },
  // The last stack placed is outlined in black (in piecesOf), unless a
  // threat outline takes its place, as atariBot shows it.
  markers() {
    return [];
  },
  // Territory: empty cells tinted for the player who holds them, or once
  // the game is settled, every cell by who it is settled for.
  aidMarkers(s) {
    const out = [];
    const owners = s.settled || s.pos.owners();
    for (let id = 0; id < owners.length; id++) {
      if (!owners[id]) continue;
      if (!s.settled && s.pos.color[id] !== EMPTY) continue;
      out.push({ id, kind: "tint", color: TERRITORY[owners[id]] });
    }
    return out;
  },
  moveText(before, move, info) {
    if (move === KEEP) return "kept colors";
    if (move === SWAP) return "swapped";
    if (!Array.isArray(move)) return null;
    const cell = name(before, move[0]);
    if (setupPly(before)) return `${PLAYERS[info.color].name.toLowerCase()} ${cell}`;
    const suffix = info.was === EMPTY ? "" : info.was === info.color ? "+" : "x";
    return `${cell}${suffix} (${info.height})`;
  },
  turnHint(s) {
    if (s.result) return "";
    if (s.ply === 0) return "Red places a red stack to start.";
    if (s.ply === 1) return "Red places a white stack.";
    if (s.ply === 2) return "White keeps the colors (Red moves next) or swaps: the two stacks change colors and White moves next.";
    return `${PLAYERS[s.turn].name} to place a stack or pass.`;
  },
  scoreSummary(s, p) {
    const counts = s.result ? [s.result.red, s.result.white] : s.pos.counts();
    return { main: counts[p - 1], title: "Stacks and the empty cells you see more of" };
  },
  outcomeLines(s, outcome) {
    const { red, white, how } = s.result;
    const why = how === "settled" ? "Every cell is settled." : "Both players passed.";
    return [why, `Red ${red}, White ${white}.`];
  },
};

const swapped = withSwap(base);
export default { ...swapped, turnHint: base.turnHint };
