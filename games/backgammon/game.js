// Backgammon: the traditional race game for two. Pure: no DOM.
//
// White (player 1) moves from its 24-point down to its 1-point and bears off
// from its home board (points 1-6); Black moves the other way round. Points
// are numbered from White's side; Black's point n is White's 25 - n. The
// checker rules (moves, the bar, forced plays, bearing off) are in rules.js;
// the AI is in ai.js.
//
// Plies:
//   - The opening roll: one die each ("roll:N" chance plies, White's first;
//     these belong to no player), rolled again on a tie. The higher die moves
//     first, playing the two dice rolled.
//   - Every later turn: in a match, when the player may double, a decision
//     "roll" or "double"; after "double" the opponent's "take" or "drop".
//     Then two die rolls (chance plies), then one ply per die played, a
//     checker move [from, to] of cell ids, or "pass" when no die can be
//     played. Doubles play four times. The turn ends when no die is left or
//     none can be played.
//
// Options: a single game (the default: no cube, every win the same) or a
// 7-point match: games score the cube's value, twice that for a gammon (the
// loser has borne off none) and three times for a backgammon (none, and a
// checker still on the bar or in the winner's home board); a dropped double
// scores the cube's value before doubling. The cube starts at 1 in the
// middle; either player may double then, and afterwards only its owner, the
// player who last took. Crawford rule: no doubling in the one game after a
// player first comes within one point of the match.
//
// Positions are kept per player in the mover's own numbering: pos[p] is an
// Int8Array of 26, [0] borne off, [1..24] points, [25] the bar.

import { makeBoard, extendView } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel } from "../../common/dice.js";
import { BAR, OFF, CHECKERS, startPosition, step, legalSteps as stepsFor, diceOf, pips, winKind, KIND_POINTS } from "./rules.js";
import { chooseStep, shouldDouble, shouldTake } from "./ai.js";

const WHITE = 1, BLACK = 2;
const other = (p) => 3 - p;
const name = (p) => (p === WHITE ? "White" : "Black");

const PASS = "pass", ROLL = "roll", DOUBLE = "double", TAKE = "take", DROP = "drop";
const MAX_CUBE = 64;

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

// ---- colors -------------------------------------------------------------------
//
// Each scheme colors the field, the frame (also the bar), the trays, the two
// kinds of point, the checkers (edge: a lighter outline where dark checkers
// would vanish on a dark bar) and the cube. The first is the default. The
// first five use the Okabe-Ito palette, whose pairs stay distinct with the
// common color-vision deficiencies: orange #E69F00, sky blue #56B4E9,
// bluish green #009E73, yellow #F0E442, blue #0072B2, vermilion #D55E00,
// reddish purple #CC79A7.

const RIM = "#9aa3ad";
const SCHEMES = {
  sky: {
    name: "Vermilion & Sky", frame: "#24272c", field: "#e9ebee", tray: "#d9dce1",
    points: ["#56B4E9", "#D55E00"], white: "#ffffff", black: "#111111", edge: RIM, cube: ["#ffffff", "#111111"],
  },
  orange: {
    name: "Blue & Orange", frame: "#3a3f47", field: "#f3efe6", tray: "#e4dfd3",
    points: ["#0072B2", "#E69F00"], white: "#ffffff", black: "#111111", edge: RIM, cube: ["#ffffff", "#111111"],
  },
  purple: {
    name: "Green & Purple", frame: "#4b4540", field: "#f5f0e4", tray: "#e6dfcf",
    points: ["#009E73", "#CC79A7"], white: "#ffffff", black: "#111111", edge: RIM, cube: ["#ffffff", "#111111"],
  },
  yellow: {
    name: "Yellow & Blue", frame: "#2b2b2b", field: "#009E73", tray: "#007a59",
    points: ["#F0E442", "#0072B2"], white: "#ffffff", black: "#000000", edge: RIM, cube: ["#F0E442", "#000000"],
  },
  night: {
    name: "Night", frame: "#000000", field: "#1a1c20", tray: "#121418",
    points: ["#56B4E9", "#E69F00"], white: "#f2f2f0", black: "#5a6070", edge: "#8a92a6", cube: ["#f2f2f0", "#000000"],
  },
  walnut: {
    name: "Walnut", frame: "#4a2e1c", field: "#c99a62", tray: "#a77b48",
    points: ["#f0e3c4", "#3b2417"], white: "#f6ecd6", black: "#2a1a10", edge: "#a8835a", cube: ["#f6ecd6", "#3b2417"],
  },
  flat: {
    name: "Flat", frame: "#d4d6da", field: "#eef0f2", tray: "#e3e5e8",
    points: ["#8d99a8", "#e07a5f"], white: "#ffffff", black: "#2b2f36", cube: ["#ffffff", "#2b2f36"],
  },
  classic: {
    name: "Classic", frame: "#6e4b2e", field: "#2f5e4c", tray: "#24493b",
    points: ["#d8c49a", "#9a3d2f"], white: "#f2f2f0", black: "#202329", cube: ["#f4efe2", "#202329"],
  },
};

// The shell's form of a scheme: cell fills and the players' colors.
const colorSchemes = Object.fromEntries(Object.entries(SCHEMES).map(([key, c]) => [key, {
  ...c,
  cellFill: (cell) => (cell.tags.bar ? c.frame : cell.tags.off ? c.tray : c.field),
  players: {
    [WHITE]: { name: "White", fill: c.white, mark: "#0e0f13" },
    [BLACK]: { name: "Black", fill: c.black, mark: "#ffffff", ...(c.edge ? { edge: c.edge } : {}) },
  },
}]));
const DEFAULT_SCHEME = Object.values(colorSchemes)[0];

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

// The mover's legal steps, cached on the state until the next move.
function legalSteps(s) {
  if (!s.steps) s.steps = stepsFor(s.pos[s.turn], s.pos[other(s.turn)], s.dice);
  return s.steps;
}

const isMatch = (s) => s.target > 1;

// May the player to move double now?
function canDouble(s) {
  return isMatch(s) && !s.crawford && (s.owner === 0 || s.owner === s.turn) && s.cube < MAX_CUBE;
}

function newGamePosition(s) {
  s.pos = { [WHITE]: startPosition(), [BLACK]: startPosition() };
  s.phase = "opening";
  s.opening = [];
  s.rolled = [];
  s.dice = [];
  s.steps = null;
  s.played = [];
  s.cube = 1;
  s.owner = 0;
}

function initialState(board, opts) {
  const s = {
    board,
    target: opts.match,
    score: { [WHITE]: 0, [BLACK]: 0 },
    game: 1,              // the game of the match being played
    crawford: false,      // this is the Crawford game
    crawfordDone: false,
    turn: WHITE,
    winner: 0,            // of the match
    last: null,           // the latest game's result: { winner, points, kind, dropped }
  };
  newGamePosition(s);
  return s;
}

// Begin playing `rolled` (two dice) as player p.
function startMoves(s, p, rolled) {
  s.turn = p;
  s.rolled = rolled;
  s.dice = diceOf(rolled[0], rolled[1]);
  s.phase = "move";
  s.steps = null;
}

function endTurn(s) {
  s.turn = other(s.turn);
  s.rolled = [];
  s.dice = [];
  s.steps = null;
  s.phase = canDouble(s) ? "decide" : "roll";
}

// Score a finished game and start the next, unless the match is over.
function endGame(s, winner, kind, dropped) {
  const points = isMatch(s) ? s.cube * KIND_POINTS[kind] : 1;
  s.score[winner] += points;
  s.last = { winner, points, kind, dropped, score: { ...s.score } };
  if (s.score[winner] >= s.target) {
    s.winner = winner;
    s.phase = "over";
    s.turn = winner;
    s.dice = [];
    s.steps = null;
    return s.last;
  }
  s.crawford = !s.crawfordDone && s.score[winner] === s.target - 1;
  if (s.crawford) s.crawfordDone = true;
  s.game++;
  newGamePosition(s);
  return s.last;
}

function applyMove(s, move) {
  if (s.phase === "opening") {
    s.opening.push(rolledValue(move));
    if (s.opening.length < 2) return {};
    const [w, b] = s.opening;
    if (w === b) { s.opening = []; return { tie: true }; }
    startMoves(s, w > b ? WHITE : BLACK, [w, b]);
    return {};
  }
  if (s.phase === "decide") {
    s.phase = move === DOUBLE ? "respond" : "roll";
    return {};
  }
  if (s.phase === "respond") {
    if (move === DROP) return { game: endGame(s, s.turn, "single", true) };
    s.cube *= 2;
    s.owner = other(s.turn);
    s.phase = "roll";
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
  if (s.dice.length === diceOf(s.rolled[0], s.rolled[1]).length) s.played = [];
  s.played.push([move[0], move[1]]);
  s.dice.splice(s.dice.indexOf(m.die), 1);
  s.steps = null;
  if (me[OFF] === CHECKERS) return { hit, game: endGame(s, p, winKind(opp), false) };
  if (!s.dice.length || !legalSteps(s).length) endTurn(s);
  return { hit };
}

function legalMoves(s) {
  switch (s.phase) {
    case "over": return [];
    case "opening": case "roll": return rollOutcomes(6).map((o) => o.move);
    case "decide": return [ROLL, DOUBLE];
    case "respond": return [TAKE, DROP];
  }
  const steps = legalSteps(s);
  if (!steps.length) return [PASS];
  return steps.map((m) => [cellOf(s.turn, m.from), cellOf(s.turn, m.to)]);
}

function aiMove(s, opts) {
  if (s.phase === "decide") return shouldDouble(s, opts) ? DOUBLE : ROLL;
  if (s.phase === "respond") return shouldTake(s, opts) ? TAKE : DROP;
  if (s.phase !== "move" || !legalSteps(s).length) return null;
  const [from, to] = chooseStep(s);
  return [cellOf(s.turn, from), cellOf(s.turn, to)];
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

// The cube: in the middle of the bar, or at the owner's end of it (White's
// home board is at the bottom). It shows 64 until first turned.
function cubePiece(s, scheme) {
  const cells = s.board.cells;
  const at = s.owner === WHITE ? { cell: cells[ids.bar[BLACK]], y: HEIGHT - 0.55 }
    : s.owner === BLACK ? { cell: cells[ids.bar[WHITE]], y: 0.55 }
    : { cell: cells[ids.bar[WHITE]], y: HEIGHT / 2 };
  return {
    id: at.cell.id, player: null, fill: scheme.cube[0], mark: scheme.cube[1], label: String(s.cube === 1 ? MAX_CUBE : s.cube), stroke: 0.03,
    bar: { width: 0.78, height: 0.78, y: at.y - at.cell.y, labelSize: 0.36 },
  };
}

function piecesOf(s, style, scheme) {
  scheme ??= DEFAULT_SCHEME;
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
  if (isMatch(s)) out.push(cubePiece(s, scheme));
  return out.map((p) => ({ ...p, shadow: false }));
}

const diceText = (dice) => dice.join("-");
const pointsText = (n) => `${n} point${n === 1 ? "" : "s"}`;
const scoreText = (score) => `${score[WHITE]}–${score[BLACK]}`;

// The mover's point number for a cell, as Backgammon notation writes it.
function pointName(p, id) {
  const i = indexOf(p, id);
  return i === BAR ? "bar" : i === OFF ? "off" : String(i);
}

// Log text for the end of a game in a match.
function gameText(g) {
  const kind = g.kind === "single" ? "" : ` (${g.kind})`;
  return `: ${name(g.winner)} wins ${pointsText(g.points)}${kind}, ${scoreText(g.score)}`;
}

const game = {
  id: "backgammon",
  title: "Backgammon",
  url: import.meta.url,
  players: DEFAULT_SCHEME.players,
  options: {
    match: {
      label: "Play",
      choices: [{ value: 1, label: "Single game" }, { value: 7, label: "7-point match" }],
      default: 1,
    },
  },
  colorSchemes,
  schemesInText: false,
  moveLabels: { [PASS]: "Pass", [ROLL]: "Roll", [TAKE]: "Take", [DROP]: "Drop" },
  moveLabel(s, move) {
    return move === DOUBLE ? `Double to ${2 * s.cube}` : null;
  },

  createBoard: cachedBoards(() => "", buildBoard),
  initialState,
  clone(s) {
    return {
      ...s,
      pos: { [WHITE]: s.pos[WHITE].slice(), [BLACK]: s.pos[BLACK].slice() },
      score: { ...s.score },
      opening: s.opening.slice(),
      rolled: s.rolled.slice(),
      dice: s.dice.slice(),
      played: s.played.slice(),
    };
  },
  toMove(s) {
    if (s.phase === "opening" || s.phase === "roll") return CHANCE;
    return s.phase === "respond" ? other(s.turn) : s.turn;
  },
  currentPlayer(s) {
    if (s.phase === "over" || s.phase === "opening") return null;
    return s.turn;
  },
  chances() {
    return rollOutcomes(6);
  },
  legalMoves,
  applyMove,
  outcome(s) {
    return s.phase === "over" ? { winner: s.winner } : null;
  },
  aiMove,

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
  boardDecor(board, scheme) {
    const c = scheme ?? DEFAULT_SCHEME;
    const [even, odd] = triangles();
    return [
      { polygons: [rect(-FRAME, -FRAME, TRAY_X + TRAY_W + FRAME, HEIGHT + FRAME)], fill: c.frame },
      { polygons: even, fill: c.points[0], tiles: true },
      { polygons: odd, fill: c.points[1], tiles: true },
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
    const n = pips(me);
    if (!isMatch(s)) return { main: n, sub: "pips", title: `${name(player)}'s pip count` };
    return { main: s.score[player], sub: `pips ${n} · score`, title: `${name(player)}: ${pointsText(s.score[player])} of ${s.target}, pip count ${n}` };
  },
  outcomeLines(s) {
    if (!isMatch(s)) return [];
    const g = s.last;
    const how = g.dropped ? "a dropped double" : g.kind === "single" ? "the last game" : `a ${g.kind}`;
    return [`${name(s.winner)} wins the match ${scoreText(s.score)}, the last ${pointsText(g.points)} from ${how}.`];
  },
  moveText(before, move, info) {
    const end = info.game && isMatch(before) ? gameText(info.game) : "";
    switch (before.phase) {
      case "opening": {
        if (before.opening.length === 0) return "";
        const [w, b] = [before.opening[0], rolledValue(move)];
        if (w === b) return `both rolled ${w}, roll again`;
        return `White rolled ${w}, Black rolled ${b}: ${w > b ? "White" : "Black"} starts`;
      }
      case "decide": return move === DOUBLE ? `doubles to ${2 * before.cube}` : "";
      case "respond": return move === TAKE ? "takes" : `drops${end}`;
      case "roll":
        if (!before.rolled.length) return "";
        return `rolled ${diceText([before.rolled[0], rolledValue(move)])}`;
    }
    if (move === PASS) return "cannot move";
    const p = before.turn;
    return `${pointName(p, move[0])}/${pointName(p, move[1])}${info.hit ? "*" : ""}${end}`;
  },
  turnHint(s) {
    if (s.phase === "over") return "";
    const n = name(s.turn);
    switch (s.phase) {
      case "opening": {
        const start = "the higher die moves first, playing both dice.";
        if (!isMatch(s)) return `Opening roll: ${start}`;
        const crawford = s.crawford ? " (the Crawford game: no doubling)" : "";
        return `Game ${s.game}, ${scoreText(s.score)} to ${s.target}${crawford}: ${start}`;
      }
      case "decide": return `${n}: roll, or double to ${2 * s.cube}.`;
      case "respond": return `${n} doubles to ${2 * s.cube}: ${name(other(s.turn))} takes or drops (losing ${pointsText(s.cube)}).`;
      case "roll": return `${n} rolls…`;
    }
    if (!legalSteps(s).length) return `${n} rolled ${diceText(s.rolled)} and cannot move.`;
    return `${n} to play ${s.dice.join(" ")}: pick a checker, then where it goes.`;
  },
};

export default game;

export const internals = { WHITE, BLACK, cellOf, indexOf, legalSteps, canDouble };
