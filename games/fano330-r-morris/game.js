// Fano330-R-Morris (Masahiro Nakajima, 2015): a ruthless game on the Fano
// plane, which you can lose on your own turn but never win. Pure: no DOM.
//
// The board is the Fano plane drawn as a triangle: seven spaces, numbered as
// in the published rules, on seven lines of three (the three sides, the
// three medians and the inscribed circle):
//   {1,2,4} (the circle), {5,2,3}, {3,4,6}, {6,1,5}, {2,7,6}, {4,7,5}, {1,7,3}.
// Corners 3, 5 and 6; side midpoints 2, 4 and 1 (on the circle); 7 at the
// centre, laid out as in the rulebook's figure 1. Each straight line is listed end, middle, end, and a space is
// adjacent to the next one along a line: the three on the circle are all
// adjacent to each other.
//
// Each player has two circles and two triangles. A space holds a stack of at
// most two pieces, never two identical ones (same color and shape). First
// the players place their pieces in turn (moves [slot, space], the slot a
// hand-panel id past the board's cells); then they move the top piece of a
// stack that is theirs to an adjacent space ([from, to]). The mover loses
// if, after their move, the tops of some line's three spaces are all one
// color or all one shape, and the player to move loses if they have no
// move. A position repeated (same stacks, same player to move) is a draw.

import { makeBoard, extendView, offsetOutline } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const WHITE = 1, BLACK = 2;
const other = (p) => 3 - p;
const SPACES = 7;

// Piece codes: 0 empty, then a color's circle and triangle.
const CIRCLE = 0, TRIANGLE = 1;
const code = (player, shape) => 2 * (player - 1) + shape + 1;
const ownerOf = (c) => (c + 1) >> 1;          // 1, 2 -> WHITE; 3, 4 -> BLACK
const shapeOf = (c) => (c - 1) & 1;
const SHAPE_NAME = ["circle", "triangle"];
const SHAPE_MARK = ["○", "△"];

// Hand slots: ids SPACES + code - 1 (7..10).
const slotOf = (c) => SPACES + c - 1;
const codeOfSlot = (id) => id - SPACES + 1;

// Lines as space ids (the published numbers less one), each straight one
// end, middle, end.
const LINES = [[1, 2, 4], [5, 2, 3], [3, 4, 6], [6, 1, 5], [2, 7, 6], [4, 7, 5], [1, 7, 3]]
  .map((l) => l.map((n) => n - 1));
const CIRCLE_LINE = 0;

// Neighbours along the lines: consecutive spaces of a straight line, and
// every pair on the circle.
const NEIGHBOURS = (() => {
  const sets = Array.from({ length: SPACES }, () => new Set());
  const link = (a, b) => { sets[a].add(b); sets[b].add(a); };
  LINES.forEach(([a, b, c], i) => {
    link(a, b); link(b, c);
    if (i === CIRCLE_LINE) link(a, c);
  });
  return sets.map((s) => [...s].sort((a, b) => a - b));
})();

// ---- the board ----------------------------------------------------------------

// A triangle pointing up, its corners R from the centre: the circle through
// the side midpoints has radius R / 2, the distance between neighbours on a
// median.
const R = 2, SPACE = 0.4, LINE = 0.06, MARGIN = 0.85;
const POINT = 0.17;       // a space's drawn point, its diameter
const LABEL_OUT = 0.68;
const LABEL_ANGLE = { 7: 60, 5: 270 };   // a space number's distance from the space
const deg = (a) => (a * Math.PI) / 180;
const polar = (r, a) => [r * Math.cos(deg(a)), -r * Math.sin(deg(a))];

// Space centres by published number: corners 6 (top), 3 (lower left),
// 5 (lower right); midpoints 4 (left side), 1 (right side), 2 (bottom).
const CORNER = { 6: 90, 3: 210, 5: 330 };
const MIDPOINT = { 1: 30, 4: 150, 2: 270 };
function spaceCentre(n) {
  if (n === 7) return [0, 0];
  return CORNER[n] !== undefined ? polar(R, CORNER[n]) : polar(R / 2, MIDPOINT[n]);
}

const circle = (cx, cy, r, k = 40) =>
  Array.from({ length: k }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / k), cy + r * Math.sin((2 * Math.PI * i) / k)]);

const TRIANGLE_POLY = [6, 3, 5].map(spaceCentre);
const PANEL = offsetOutline(TRIANGLE_POLY, MARGIN);

function buildBoard() {
  const cells = [];
  for (let n = 1; n <= SPACES; n++) {
    const [x, y] = spaceCentre(n);
    // An invisible click target round the space's point (drawn as decor).
    cells.push({ x, y, poly: circle(x, y, SPACE), tags: { name: String(n), seamless: true } });
  }
  return extendView(makeBoard(cells, { neighbours: NEIGHBOURS, pad: 0.08 }), PANEL);
}

// A thick segment from a to b, as a polygon.
function bar([x1, y1], [x2, y2], w) {
  const l = Math.hypot(x2 - x1, y2 - y1), nx = (-(y2 - y1) / l) * (w / 2), ny = ((x2 - x1) / l) * (w / 2);
  return [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]];
}

// The board's lines as polygons (drawn under the spaces): the sides and
// medians as bars, the circle as a ring.
function linePolygons() {
  const out = [];
  LINES.forEach(([a, , c], i) => {
    if (i !== CIRCLE_LINE) out.push(bar(spaceCentre(a + 1), spaceCentre(c + 1), LINE));
  });
  // The circle as one polygon: its outer edge, then its inner edge the
  // other way round, which leaves a hole.
  const outer = circle(0, 0, R / 2 + LINE / 2, 96), inner = circle(0, 0, R / 2 - LINE / 2, 96);
  out.push([...outer, outer[0], inner[0], ...inner.reverse()]);
  return out;
}

// Each space as a point: a segment of no length, drawn with round caps.
const SPACE_POINTS = Array.from({ length: SPACES }, (_, id) => {
  const p = spaceCentre(id + 1);
  return [p, p];
});

// Each space's number, outward from the centre, except where that would
// meet the space's stack (drawn below right and above left of the point):
// 7's up and right, between two medians, and 5's straight down.
function labelTexts() {
  const out = [];
  for (let n = 1; n <= SPACES; n++) {
    const [x, y] = spaceCentre(n);
    const l = Math.hypot(x, y);
    const [dx, dy] = LABEL_ANGLE[n] !== undefined ? polar(1, LABEL_ANGLE[n]) : [x / l, y / l];
    out.push({ x: x + dx * LABEL_OUT, y: y + dy * LABEL_OUT, text: String(n) });
  }
  return out;
}

// ---- pieces -------------------------------------------------------------------

const INK = { [WHITE]: { fill: WHITE_PLAYER.fill, stroke: "#3a3f4a" }, [BLACK]: { fill: BLACK_PLAYER.fill, stroke: "#0b0c0f" } };

const OVERLAP = "#8a8f98";   // the upper piece's outline where it covers the lower

// Piece c's shape centred on (x, y), r its size (a circle's radius), with
// the given paint attributes.
function shapeSvg(c, x, y, r, paint) {
  if (shapeOf(c) === CIRCLE) return `<circle cx="${x}" cy="${y}" r="${r}" ${paint}/>`;
  // An equilateral triangle, its corners 1.25 r from its centre, which is
  // put a quarter of that below (x, y) so that its height is centred.
  const rc = 1.25 * r, cy = y + rc / 4, hx = rc * Math.cos(deg(30));
  const pts = [[x, cy - rc], [x + hx, cy + rc / 2], [x - hx, cy + rc / 2]].map((p) => p.map((v) => +v.toFixed(2)).join(","));
  return `<polygon points="${pts.join(" ")}" stroke-linejoin="round" ${paint}/>`;
}

const piece = (c, x, y, r) => {
  const { fill, stroke } = INK[ownerOf(c)];
  return shapeSvg(c, x, y, r, `fill="${fill}" stroke="${stroke}" stroke-width="3"`);
};

const SHADOW = '<filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-opacity="0.45"/></filter>';

// A space's stack, its pieces all one size: the lower piece (or a single
// one) below right of the space's point, the upper piece above left of it,
// outlined in gray where it covers the lower one. centred: a single piece
// in the middle instead (for the hand panels).
const PIECE = 27, SHIFT = 9;
const STACK_SIZE = 1.2;   // a stack's image, in cells (neighbours are a cell apart)
const LOW = 50 + SHIFT, HIGH = 50 - SHIFT;
const images = new Map();
function stackImage(lower, upper = 0, centred = false) {
  const key = lower * 8 + upper + (centred ? 64 : 0);
  if (!images.has(key)) {
    let body;
    if (centred) body = `<g filter="url(#s)">${piece(lower, 50, 50, PIECE)}</g>`;
    else {
      body = `<g filter="url(#s)">${piece(lower, LOW, LOW, PIECE)}</g>`;
      if (upper) {
        body += `<clipPath id="c">${shapeSvg(lower, LOW, LOW, PIECE + 2, "")}</clipPath>` +
          `<g filter="url(#s)">${piece(upper, HIGH, HIGH, PIECE)}</g>` +
          `<g clip-path="url(#c)">${shapeSvg(upper, HIGH, HIGH, PIECE, `fill="none" stroke="${OVERLAP}" stroke-width="3.5"`)}</g>`;
      }
    }
    images.set(key, svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${SHADOW}</defs>${body}</svg>`));
  }
  return images.get(key);
}

// ---- rules --------------------------------------------------------------------

const topOf = (s, id) => s.upper[id] || s.lower[id];

// Can piece c go on space id? Onto an empty space, or onto a single piece
// that is not the same as it.
const canStack = (s, id, c) => !s.lower[id] || (!s.upper[id] && s.lower[id] !== c);

const placing = (s) => s.hand.some((n) => n > 0);

function movesFor(s, p) {
  const out = [];
  if (placing(s)) {
    for (const shape of [CIRCLE, TRIANGLE]) {
      const c = code(p, shape);
      if (!s.hand[c]) continue;
      for (let id = 0; id < SPACES; id++) if (canStack(s, id, c)) out.push([slotOf(c), id]);
    }
    return out;
  }
  for (let from = 0; from < SPACES; from++) {
    const c = topOf(s, from);
    if (!c || ownerOf(c) !== p) continue;
    for (const to of NEIGHBOURS[from]) if (canStack(s, to, c)) out.push([from, to]);
  }
  return out;
}

// The first line whose three tops are all one color or all one shape, or -1.
function sameLine(s) {
  for (let i = 0; i < LINES.length; i++) {
    const [a, b, c] = LINES[i].map((id) => topOf(s, id));
    if (!a || !b || !c) continue;
    if (ownerOf(a) === ownerOf(b) && ownerOf(b) === ownerOf(c)) return i;
    if (shapeOf(a) === shapeOf(b) && shapeOf(b) === shapeOf(c)) return i;
  }
  return -1;
}

// The position as a number: a base-25 digit per space (lower * 5 + upper),
// and the player to move. 25^7 * 2 < 2^53.
function positionKey(s) {
  let k = 0;
  for (let id = 0; id < SPACES; id++) k = k * 25 + s.lower[id] * 5 + s.upper[id];
  return k * 2 + s.turn - 1;
}

function play(s, move) {
  const p = s.turn;
  let c;
  if (move[0] >= SPACES) {
    c = codeOfSlot(move[0]);
    s.hand[c]--;
  } else {
    const from = move[0];
    if (s.upper[from]) { c = s.upper[from]; s.upper[from] = 0; } else { c = s.lower[from]; s.lower[from] = 0; }
  }
  const to = move[1];
  if (s.lower[to]) s.upper[to] = c; else s.lower[to] = c;
  s.last = move;
  s.turn = other(p);
  const line = sameLine(s);
  if (line >= 0) {
    s.line = line;
    s.winner = other(p);
    s.reason = "line";
    return null;
  }
  const key = positionKey(s);
  if (s.seen.has(key)) {
    s.winner = 0;
    s.reason = "repetition";
    return null;
  }
  s.seen.add(key);
  if (!movesFor(s, s.turn).length) {
    s.winner = p;
    s.reason = "stuck";
  }
  return null;
}

const legal = (s) => (s.winner === null ? movesFor(s, s.turn) : []);

// ---- the game -----------------------------------------------------------------

const PLAYERS = {
  [WHITE]: { ...WHITE_PLAYER },
  [BLACK]: { ...BLACK_PLAYER },
};

const SCHEME = {
  name: "Linen",
  cellFill: () => "transparent",
  point: "#8a8f98",
  panel: "#d9b98a",
  line: "#5a4632",
  label: "#5a4632",
};

export default {
  id: "fano330-r-morris",
  title: "Fano330-R-Morris",
  url: import.meta.url,
  players: PLAYERS,
  defaultPlayers: { 1: "human", 2: "ai" },
  options: {},
  colorSchemes: { linen: SCHEME },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    const hand = new Uint8Array(5);
    for (const p of [WHITE, BLACK]) for (const shape of [CIRCLE, TRIANGLE]) hand[code(p, shape)] = 2;
    return {
      board,
      lower: new Uint8Array(SPACES),
      upper: new Uint8Array(SPACES),
      hand,
      turn: WHITE,
      last: null,
      seen: new Set(),
      winner: null,
      reason: null,
      line: -1,
    };
  },
  clone(s) {
    return { ...s, lower: s.lower.slice(), upper: s.upper.slice(), hand: s.hand.slice(), seen: new Set(s.seen) };
  },
  toMove: (s) => s.turn,
  legalMoves: (s) => legal(s),
  applyMove: play,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  boardDecor(board, scheme) {
    const c = scheme ?? SCHEME;
    return [
      { polygons: [PANEL], fill: c.panel },
      { polygons: linePolygons(), fill: c.line },
      { segments: SPACE_POINTS, stroke: c.point, width: POINT },
      { texts: labelTexts(), size: 0.3, fill: c.label },
    ];
  },

  hands(s) {
    return [WHITE, BLACK].map((player) => ({
      player,
      side: player === WHITE ? "bottom" : "top",
      slots: [CIRCLE, TRIANGLE].map((shape) => {
        const c = code(player, shape);
        return { id: slotOf(c), image: stackImage(c, 0, true), name: `${PLAYERS[player].name} ${SHAPE_NAME[shape]}`, count: s.hand[c] };
      }),
    }));
  },

  piecesOf(s) {
    const out = [];
    for (let id = 0; id < SPACES; id++) {
      if (!s.lower[id]) continue;
      out.push({ id, player: ownerOf(topOf(s, id)), image: stackImage(s.lower[id], s.upper[id]), imageSize: [STACK_SIZE, STACK_SIZE] });
    }
    return out;
  },

  // The last move's spaces tinted; a losing line's spaces ringed.
  markers(s) {
    const out = [];
    if (s.last) for (const id of s.last) if (id < SPACES) out.push({ id, kind: "tint" });
    if (s.line >= 0) for (const id of LINES[s.line]) out.push({ id, kind: "ring", size: 0.95, color: "#d62828" });
    return out;
  },

  // "○3" for a placement, "△3–7" for a move.
  moveText(s, move) {
    const name = (id) => s.board.cells[id].tags.name;
    if (move[0] >= SPACES) return SHAPE_MARK[shapeOf(codeOfSlot(move[0]))] + name(move[1]);
    return SHAPE_MARK[shapeOf(topOf(s, move[0]))] + name(move[0]) + "–" + name(move[1]);
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    return placing(s) ? `${name}: place a piece.` : `${name}: move a piece.`;
  },

  outcomeLines(s) {
    if (s.reason === "line") {
      const loser = PLAYERS[other(s.winner)].name;
      const tops = LINES[s.line].map((id) => topOf(s, id));
      const what = ownerOf(tops[0]) === ownerOf(tops[1]) && ownerOf(tops[1]) === ownerOf(tops[2])
        ? `${PLAYERS[ownerOf(tops[0])].name.toLowerCase()} pieces`
        : `${SHAPE_NAME[shapeOf(tops[0])]}s`;
      const where = s.line === CIRCLE_LINE ? "the circle" : `the line ${LINES[s.line].map((id) => id + 1).join("–")}`;
      return [`${loser} left three ${what} on ${where}.`];
    }
    if (s.reason === "stuck") return [`${PLAYERS[s.turn].name} cannot move.`];
    if (s.reason === "repetition") return ["The position repeated."];
    return [];
  },
};

export const internals = { WHITE, BLACK, CIRCLE, TRIANGLE, LINES, NEIGHBOURS, SPACES, code, slotOf, sameLine, topOf, positionKey };
