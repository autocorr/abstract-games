// Squava (Néstor Romeral Andrés): Yavalath on a 5x5 square board. Make four
// in a row without first making three. Pure: no DOM.
//
// Players place a mark on an empty square in turn, Cross first. Lines run along ranks, files and both diagonals. After a placement,
// the mover's longest line through the new mark decides: four or more wins
// at once, even if the same mark also makes a three; exactly three loses.
// A full board is a draw.
// Swap (pie rule, common/swap.js, optional, off by default): Circle may take
// over Cross's opening mark, and Cross moves next. The goals are the same
// for both players, so the marks are only exchanged.
//
// Drawn as in the book, as on paper: a red cross and a blue circle on a
// plain grid of four lines each way, a small dot by the last mark, and a
// line struck through the marks that decided the game.
//
// AI: MCTS with RAVE over the squares, with Yavalath's playouts: the mover
// takes a winning square when there is one, blocks the opponent's winning
// square when there is exactly one, and otherwise plays a random square that
// does not make a three (any square, when all would). Before searching, the
// AI takes a winning square, or blocks the opponent's only one if that is
// safe.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, swapStones } from "../../common/swap.js";

const CROSS = 1, CIRCLE = 2;
const PLAYERS = {
  [CROSS]: { name: "Cross", fill: "#d0312d", mark: "#ffffff" },
  [CIRCLE]: { name: "Circle", fill: "#1f5fbf", mark: "#ffffff" },
};
const N = 5;
// What a mark on a square would do for its owner.
const QUIET = 0, LOSE = 1, WIN = 2;

// Paper and inks: white paper in the light theme, dark paper with lighter
// inks in the dark one. ink: the grid, the last-mark dot and the strike.
const LIGHT = { paper: "#ffffff", ink: "#222222", inks: { [CROSS]: "#d0312d", [CIRCLE]: "#1f5fbf" } };
const DARK = { paper: "#1c1f25", ink: "#dcdcd6", inks: { [CROSS]: "#ff6a5f", [CIRCLE]: "#6ea4ff" } };
const colorSchemes = {
  paper: {
    name: "Paper", cellFill: () => LIGHT.paper, pen: LIGHT,
    dark: {
      cellFill: () => DARK.paper, pen: DARK,
      players: {
        [CROSS]: { ...PLAYERS[CROSS], fill: DARK.inks[CROSS] },
        [CIRCLE]: { ...PLAYERS[CIRCLE], fill: DARK.inks[CIRCLE] },
      },
    },
  },
};

// Sizes in hundredths of a square, as the marks are drawn in a 100-unit
// square image.
const GRID_WIDTH = 0.03, STRIKE_WIDTH = 6, MARK_WIDTH = 9;

// A mark as an image one square wide: a cross or circle, with the
// last-mark dot in a corner (dot), and the strikes through it (strikes:
// [[sx, sy, from, to], ...], each line's screen direction and how far it
// runs either way from the centre, in units of a half square). The dot sits
// top right, or in the first corner no diagonal strike runs into.
const images = new Map();
const CORNERS = [[1, -1], [-1, -1], [1, 1], [-1, 1]];
function markImage(pen, player, dot, strikes) {
  const key = `${pen.paper}|${player}|${dot}|${strikes.join(";")}`;
  if (images.has(key)) return images.get(key);
  const ink = pen.inks[player];
  const line = (x1, y1, x2, y2, stroke, w) =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"/>`;
  let body = player === CROSS
    ? line(22, 22, 78, 78, ink, MARK_WIDTH) + line(78, 22, 22, 78, ink, MARK_WIDTH)
    : `<circle cx="50" cy="50" r="29" fill="none" stroke="${ink}" stroke-width="${MARK_WIDTH}"/>`;
  for (const [sx, sy, from, to] of strikes) {
    body += line(50 - sx * from * 50, 50 - sy * from * 50, 50 + sx * to * 50, 50 + sy * to * 50, pen.ink, STRIKE_WIDTH);
  }
  if (dot) {
    const hit = ([cx, cy]) => strikes.some(([sx, sy]) => sx * sy && sx * cy === sy * cx);
    const [cx, cy] = CORNERS.find((c) => !hit(c)) || CORNERS[0];
    body += `<circle cx="${50 + 39 * cx}" cy="${50 + 39 * cy}" r="6" fill="${pen.ink}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${body}</svg>`;
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  images.set(key, url);
  return url;
}

// The board with each square's eight neighbours as a flat table:
// nbr[8 * id + d] (-1 off the board); directions d and d + 4 are opposite
// (square.js: 0 E, 1 NE, 2 N, 3 NW, then their opposites).
//
// A points board with no lines of its own: one plain sheet of paper, with
// the grid drawn as decor between the squares (see boardDecor).
function buildBoard() {
  const board = squareBoard({ cols: N, style: "points" });
  board.lines = [];
  board.dots = [];
  board.nbr = new Int8Array(8 * board.size);
  for (let id = 0; id < board.size; id++) for (let d = 0; d < 8; d++) board.nbr[8 * id + d] = board.step(id, d);
  // One shared (frozen) move per square, so the AI's lists of moves stay small.
  board.moves = board.cells.map((c) => Object.freeze([c.id]));
  return board;
}

// The squares of `player`'s line through `id` along axis a (directions a
// and a + 4), counting `id` itself as theirs.
function lineThrough(nbr, cells, id, player, a) {
  const out = [id];
  for (const d of [a, a + 4]) {
    for (let n = nbr[8 * id + d]; n >= 0 && cells[n] === player; n = nbr[8 * n + d]) out.push(n);
  }
  return out;
}

// The length of `player`'s longest line through `id` with a mark of theirs
// there (whatever is on `id` now).
function longest(nbr, cells, id, player) {
  let best = 1;
  for (let a = 0; a < 4; a++) {
    let len = 1;
    for (let n = nbr[8 * id + a]; n >= 0 && cells[n] === player; n = nbr[8 * n + a]) len++;
    for (let n = nbr[8 * id + a + 4]; n >= 0 && cells[n] === player; n = nbr[8 * n + a + 4]) len++;
    if (len > best) best = len;
  }
  return best;
}

// WIN, LOSE or QUIET: what `player` placing on `id` would do.
function effect(nbr, cells, id, player) {
  const len = longest(nbr, cells, id, player);
  return len >= 4 ? WIN : len === 3 ? LOSE : QUIET;
}

// Empty squares where `player` would win at once.
function winningCells(s, player) {
  const { cells } = s, { nbr } = s.board;
  const out = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id] && effect(nbr, cells, id, player) === WIN) out.push(id);
  return out;
}

// Play `s` out to the end (mutating it) and return the winner (0: a draw).
function playout(s, rng) {
  if (s.over) return s.winner;
  const { cells } = s, { nbr } = s.board;
  const empty = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id]) empty.push(id);
  const safe = [];
  while (!s.over) {
    const me = s.turn, you = 3 - me;
    let pick = -1, block = -1, blocks = 0;
    safe.length = 0;
    for (const id of empty) {
      const mine = effect(nbr, cells, id, me);
      if (mine === WIN) { pick = id; break; }
      if (mine === QUIET) safe.push(id);
      if (effect(nbr, cells, id, you) === WIN) { block = id; blocks++; }
    }
    if (pick < 0) {
      if (blocks === 1) pick = block;
      else if (safe.length) pick = safe[Math.floor(rng() * safe.length)];
      else pick = empty[Math.floor(rng() * empty.length)];
    }
    empty.splice(empty.indexOf(pick), 1);
    place(s, pick);
  }
  return s.winner;
}

// Put the mover's mark on `id` and settle the game.
function place(s, id) {
  const me = s.turn;
  const result = effect(s.board.nbr, s.cells, id, me);
  s.cells[id] = me;
  s.last = id;
  s.empty--;
  s.turn = 3 - me;
  if (result === WIN) Object.assign(s, { over: true, winner: me });
  else if (result === LOSE) Object.assign(s, { over: true, winner: 3 - me });
  else if (!s.empty) Object.assign(s, { over: true, winner: 0 });
  return result;
}

// The decisive line or lines through the last mark: those of four or more
// after a win, those of exactly three after a loss. Each as { axis, ids },
// ids in order along the line.
function decidingLines(s) {
  if (!s.over || s.last < 0 || !s.winner) return [];
  const id = s.last, player = s.cells[id];
  const lines = [0, 1, 2, 3].map((axis) => {
    const ids = lineThrough(s.board.nbr, s.cells, id, player, axis);
    const ahead = ids.slice(1).filter((n) => onRay(s.board, id, axis, n));
    const behind = ids.slice(1).filter((n) => !ahead.includes(n));
    return { axis, ids: [...behind.reverse(), id, ...ahead] };
  });
  return s.winner === player ? lines.filter((l) => l.ids.length >= 4) : lines.filter((l) => l.ids.length === 3);
}

// Whether `n` lies from `id` in direction `d`.
function onRay(board, id, d, n) {
  for (let m = board.nbr[8 * id + d]; m >= 0; m = board.nbr[8 * m + d]) if (m === n) return true;
  return false;
}

// The strikes through each square of the deciding lines, for markImage:
// square id -> [[sx, sy, from, to], ...]. Inner squares run edge to edge; the ends
// stop a little past the mark.
const OVERRUN = 0.8;
function strikes(s) {
  const out = new Map();
  for (const { axis, ids } of decidingLines(s)) {
    const [dc, dr] = s.board.dirs[axis];
    ids.forEach((id, i) => {
      const from = i === 0 ? OVERRUN : 1, to = i === ids.length - 1 ? OVERRUN : 1;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push([dc, -dr, from, to]);
    });
  }
  return out;
}

export default withSwap({
  id: "squava",
  title: "Squava",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "off",
    },
  },
  colorSchemes,

  createBoard: cachedBoards(() => "", buildBoard),
  // The grid between the squares, and the coordinates outside it.
  boardDecor(board, scheme) {
    const pen = (scheme && scheme.pen) || LIGHT;
    const lo = -0.5, hi = N - 0.5, segments = [];
    for (let k = 0; k < N - 1; k++) {
      const v = k + 0.5;
      segments.push([[v, lo], [v, hi]], [[lo, v], [hi, v]]);
    }
    const texts = [];
    for (const c of board.cells) {
      const { col, row } = c.coord;
      if (row === 0) texts.push({ x: c.x, y: c.y + 0.72, text: c.tags.name[0] });
      if (col === 0) texts.push({ x: c.x - 0.72, y: c.y, text: c.tags.name.slice(1) });
    }
    return [{ segments, stroke: pen.ink, width: GRID_WIDTH }, { texts, size: 0.24 }];
  },
  piecesOf(s, style, scheme) {
    const pen = (scheme && scheme.pen) || LIGHT;
    const struck = strikes(s);
    const out = [];
    for (let id = 0; id < s.cells.length; id++) {
      const p = s.cells[id];
      if (p) out.push({ id, player: p, image: markImage(pen, p, id === s.last, struck.get(id) || []) });
    }
    return out;
  },

  initialState(board, { swap }) {
    // last: the most recent mark's square (-1 before any).
    return {
      board, cells: new Uint8Array(board.size), turn: CROSS, empty: board.size, last: -1, over: false, winner: 0,
      swapRule: swap === "on",
    };
  },
  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.over) return [];
    const out = [];
    for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push(s.board.moves[id]);
    return out;
  },
  applyMove(s, [id]) {
    return { result: place(s, id) };
  },
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },
  swapColours: swapStones,

  playout,
  aiMove(s) {
    if (s.over) return null;
    const wins = winningCells(s, s.turn);
    if (wins.length) return s.board.moves[wins[0]];
    const threats = winningCells(s, 3 - s.turn);
    if (threats.length === 1 && effect(s.board.nbr, s.cells, threats[0], s.turn) === QUIET) return s.board.moves[threats[0]];
    return null;
  },
  amaf: {
    index: (move) => (Array.isArray(move) ? move[0] : -1),
    owners: (s) => s.cells,
  },

  // The last-mark dot and the strike are drawn in the marks' images. The
  // strike also goes under the marks as a path, which fills the seams where
  // a diagonal crosses from one square's image to the next.
  markers(s, move, info, style, scheme) {
    const pen = (scheme && scheme.pen) || LIGHT;
    return decidingLines(s).map(({ ids }) => ({ id: ids[0], ids, kind: "path", color: pen.ink, width: STRIKE_WIDTH / 100 }));
  },
  moveText(s, move, info) {
    if (!Array.isArray(move)) return null;
    const name = s.board.cells[move[0]].tags.name;
    return info.result === WIN ? `${name}: four in a row` : info.result === LOSE ? `${name}: three in a row` : name;
  },
  turnHint(s) {
    if (s.over) return "";
    return `${PLAYERS[s.turn].name} to place a mark.`;
  },
  outcomeLines(s) {
    if (!s.over) return [];
    if (!s.winner) return ["The board is full."];
    const loser = 3 - s.winner;
    const mover = s.cells[s.last];
    return mover === s.winner
      ? [`${PLAYERS[s.winner].name} made four in a row.`]
      : [`${PLAYERS[loser].name} made three in a row.`];
  },
}, { offer: (s) => s.swapRule && s.turn === CIRCLE });

export const internals = { effect, longest, winningCells, playout, WIN, LOSE, QUIET };
