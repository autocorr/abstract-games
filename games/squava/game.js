// Squava (Néstor Romeral Andrés): the original Yavalath on a 5x5 square board. Make four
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
// The rules and the AI are in common/four-not-three.js, shared with Yavalath.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { fourNotThreeGame, lineTable, newState, decidingLines } from "../../common/four-not-three.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const CROSS = 1, CIRCLE = 2;
const PLAYERS = {
  [CROSS]: { name: "Cross", fill: "#d0312d", mark: "#ffffff" },
  [CIRCLE]: { name: "Circle", fill: "#1f5fbf", mark: "#ffffff" },
};
const N = 5;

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
  const url = svgImage(svg);
  images.set(key, url);
  return url;
}

// The board, with its neighbours as a flat table (lineTable). A points board with no lines of its own: one plain sheet of paper, with
// the grid drawn as decor between the squares (see boardDecor).
function buildBoard() {
  const board = squareBoard({ cols: N, style: "points" });
  board.lines = [];
  board.dots = [];
  return lineTable(board);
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

export default withSwap(fourNotThreeGame({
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
    return { ...newState(board, CROSS), swapRule: swap === "on" };
  },

  // The last-mark dot and the strike are drawn in the marks' images. The
  // strike also goes under the marks as a path, which fills the seams where
  // a diagonal crosses from one square's image to the next.
  markers(s, move, info, style, scheme) {
    const pen = (scheme && scheme.pen) || LIGHT;
    return decidingLines(s).map(({ ids }) => ({ id: ids[0], ids, kind: "path", color: pen.ink, width: STRIKE_WIDTH / 100 }));
  },
  piece: "mark",
}), { offer: (s) => s.swapRule && s.turn === CIRCLE });
