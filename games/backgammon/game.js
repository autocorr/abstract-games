// Backgammon: the traditional race game for two. Pure: no DOM.
//
// White (player 1) moves from its 24-point down to its 1-point and bears off
// from its home board (points 1-6); Black moves the other way round. Points
// are numbered from White's side; Black's point n is White's 25 - n.
//
// Plies:
//   - The opening roll: one die each ("roll:N" chance plies, White's first;
//     these belong to no player), rolled again on a tie. The higher die moves
//     first, playing the two dice rolled.
//   - Every later turn: two die rolls (chance plies), then one ply per die
//     played, a checker move [from, to] of cell ids, or "pass" when no die
//     can be played. Doubles play four times.
//   - A die must be played if it can be: the mover must play as many dice as
//     possible, and if only one of two different dice can be played, the
//     larger one when possible. A step is legal if it starts such a
//     sequence. The turn ends when no die is left or none can be played.
//   - A bearing-off move from a point two dice could both bear off uses the
//     smaller of them.
//
// No doubling cube. The first to bear off all 15 checkers wins; the outcome
// lines say whether it is a gammon (the loser has borne off none) or a
// backgammon (none, and the loser still has a checker on the bar or in the
// winner's home board).
//
// Positions are kept per player in the mover's own numbering: pos[p] is an
// Int8Array of 26, [0] borne off, [1..24] points, [25] the bar.

import { makeBoard, extendView } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel } from "../../common/dice.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = {
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
};
const other = (p) => 3 - p;

const CHECKERS = 15;
const BAR = 25, OFF = 0;
const PASS = "pass";

// The starting position in the mover's numbering (the same for both).
const START = { 24: 2, 13: 5, 8: 3, 6: 5 };

// ---- board ------------------------------------------------------------------
//
// Cells 0-23: White's points 1-24; 24: White's bar; 25: Black's bar; 26:
// White's borne-off tray; 27: Black's. Each point is a column of the board
// (width 1) from the rim to the middle; its triangle is decor. White's home
// board is bottom right, Black's top right; the trays are on the right.

const DEPTH = 5.6;          // a column, rim to middle
const GAP = 0.8;            // between the top and bottom columns
const HEIGHT = 2 * DEPTH + GAP;
const TIP = 5;              // a triangle's height
const DOT = 5.15;           // a cell's centre (where target dots go) from the rim
const TRAY_X = 13.35, TRAY_W = 1.1;
const FRAME = 0.35;
const STACK = 5;            // checkers shown before a pile overlaps

const FELT = "#2f5e4c", WOOD = "#6e4b2e", TRAY = "#24493b";
const POINT_FILLS = ["#d8c49a", "#9a3d2f"];

// White's point i (1-24): its column's left x, and whether it is on top.
function pointColumn(i) {
  if (i <= 6) return { x: 13 - i, top: false };
  if (i <= 12) return { x: 12 - i, top: false };
  if (i <= 18) return { x: i - 13, top: true };
  return { x: i - 12, top: true };
}

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// A column cell from x0 to x1 on the top or bottom: its centre is DOT from the rim.
function columnCell(x0, x1, top, tags) {
  const [y0, y1] = top ? [0, DEPTH] : [HEIGHT - DEPTH, HEIGHT];
  return { x: (x0 + x1) / 2, y: top ? DOT : HEIGHT - DOT, poly: rect(x0, y0, x1, y1), tags };
}

function buildBoard() {
  const cells = [];
  for (let i = 1; i <= 24; i++) {
    const { x, top } = pointColumn(i);
    cells.push(columnCell(x, x + 1, top, { name: String(i), point: i, top }));
  }
  // The bar: White's checkers wait on its top half, Black's on the bottom.
  cells.push({ x: 6.5, y: HEIGHT / 4, poly: rect(6, 0, 7, HEIGHT / 2), tags: { name: "W bar", bar: WHITE } });
  cells.push({ x: 6.5, y: (3 * HEIGHT) / 4, poly: rect(6, HEIGHT / 2, 7, HEIGHT), tags: { name: "B bar", bar: BLACK } });
  // Trays: each beside its own home board.
  cells.push(columnCell(TRAY_X, TRAY_X + TRAY_W, false, { name: "W off", off: WHITE, top: false }));
  cells.push(columnCell(TRAY_X, TRAY_X + TRAY_W, true, { name: "B off", off: BLACK, top: true }));
  const board = makeBoard(cells, { neighbours: cells.map(() => []), pad: 0.1 });
  board.grid = false;
  return extendView(board, [[-FRAME, -FRAME], [TRAY_X + TRAY_W + FRAME, HEIGHT + FRAME]]);
}

const ids = {
  bar: { [WHITE]: 24, [BLACK]: 25 },
  off: { [WHITE]: 26, [BLACK]: 27 },
};

// Cell id of player p's point `idx` in their own numbering (0 off, 25 bar).
function cellOf(p, idx) {
  if (idx === OFF) return ids.off[p];
  if (idx === BAR) return ids.bar[p];
  return p === WHITE ? idx - 1 : 24 - idx;
}

// Player p's numbering of a cell id.
function indexOf(p, id) {
  if (id === ids.off[p]) return OFF;
  if (id === ids.bar[p]) return BAR;
  if (id >= 24) return -1;
  return p === WHITE ? id + 1 : 24 - id;
}

// ---- rules --------------------------------------------------------------------

// Where a checker of `me` on `from` lands with die d, or -1 if it can't move.
function target(me, opp, from, d) {
  if (!me[from] || (me[BAR] && from !== BAR)) return -1;
  const to = from - d;
  if (to >= 1) return opp[25 - to] >= 2 ? -1 : to;
  // Bearing off: every checker home, and a die larger than needed only
  // from the highest occupied point.
  for (let i = 7; i <= BAR; i++) if (me[i]) return -1;
  if (to < 0) for (let i = from + 1; i <= 6; i++) if (me[i]) return -1;
  return OFF;
}

// Move a checker; returns whether it hit a blot.
function step(me, opp, from, to) {
  me[from]--;
  me[to]++;
  if (to !== OFF && opp[25 - to] === 1) {
    opp[25 - to] = 0;
    opp[BAR]++;
    return true;
  }
  return false;
}

function unstep(me, opp, from, to, hit) {
  me[to]--;
  me[from]++;
  if (hit) { opp[BAR]--; opp[25 - to] = 1; }
}

// The most of `dice` that can be played, stopping early once all can. Equal
// dice are played from non-increasing points (any order of equal steps can
// be rearranged so), below `maxFrom`.
function maxPlayable(me, opp, dice, maxFrom = BAR) {
  if (!dice.length) return 0;
  let best = 0;
  const doubles = dice.every((d) => d === dice[0]);
  for (let k = 0; k < dice.length; k++) {
    const d = dice[k];
    if (dice.indexOf(d) !== k) continue;
    const rest = dice.slice(0, k).concat(dice.slice(k + 1));
    for (let from = doubles ? maxFrom : BAR; from >= 1; from--) {
      const to = target(me, opp, from, d);
      if (to < 0) continue;
      const hit = step(me, opp, from, to);
      const n = 1 + maxPlayable(me, opp, rest, doubles ? from : BAR);
      unstep(me, opp, from, to, hit);
      if (n > best) {
        best = n;
        if (best === dice.length) return best;
      }
    }
  }
  return best;
}

// The legal steps for the mover: [{ from, to, die }] in their numbering,
// one per (from, to), each starting a sequence that plays the most dice.
function legalSteps(s) {
  if (s.steps) return s.steps;
  const me = s.pos[s.turn], opp = s.pos[other(s.turn)];
  const dice = s.dice;
  const most = maxPlayable(me, opp, dice);
  let out = [];
  if (most > 0) {
    for (let k = 0; k < dice.length; k++) {
      const d = dice[k];
      if (dice.indexOf(d) !== k) continue;
      const rest = dice.slice(0, k).concat(dice.slice(k + 1));
      for (let from = BAR; from >= 1; from--) {
        const to = target(me, opp, from, d);
        if (to < 0) continue;
        const hit = step(me, opp, from, to);
        const n = 1 + maxPlayable(me, opp, rest);
        unstep(me, opp, from, to, hit);
        if (n === most) out.push({ from, to, die: d });
      }
    }
    // Only one of two different dice can be played: the larger, if it can.
    if (most === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const high = Math.max(...dice);
      if (out.some((m) => m.die === high)) out = out.filter((m) => m.die === high);
    }
    // One step per (from, to): bearing off with the smaller die.
    const seen = new Map();
    for (const m of out) {
      const key = m.from * 32 + m.to;
      const was = seen.get(key);
      if (!was || m.die < was.die) seen.set(key, m);
    }
    out = [...seen.values()];
  }
  s.steps = out;
  return out;
}

const pips = (me) => {
  let n = 0;
  for (let i = 1; i <= BAR; i++) n += i * me[i];
  return n;
};

function initialState(board) {
  const pos = {};
  for (const p of [WHITE, BLACK]) {
    pos[p] = new Int8Array(26);
    for (const [i, n] of Object.entries(START)) pos[p][i] = n;
  }
  return {
    board, pos,
    turn: WHITE,
    phase: "opening",
    opening: [],          // the opening dice, White's then Black's
    rolled: [],           // this turn's dice as rolled
    dice: [],             // the dice still to play
    steps: null,          // legalSteps() cache
    played: [],           // [from, to] cell ids of the latest turn's moves
    winner: 0,
  };
}

// Begin playing `rolled` (two dice) as player p.
function startMoves(s, p, rolled) {
  s.turn = p;
  s.rolled = rolled;
  s.dice = rolled[0] === rolled[1] ? [rolled[0], rolled[0], rolled[0], rolled[0]] : rolled.slice();
  s.phase = "move";
  s.steps = null;
}

function endTurn(s) {
  s.turn = other(s.turn);
  s.phase = "roll";
  s.rolled = [];
  s.dice = [];
  s.steps = null;
}

function applyMove(s, move) {
  if (s.phase === "opening") {
    s.opening.push(rolledValue(move));
    if (s.opening.length < 2) return {};
    const [w, b] = s.opening;
    if (w === b) { s.opening = []; return { tie: true }; }
    startMoves(s, w > b ? WHITE : BLACK, [w, b]);
    s.played = [];
    return {};
  }
  if (s.phase === "roll") {
    s.rolled.push(rolledValue(move));
    if (s.rolled.length === 2) startMoves(s, s.turn, s.rolled);
    return {};
  }
  const p = s.turn;
  if (move === PASS) {
    endTurn(s);
    return { pass: true };
  }
  const from = indexOf(p, move[0]), to = indexOf(p, move[1]);
  const m = legalSteps(s).find((x) => x.from === from && x.to === to);
  if (!m) throw new Error(`illegal move ${move}`);
  const me = s.pos[p], opp = s.pos[other(p)];
  const hit = step(me, opp, from, to);
  // A new turn's first move replaces the last turn's markers.
  if (s.dice.length === (s.rolled[0] === s.rolled[1] ? 4 : 2)) s.played = [];
  s.played.push([move[0], move[1]]);
  s.dice.splice(s.dice.indexOf(m.die), 1);
  s.steps = null;
  if (me[OFF] === CHECKERS) {
    s.winner = p;
    s.phase = "over";
    s.dice = [];
    return { hit, die: m.die };
  }
  if (!s.dice.length || !legalSteps(s).length) endTurn(s);
  return { hit, die: m.die };
}

function legalMoves(s) {
  if (s.phase === "over") return [];
  if (s.phase === "opening" || s.phase === "roll") return rollOutcomes(6).map((o) => o.move);
  const steps = legalSteps(s);
  if (!steps.length) return [PASS];
  return steps.map((m) => [cellOf(s.turn, m.from), cellOf(s.turn, m.to)]);
}

// "single", "gammon" or "backgammon" for a finished game.
function winKind(s) {
  const loser = s.pos[other(s.winner)];
  if (loser[OFF]) return "single";
  for (let i = 19; i <= BAR; i++) if (loser[i]) return "backgammon";
  return "gammon";
}

// ---- display -------------------------------------------------------------------

function triangles() {
  const out = [[], []];
  for (let i = 1; i <= 24; i++) {
    const { x, top } = pointColumn(i);
    const [rim, tip] = top ? [0, TIP] : [HEIGHT, HEIGHT - TIP];
    out[i % 2].push([[x + 0.04, rim], [x + 0.96, rim], [x + 0.5, tip]]);
  }
  return out;
}

// Checkers piled from the rim along a column, overlapping past STACK, the
// last one labelled with the count when they overlap.
function pile(cell, player, n, top) {
  const out = [];
  const rimY = top ? 0 : HEIGHT;
  const dir = top ? 1 : -1;
  const gap = n > STACK ? (STACK - 1) / (n - 1) : 1;
  for (let k = 0; k < n; k++) {
    const y = rimY + dir * (0.5 + k * gap);
    out.push({ id: cell.id, player, size: 0.92, offset: [0, y - cell.y] });
  }
  if (n > STACK) out[n - 1].label = String(n);
  return out;
}

function piecesOf(s) {
  const out = [];
  const cells = s.board.cells;
  for (const p of [WHITE, BLACK]) {
    const me = s.pos[p];
    for (let i = 1; i <= 24; i++) {
      if (!me[i]) continue;
      const cell = cells[cellOf(p, i)];
      out.push(...pile(cell, p, me[i], cell.tags.top));
    }
    // The bar: from the middle outwards.
    const bar = cells[ids.bar[p]];
    const towards = p === WHITE ? -1 : 1;
    const gap = me[BAR] > 4 ? 3 / (me[BAR] - 1) : 1;
    for (let k = 0; k < me[BAR]; k++) {
      const y = HEIGHT / 2 + towards * (0.9 + k * gap);
      out.push({ id: bar.id, player: p, size: 0.92, offset: [0, y - bar.y], ...(k === me[BAR] - 1 && me[BAR] > 4 ? { label: String(me[BAR]) } : {}) });
    }
    // Borne off: thin bars from the rim.
    const tray = cells[ids.off[p]];
    const rimY = tray.tags.top ? 0 : HEIGHT, dir = tray.tags.top ? 1 : -1;
    for (let k = 0; k < me[OFF]; k++) {
      const y = rimY + dir * (0.22 + k * 0.345);
      out.push({ id: tray.id, player: p, stroke: 0.025, bar: { width: 0.92, height: 0.3, y: y - tray.y } });
    }
  }
  return out.map((p) => ({ ...p, shadow: false }));
}

const diceText = (dice) => dice.join("-");

// The mover's point number for a cell, as Backgammon notation writes it.
function pointName(p, id) {
  const i = indexOf(p, id);
  return i === BAR ? "bar" : i === OFF ? "off" : String(i);
}

const game = {
  id: "backgammon",
  title: "Backgammon",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: {
    classic: {
      name: "Classic",
      cellFill: (cell) => (cell.tags.bar ? WOOD : cell.tags.off ? TRAY : FELT),
    },
  },
  moveLabels: { [PASS]: "Pass" },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState,
  clone(s) {
    return {
      ...s,
      pos: { [WHITE]: s.pos[WHITE].slice(), [BLACK]: s.pos[BLACK].slice() },
      opening: s.opening.slice(),
      rolled: s.rolled.slice(),
      dice: s.dice.slice(),
      played: s.played.slice(),
    };
  },
  toMove(s) {
    return s.phase === "move" || s.phase === "over" ? s.turn : CHANCE;
  },
  currentPlayer(s) {
    if (s.phase === "over") return null;
    return s.phase === "opening" ? null : s.turn;
  },
  chances() {
    return rollOutcomes(6);
  },
  legalMoves,
  applyMove,
  outcome(s) {
    return s.phase === "over" ? { winner: s.winner } : null;
  },

  chanceView(s) {
    if (s.phase === "over") return [];
    if (s.phase === "opening") {
      return [WHITE, BLACK].map((p, k) => dicePanel([s.opening[k] ?? null], {
        title: "Opening roll", owner: p, active: s.opening.length === k,
      }));
    }
    const rolled = [s.rolled[0] ?? null, s.rolled[1] ?? null];
    const left = s.phase === "move" && s.dice.length ? `to play: ${s.dice.join(" ")}` : null;
    return [dicePanel(rolled, { title: "Dice", owner: s.turn, active: s.phase === "roll", result: left })];
  },
  boardDecor() {
    const [even, odd] = triangles();
    return [
      { polygons: [rect(-FRAME, -FRAME, TRAY_X + TRAY_W + FRAME, HEIGHT + FRAME)], fill: WOOD },
      { polygons: even, fill: POINT_FILLS[0], tiles: true },
      { polygons: odd, fill: POINT_FILLS[1], tiles: true },
    ];
  },
  piecesOf,
  markers(s) {
    const out = [];
    for (const [a, b] of s.played) out.push({ id: a, kind: "tint" }, { id: b, kind: "tint" });
    return out;
  },
  scoreSummary(s, player) {
    const me = s.pos[player];
    const off = me[OFF] ? `, ${me[OFF]} borne off` : "";
    return { main: pips(me), sub: "pips", title: `${PLAYERS[player].name}'s pip count${off}` };
  },
  outcomeLines(s) {
    const kind = winKind(s);
    if (kind === "gammon") return ["A gammon: the loser bore off no checkers."];
    if (kind === "backgammon") return ["A backgammon: the loser bore off no checkers and still has one on the bar or in the winner's home board."];
    return [];
  },
  moveText(before, move, info) {
    if (before.phase === "opening") {
      if (before.opening.length === 0) return "";
      const [w, b] = [before.opening[0], Number(move.slice(5))];
      if (w === b) return `both rolled ${w}, roll again`;
      return `White rolled ${w}, Black rolled ${b}: ${w > b ? "White" : "Black"} starts`;
    }
    if (before.phase === "roll") {
      if (!before.rolled.length) return "";
      return `rolled ${diceText([before.rolled[0], rolledValue(move)])}`;
    }
    if (move === PASS) return "cannot move";
    const p = before.turn;
    return `${pointName(p, move[0])}/${pointName(p, move[1])}${info.hit ? "*" : ""}`;
  },
  turnHint(s) {
    if (s.phase === "over") return "";
    if (s.phase === "opening") return "Opening roll: the higher die moves first, playing both dice.";
    const name = PLAYERS[s.turn].name;
    if (s.phase === "roll") return `${name} rolls…`;
    if (!legalSteps(s).length) return `${name} rolled ${diceText(s.rolled)} and cannot move.`;
    return `${name} to play ${s.dice.join(" ")}: pick a checker, then where it goes.`;
  },
};

export default game;

export const internals = { WHITE, BLACK, BAR, OFF, cellOf, indexOf, target, maxPlayable, legalSteps, pips, winKind, START };
