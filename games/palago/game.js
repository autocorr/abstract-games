// Palago: Cameron Browne's tile game (2008). Pure: no DOM.
//
// There is no board: the 48 tiles spread over a plane of hexes from the one in
// the middle, here a hexagon of hexes large enough that they can't reach its
// edge, of which the page shows the part round the tiles (view). Any tile fits
// anywhere, turned any of three ways (rules.js).
//
// A move is a whole turn, as hex ids: a hex for each tile, repeated one, two or
// three times for how the tile is turned, e.g. [a, a, b]: a tile on a turned
// the second way, and one on b the first way. The first tile touches one
// already placed, and the second the first; that reaches every pair of which
// at least one touches the others. A turn is one tile if that one completes a
// creature. On the page, taps build the move up (tapSelection).

import { hexHexBoard } from "../../common/board/hex.js";
import { boardWindow } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { WHITE, BLUE, TILES, TURNS, geometry, Position, winnerOf, runOut } from "./rules.js";
import { bestTurn, opening } from "./ai.js";

const PLAYERS = {
  [WHITE]: { name: "White", fill: "#ffffff", mark: "#0e0f13" },
  [BLUE]: { name: "Blue", fill: "#41b0ff", mark: "#0e0f13" },
};
const CREATURE = { [WHITE]: "#ffd54f", [BLUE]: "#1457c0" };   // a completed creature's color
const LAST = "#e5202b";                                       // the dots on the last turn's tiles
const LINES = ["╲", "╱", "─"];                                // the line between the straights, by turn

function buildBoard() {
  const board = hexHexBoard(TILES);
  for (const c of board.cells) c.tags.name = `${c.coord.q},${c.coord.r}`.replace(/-/g, "−");
  board.start = board.at(0, 0);
  board.position = new Position(geometry(board));
  return board;
}

// The position's tiles on the board's Position, which all positions share:
// good until the next call.
function load(s) {
  const pos = s.board.position, { order, tiles } = s;
  let same = 0;
  while (same < pos.count && same < order.length && pos.placed[same] === order[same] && pos.tile[order[same]] === tiles[order[same]]) same++;
  while (pos.count > same) pos.takeBack();
  for (let i = same; i < order.length; i++) pos.place(order[i], tiles[order[i]] - 1);
  return pos;
}

// A turn's tiles as a move, [hex, turn, hex, turn] or [hex, turn], and back:
// [[hex, turn], ...].
const toMove = (turn) => {
  const out = [];
  for (let i = 0; i < turn.length; i += 2) for (let k = 0; k <= turn[i + 1]; k++) out.push(turn[i]);
  return out;
};
function toTiles(move) {
  const out = [];
  for (const c of move) {
    if (out.length && out[out.length - 1][0] === c) out[out.length - 1][1]++;
    else out.push([c, 0]);
  }
  return out;
}

const emptyBeside = (s, c) => s.board.neighbours[c].filter((n) => !s.tiles[n]);

// ---- drawing ----

const CORNERS = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((Math.PI / 180) * (60 * k - 30)), Math.sin((Math.PI / 180) * (60 * k - 30))]);
const WIDTH = Math.sqrt(3), images = new Map();
const num = (v) => +v.toFixed(4);
const path = (pts) => `M${pts.map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}Z`;

// A tile turned by o. `lit`: which corners belong to a creature, as bits.
function tileImage(o, lit) {
  const key = 64 * o + lit;
  if (!images.has(key)) {
    const color = (k) => (lit >> k & 1 ? CREATURE : { [WHITE]: PLAYERS[WHITE].fill, [BLUE]: PLAYERS[BLUE].fill })[k % 2 ? BLUE : WHITE];
    const mid = (k) => [0, 1].map((i) => (CORNERS[k % 6][i] + CORNERS[(k + 1) % 6][i]) / 2);
    // Tip o and the straight beside it, which ends in corners o - 1 and o + 1.
    const half = (t) => {
      const a = mid(t + 1), b = mid(t + 4), [x, y] = CORNERS[t], [e, f] = mid(t + 5), [g, h] = mid(t);
      return `<path d="${path([a, CORNERS[(t + 1) % 6], CORNERS[t], CORNERS[(t + 5) % 6], b])}" fill="${color((t + 1) % 6)}"/>` +
        `<path d="M${num(x)} ${num(y)}L${num(e)} ${num(f)}A0.5 0.5 0 0 0 ${num(g)} ${num(h)}Z" fill="${color(t)}"/>` +
        `<path d="M${num(e)} ${num(f)}A0.5 0.5 0 0 0 ${num(g)} ${num(h)}" fill="none" stroke="#10131a" stroke-width="0.05"/>`;
    };
    const [[x1, y1], [x2, y2]] = [mid(o + 1), mid(o + 4)];
    images.set(key, svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${num(-WIDTH / 2)} -1 ${num(WIDTH)} 2">` +
      half(o) + half(o + 3) +
      `<path d="M${num(x1)} ${num(y1)}L${num(x2)} ${num(y2)}" stroke="#10131a" stroke-width="0.05"/>` +
      `<path d="${path(CORNERS)}" fill="none" stroke="#10131a" stroke-opacity="0.35" stroke-width="0.04"/></svg>`));
  }
  return images.get(key);
}
const tilePiece = (id, o, lit = 0) => ({ id, player: WHITE, image: tileImage(o, lit), imageSize: [1, 2 / WIDTH] });

// The picture is at least this far to each side of the first tile, and keeps
// its shape as it grows, so that the page stays put.
const HALF_WIDTH = 5.6, HALF_HEIGHT = 4.9, MARGIN = 0.3;

// The hexes where this turn's tiles may go, those with tiles, and the picture.
function viewOf(s) {
  const { board } = s, shown = new Set(s.order.length ? s.order : [board.start]);
  for (let step = s.order.length ? 0 : 1; step < 2; step++) for (const c of [...shown]) for (const n of board.neighbours[c]) shown.add(n);
  let minX = -HALF_WIDTH, maxX = HALF_WIDTH, minY = -HALF_HEIGHT, maxY = HALF_HEIGHT;
  for (const id of shown) {
    const { x, y } = board.cells[id];
    minX = Math.min(minX, x - WIDTH / 2 - MARGIN); maxX = Math.max(maxX, x + WIDTH / 2 + MARGIN);
    minY = Math.min(minY, y - 1 - MARGIN); maxY = Math.max(maxY, y + 1 + MARGIN);
  }
  const ratio = HALF_WIDTH / HALF_HEIGHT;
  const wide = Math.max(0, (maxY - minY) * ratio - (maxX - minX)) / 2, tall = Math.max(0, (maxX - minX) / ratio - (maxY - minY)) / 2;
  return boardWindow(board, [...shown], { minX: minX - wide, maxX: maxX + wide, minY: minY - tall, maxY: maxY + tall });
}
let lastView = { key: null, view: null };

// ---- the game ----

export default {
  id: "palago",
  title: "Palago",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    runOut: {
      label: "Tiles run out",
      choices: [{ value: "draw", label: "Draw" }, { value: "largest", label: "Largest group" }],
      default: "draw",
    },
  },
  colorSchemes: {
    classic: { name: "White and blue", cellFill: () => "#e4e1d8", dark: { cellFill: () => "#565b67" } },
  },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board, { runOut: rule }) {
    return {
      board,
      rule,
      tiles: new Int8Array(board.size),   // by hex: 0, or how the tile is turned plus 1
      order: [],                          // hexes in the order their tiles were placed
      turn: WHITE,
      winner: null,                       // 0: a draw
      done: 0,                            // colors with a creature, as bits
    };
  },
  clone: (s) => ({ ...s, tiles: s.tiles.slice(), order: s.order.slice() }),
  toMove: (s) => s.turn,
  legalMoves(s) {
    if (s.winner !== null) return [];
    const pos = load(s), out = [];
    for (const a of pos.frontier(s.board.start)) {
      const others = emptyBeside(s, a);
      for (let o = 0; o < TURNS; o++) {
        const done = pos.place(a, o);
        pos.takeBack();
        if (done) out.push(toMove([a, o]));
        else for (const b of others) for (let q = 0; q < TURNS; q++) out.push(toMove([a, o, b, q]));
      }
    }
    return out;
  },
  // Returns { tiles }: how many were placed.
  applyMove(s, move) {
    const pos = load(s), tiles = toTiles(move);
    for (const [c, o] of tiles) {
      s.done |= pos.place(c, o);
      s.tiles[c] = o + 1;
      s.order.push(c);
    }
    if (s.done) s.winner = winnerOf(s.done, s.turn);
    else if (s.order.length === TILES) s.winner = runOut(pos, s.rule);
    s.turn = 3 - s.turn;
    return { tiles: tiles.length };
  },
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  aiMove(s, { timeMs = 0, iterations = Infinity, rng = Math.random }) {
    if (s.winner !== null) return null;
    const pos = load(s);
    if (!s.order.length) return toMove(opening(pos, s.board.start, rng));
    const until = performance.now() + timeMs;
    const stop = (nodes) => nodes > iterations || (timeMs > 0 && performance.now() > until);
    const turn = bestTurn(pos, s.turn, { rule: s.rule, stop });
    if (turn) return toMove(turn);
    // Every turn loses: one that leaves the opponent to find the win, if any.
    const moves = this.legalMoves(s);
    return moves.find((m) => toTiles(m).length === 2 && !doneBy(s, m)) || moves[0];
  },

  moveText: (s, move) => toTiles(move).map(([c, o]) => `${s.board.cells[c].tags.name}${LINES[o]}`).join("  "),
  turnHint(s) {
    const left = TILES - s.order.length;
    return `${s.order.length ? "Tap a hex beside the tiles" : "Tap the middle hex"}, then one beside it. Tap a new tile to turn it. ${left} tiles left.`;
  },
  scoreSummary(s, player) {
    if (s.rule !== "largest") return {};
    const n = load(s).largest(player);
    return { main: n, sub: "largest group", title: `${PLAYERS[player].name}'s largest group has ${n} straight${n === 1 ? "" : "s"}` };
  },
  outcomeLines(s) {
    if (s.done === (WHITE | BLUE)) return [`${PLAYERS[3 - s.winner].name} completed a creature of each color.`];
    if (s.done) return [`There is a ${PLAYERS[s.done].name.toLowerCase()} creature.`];
    const lines = ["The tiles have run out."];
    if (s.rule === "largest") lines.push(`Straights in the largest group: White ${load(s).largest(WHITE)}, Blue ${load(s).largest(BLUE)}.`);
    return lines;
  },

  view(s) {
    const key = [...s.order].sort((a, b) => a - b).join();
    if (lastView.key !== key) lastView = { key, view: viewOf(s) };
    return lastView.view;
  },
  piecesOf(s) {
    const lit = new Set();
    if (s.done) for (const p of [WHITE, BLUE]) for (const point of load(s).creatures(p)) lit.add(point);
    const { point } = s.board.position.g;
    return s.order.map((c) => {
      let bits = 0;
      if (lit.size) for (let k = 0; k < 6; k++) if (lit.has(point[6 * c + k])) bits |= 1 << k;
      return tilePiece(c, s.tiles[c] - 1, bits);
    });
  },
  markers: (s, move) => toTiles(move).map(([id]) => ({ id, kind: "dot", color: LAST })),

  // A tap puts down the turn's first tile, or its second on a hex beside the
  // first; a tap on either turns it; and a tap elsewhere starts again.
  tapSelection(s, id, selection) {
    const tiles = toTiles(selection), at = tiles.findIndex(([c]) => c === id);
    const ends = ([c, o]) => !!doneBy(s, toMove([c, o]));
    if (at >= 0) {
      tiles[at][1] = (tiles[at][1] + 1) % TURNS;
      if (at === 0 && ends(tiles[0])) tiles.length = 1;   // a tile that ends the game is played alone
    } else if (s.tiles[id]) {
      return selection;
    } else if (tiles.length && s.board.neighbours[tiles[0][0]].includes(id) && !ends(tiles[0])) {
      tiles[1] = [id, 0];
    } else {
      // In a hole, only a tile that ends the game may be placed.
      const turns = [0, 1, 2].filter((o) => emptyBeside(s, id).length || ends([id, o]));
      if (!turns.length || !load(s).frontier(s.board.start).includes(id)) return selection;
      tiles.splice(0, 2, [id, turns[0]]);
    }
    return toMove(tiles.flat());
  },
  selectionPieces(s, selection) {
    return [...this.piecesOf(s), ...toTiles(selection).map(([c, o]) => ({ ...tilePiece(c, o), halo: "#ffb300" }))];
  },
};

// The colors with a creature after a move, as bits.
function doneBy(s, move) {
  const pos = load(s);
  let done = 0;
  for (const [c, o] of toTiles(move)) done |= pos.place(c, o);
  for (const _ of toTiles(move)) pos.takeBack();
  return done;
}
