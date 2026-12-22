// Broadcast: a dice game of sowing stacks to hold three corners of the board.
// Pure: no DOM.
//
// Board: a triangle of hexagons, whose three corner cells decide the game, or
// a hexagon of hexagons, where every other corner does (west, north-east and
// south-east). The board starts empty and Black moves first.
//
// Checkers stack. Each cell holds a stack, listed bottom to top; whoever has
// the top checker controls the cell, and a player "caps" the stacks they
// control.
//
// A turn: roll two dice (two chance plies, "roll:N"; see common/dice.js), then
// one move by the roller, with k the difference of the dice:
//   - k = 0: place a new checker on a vacant cell ([id]).
//   - k > 0: sow a stack they cap whose height is exactly k, leaving a new
//     checker of theirs on its cell. The stack is lifted and dropped one
//     checker per cell along a path of as many steps as checkers ([origin, c1,
//     ..., ck]), from the bottom of the stack to the top, so the cap lands
//     last, on top of the path's end. Each step goes to a neighbour (vacant or
//     occupied); the path may revisit cells, including its origin, but never
//     steps straight back to the cell it just left.
//   - k > 0 and no stack of k to sow: cap one of their stacks with a new
//     checker ([id]); if they cap no stack at all, place on a vacant cell.
// A stack of six or more can never be sown.
//
// Free sows (an option, 0-4 each, default 1): instead of the rolled move, a
// player may spend a free sow to sow any stack they cap of height one to five.
// The move "free" (a decision ply after the roll) commits to it; the sow
// path follows. A free sow never stands in for a placement that cannot be
// made: when the roll leaves no legal move (a double with no vacant cell),
// the game is over, whatever free sows are left.
//
// No cell ever empties, so the board only fills. The game ends when, once the
// dice are rolled, the player to move has no legal move: a double with no
// vacant cell (or, on a full board, a player capping nothing). The board is
// then full, so all three scoring corners are capped, and whoever caps two
// or three of them wins.
//
// Swap (pie rule, common/swap.js, optional): after Black's first turn, White
// may swap instead of rolling: Black's opening checker becomes White's and
// Black rolls next. White's first turn opens with a decision ply ("keep" or
// "swap") before the roll, so the swap is decided without knowing the dice.
//
// Match (an option; see common/match-play.js): 7 points with the doubling
// cube, each game worth the cube, or twice that for a sweep, capping all three
// scoring corners. The players take turns to go first, Black in the first game,
// and the swap is offered in every game to whoever goes second.
// A turn then opens with a decision ply, "roll" or "double", when the player
// may double (never on a game's first turn), and after "double" the opponent's
// "take" or "drop". The second player may also double at their swap decision,
// which declines the swap. When a game ends the next one starts at once.
//
// The checker rules are in rules.js, and the AI's cube decisions in ai.js.

import { triangleBoard, hexHexBoard, DIRS6 } from "../../common/board/hex.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel } from "../../common/dice.js";
import { mcts } from "../../common/ai/mcts.js";
import {
  DOUBLE, TAKE, DROP, MAX_CUBE, matchOption, newMatch, isMatch, canDouble, takeDouble, scoreGame, pointsText, scoreText, gameText, gameHeading,
} from "../../common/match-play.js";
import { withSwap } from "../../common/swap.js";
import { stackDrawer } from "../../common/stacks.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { BLACK, WHITE, DIE, UNSOWABLE, difference, caps, turnOptions, sowPaths, freeSowable, cornersOf, gameResult, put, sow } from "./rules.js";
import { shouldDouble, shouldTake } from "./ai.js";

const other = (p) => 3 - p;
const PLAYERS = {
  [BLACK]: BLACK_PLAYER,
  [WHITE]: WHITE_PLAYER,
};
const KEEP = "keep", ROLL = "roll";
const FREE = "free";
const FREE_CHOICES = [0, 1, 2, 3, 4];
const SIZES = [3, 4, 5, 6, 7, 8, 9, 10];   // hexagon 3-6
const sizeAllowed = (size, { shape }) => shape !== "hexagon" || size <= 6;

// The scoring corners are darker (a stack's shading covers them once filled).
// The corner marks, off the board, are black on the light theme's page and
// white on the dark theme's.
const MARKS_LIGHT = "#111", MARKS_DARK = "#ffffff";
const colorSchemes = {
  brown: { name: "Brown", cellFill: (c) => (c.tags.scoring ? "#d9a05b" : "#f0d9b5"), cornerMarks: MARKS_LIGHT, dark: { cornerMarks: MARKS_DARK } },
};

// Stacks are drawn as piles of bars on a cell shaded for the player on top
// (common/stacks.js). A stack too tall to sow is one solid block, as tall as
// a pile of the tallest sowable height, in the top checker's colour and
// marked "6+": what lies under its top no longer matters.
const piles = stackDrawer();

// The bars of a pile of n checkers, bottom first, and the height they span.
const pileBars = (n) => piles.piecesOf([Array(n).fill(BLACK)], "shaded").filter((p) => p.bar).map((p) => p.bar);
function pileHeight(n) {
  const bars = pileBars(n), bottom = bars[0], top = bars[n - 1];
  return bottom.y + bottom.height / 2 - (top.y - top.height / 2);
}
const BLOCK = (() => {
  const [{ width, x = 0 }] = pileBars(UNSOWABLE - 1);
  return { width, x, height: pileHeight(UNSOWABLE - 1), y: 0, labelSize: 0.27 };
})();

function stackPieces(stacks) {
  const tall = (id) => stacks[id].length >= UNSOWABLE;
  const shown = stacks.map((st, id) => (tall(id) ? st.slice(-1) : st));
  return piles.piecesOf(shown, "shaded").map((p) => (p.bar && tall(p.id) ? { ...p, stroke: 0.025, bar: BLOCK, label: `${UNSOWABLE}+` } : p));
}

// The doubling cube of a match, in the empty top left corner of the view: in
// the colors of the player who owns it, gray in the middle. It shows 64 until
// first turned. Its place is given from cell 0.
const CUBE = 0.62;   // its side, in cells
const CUBE_COLORS = {
  0: { fill: "#9aa3ad", mark: "#0e0f13" },
  [BLACK]: { fill: BLACK_PLAYER.fill, mark: BLACK_PLAYER.mark, edge: "#9aa3ad" },
  [WHITE]: { fill: WHITE_PLAYER.fill, mark: WHITE_PLAYER.mark },
};
function cubePiece({ board, cube, owner }) {
  const { bounds: { minX, minY }, unit, cells: [cell] } = board;
  return {
    id: cell.id, player: null, ...CUBE_COLORS[owner], label: String(cube === 1 ? MAX_CUBE : cube), stroke: 0.03, shadow: false,
    bar: { width: CUBE, height: CUBE, x: (minX - cell.x) / unit + CUBE / 2, y: (minY - cell.y) / unit + CUBE / 2, labelSize: 0.3 },
  };
}

// The hex-hex corners that score: those in directions NE, W and SE (DIRS6).
const HEX_SCORING = [1, 3, 5];

function buildBoard({ shape, size }) {
  let board, corners;
  if (shape === "hexagon") {
    board = hexHexBoard(size);
    const m = size - 1;
    corners = HEX_SCORING.map((d) => board.cells.find((c) => c.coord.q === m * DIRS6[d][0] && c.coord.r === m * DIRS6[d][1]));
  } else {
    board = triangleBoard(size);
    corners = board.cells.filter((c) => c.tags.edges.length === 2);
  }
  for (const c of corners) c.tags.scoring = true;
  board.corners = corners.map((c) => c.id);
  return board;
}

// Corner marks (optional decor): a line just off each scoring corner's outer
// edges, those facing within 60 degrees of straight out from the board's
// centre, with the run's two end edges kept only on their half nearer the
// corner. On a triangle it is a chevron round the corner's point; on a
// hexagon, an open trapezoid round the corner's flat side.
const MARK_GAP = 0.16, MARK_WIDTH = 0.07;

function cornerMarks(board) {
  const n = board.cells.length;
  const ox = board.cells.reduce((a, c) => a + c.x, 0) / n;
  const oy = board.cells.reduce((a, c) => a + c.y, 0) / n;
  const segments = [];
  for (const id of board.corners) {
    const c = board.cells[id];
    const ux = c.x - ox, uy = c.y - oy, ul = Math.hypot(ux, uy);
    // The cell scaled about its centre so its edges stand MARK_GAP further out
    // (the inradius of a unit hexagon is sqrt(3) / 2).
    const k = 1 + MARK_GAP / (Math.sqrt(3) / 2);
    const v = c.poly.map(([x, y]) => [c.x + (x - c.x) * k, c.y + (y - c.y) * k]);
    const out = (e) => {
      const [a, b] = [c.poly[e], c.poly[(e + 1) % 6]];
      const mx = (a[0] + b[0]) / 2 - c.x, my = (a[1] + b[1]) / 2 - c.y;
      return (mx * ux + my * uy) / (Math.hypot(mx, my) * ul) > 0.49;   // within 60 degrees
    };
    // The outward edges run consecutively round the cell: start after a gap.
    const first = [0, 1, 2, 3, 4, 5].find((e) => out(e) && !out((e + 5) % 6));
    const run = [];
    for (let e = first; out(e); e = (e + 1) % 6) run.push([v[e], v[(e + 1) % 6]]);
    const half = ([a, b], keepEnd) => {
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return keepEnd ? [m, b] : [a, m];
    };
    run[0] = half(run[0], true);
    run[run.length - 1] = half(run[run.length - 1], false);
    segments.push(...run);
  }
  return segments;
}

const canFreeSow = (s) => !s.over && s.phase === "move" && s.free[s.turn] > 0 && freeSowable(s).length > 0;

// ---- moves -----------------------------------------------------------------

// An empty board with `first` to roll.
function newGamePosition(s, first) {
  s.stacks = Array.from({ length: s.board.size }, () => []);
  s.tops = new Uint8Array(s.board.size);
  s.turn = first;
  s.phase = "roll";
  s.dice = [0, 0];
  s.last = null;
  s.turns = 0;
  s.free = [0, s.freeSows, s.freeSows];
  s.swapClosed = false;   // withSwap's: offered again each game
}

// Score a finished game and start the next, unless the match is over.
function endGame(s, { winner, times }, dropped) {
  if (scoreGame(s, winner, times, { dropped, kind: times === 2 ? "sweep" : "single" })) {
    s.over = true;
    s.winner = winner;
  } else {
    newGamePosition(s, s.game % 2 ? BLACK : WHITE);
  }
  return s.lastGame;
}

// Once both dice are rolled: with no legal move for the roll the game is
// over, whatever free sows are left. Returns the finished game's result, or null.
function checkStuck(s) {
  if (turnOptions(s).ids.length) return null;
  return endGame(s, gameResult(s), false);
}

// The phase that opens the turn of s.turn, once past any swap decision.
const turnStart = (s) => (canDouble(s) ? "decide" : "roll");

function endTurn(s) {
  s.turns++;
  s.dice = [0, 0];
  s.turn = other(s.turn);
  // The second player's first turn opens with the swap decision when the rule is on.
  s.phase = s.swapRule && s.turns === 1 ? "ready" : turnStart(s);
}

function apply(s, move) {
  if (s.phase === "ready" || s.phase === "decide") {   // a swap goes through swapColours
    s.phase = move === DOUBLE ? "respond" : "roll";
    return null;
  }
  if (s.phase === "respond") {
    if (move === DROP) return { game: endGame(s, { winner: s.turn, times: 1 }, true) };
    takeDouble(s);
    s.phase = "roll";
    return null;
  }
  if (s.phase === "roll") {
    s.dice[s.dice[0] ? 1 : 0] = rolledValue(move);
    if (s.dice[1]) {
      s.phase = "move";
      const game = checkStuck(s);
      if (game) return { game };
    }
    return null;
  }
  if (move === FREE) {
    s.phase = "free";
    return null;
  }
  const mover = s.turn;
  if (s.phase === "free") s.free[mover]--;
  if (move.length === 1) put(s, move[0]);
  else sow(s, move);
  s.last = move.slice();
  endTurn(s);
  return { player: mover };
}

// ---- AI ----------------------------------------------------------------------

// In a match, the cube has its own rules, and every other decision is searched
// as in a single game, for the win alone. (Playouts that also valued a sweep by
// the score won no more points: they gave up wins for sweeps.)
function aiMove(s, opts) {
  if (!isMatch(s)) return null;
  if (s.phase === "decide") return shouldDouble(s, opts) ? DOUBLE : ROLL;
  if (s.phase === "respond") return shouldTake(s, opts) ? TAKE : DROP;
  return mcts(game, { ...game.clone(s), target: 1 }, opts);
}

// ---- text ------------------------------------------------------------------

const nameOf = (p) => PLAYERS[p].name;

function hint(s) {
  const name = nameOf(s.turn);
  const double = canDouble(s) ? `, or double to ${2 * s.cube}` : "";
  if (s.phase === "ready") return `${name}: roll to play on${double}.`;
  if (s.phase === "decide") return `${name}: roll${double}.`;
  if (s.phase === "respond") return `${name} doubles to ${2 * s.cube}: ${nameOf(other(s.turn))} takes or drops (losing ${pointsText(s.cube)}).`;
  if (s.phase === "roll") return `${name} rolls the dice…`;
  if (s.phase === "free") return `${name} spends a free sow: sow any stack of yours up to five tall, leaving a checker behind.`;
  const [a, b] = s.dice;
  const k = difference(s);
  const rolled = `${name} rolled ${a} and ${b}`;
  const { kind } = turnOptions(s);
  const or = canFreeSow(s) ? ` Or spend a free sow (${s.free[s.turn]} left).` : "";
  if (!k) return `${rolled}: place a checker on a vacant cell.${or}`;
  if (kind === "sow") return `${rolled}: sow a stack of ${k}, leaving a checker behind.${or}`;
  if (kind === "cap") return `${rolled}, but caps no stack of ${k}: cap one of your stacks.${or}`;
  return `${rolled}, but caps no stack: place a checker on a vacant cell.${or}`;
}

// Before a match game's first move: how the last game went and the score.
function matchHint(s) {
  if (!isMatch(s) || s.turns) return "";
  const g = s.lastGame;
  const how = g && (g.dropped ? " (a dropped double)" : g.kind === "sweep" ? " (a sweep)" : "");
  const last = g ? `${nameOf(g.winner)} won game ${s.game - 1} for ${pointsText(g.points)}${how}. ` : "";
  return `${last}${gameHeading(s)}. `;
}

const game = withSwap({
  id: "broadcast",
  title: "Broadcast",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    shape: {
      label: "Board",
      choices: [{ value: "triangle", label: "Triangle" }, { value: "hexagon", label: "Hexagon" }],
      default: "triangle",
    },
    size: { label: "Board size", choices: SIZES, default: 7, allowed: sizeAllowed },
    freeSows: { label: "Free sows", choices: FREE_CHOICES, default: 1 },
    swap: {
      label: "Swap rule",
      choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }],
      default: "on",
    },
    match: matchOption,
  },
  moveLabels: { [KEEP]: "Roll", [ROLL]: "Roll", [TAKE]: "Take", [DROP]: "Drop" },
  moveLabel(s, move) {
    if (move === DOUBLE) return `Double to ${2 * s.cube}`;
    return move === FREE ? `Free sow (${s.free[s.turn]} left)` : null;
  },
  colorSchemes,
  optionalDecor: "Corner marks",

  createBoard: cachedBoards((o) => `${o.shape}/${o.size}`, buildBoard),
  initialState(board, { swap, freeSows, match }) {
    const s = {
      board,
      ...newMatch(match),
      stacks: null,           // each cell's checkers, bottom to top
      tops: null,             // owner of each top checker
      turn: BLACK,
      phase: "roll",          // "roll" (chance, one ply per die), "move", "free" (a free sow's path),
                              // "ready" (the second player's swap decision), or in a match "decide"
                              // (roll or double) and "respond" (the opponent takes or drops)
      dice: null,             // the dice of the turn in progress, 0 while unrolled
      last: null,             // the last move's cells
      turns: 0,               // turns completed in this game
      swapRule: swap === "on",
      freeSows,               // the free sows each player starts with
      free: null,             // free sows left, by player
      over: false,            // the game, or the match, is over
      winner: 0,
    };
    newGamePosition(s, BLACK);
    return s;
  },
  clone(s) {
    return {
      ...s,
      stacks: s.stacks.map((st) => st.slice()),
      tops: s.tops.slice(),
      dice: s.dice.slice(),
      free: s.free.slice(),
      last: s.last && s.last.slice(),
      score: { ...s.score },
    };
  },
  toMove(s) {
    if (s.phase === "roll" && !s.over) return CHANCE;
    return s.phase === "respond" ? other(s.turn) : s.turn;
  },
  currentPlayer(s) {
    return s.turn;
  },
  chances() {
    return rollOutcomes(DIE);
  },
  legalMoves(s) {
    if (s.over) return [];
    if (s.phase === "roll") return rollOutcomes(DIE).map((o) => o.move);
    if (s.phase === "ready") return canDouble(s) ? [KEEP, DOUBLE] : [KEEP];
    if (s.phase === "decide") return [ROLL, DOUBLE];
    if (s.phase === "respond") return [TAKE, DROP];
    const paths = (ids) => ids.flatMap((id) => sowPaths(s.board, id, s.stacks[id].length));
    if (s.phase === "free") return paths(freeSowable(s));
    const { kind, ids } = turnOptions(s);
    const moves = kind === "sow" ? paths(ids) : ids.map((id) => [id]);
    return canFreeSow(s) ? [...moves, FREE] : moves;
  },
  applyMove: apply,
  aiMove,
  // The swap: every checker changes colour (the board is symmetric), and the
  // other player rolls next.
  swapColours(s) {
    for (let id = 0; id < s.stacks.length; id++) {
      s.stacks[id] = s.stacks[id].map((p) => 3 - p);
      if (s.tops[id]) s.tops[id] = 3 - s.tops[id];
    }
    s.turn = other(s.turn);
    s.phase = turnStart(s);
    s.free = [0, s.free[2], s.free[1]];
  },
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  // Random rollouts without move lists: a sow is a random walk that never
  // steps straight back (every cell has at least two neighbours). A match is
  // played to its end, without doubling (a double already offered is taken).
  playout(s, rng) {
    const { board } = s;
    const pick = (list) => list[Math.floor(rng() * list.length)];
    const die = () => 1 + Math.floor(rng() * DIE);
    while (!s.over) {
      if (s.phase === "respond") takeDouble(s);
      // Keep any die already rolled; never swap.
      if (s.phase !== "move" && s.phase !== "free") {
        s.dice = [s.dice[0] || die(), die()];
        s.phase = "move";
        if (checkStuck(s)) continue;
      }
      let { kind, ids } = turnOptions(s);
      // A free sow already chosen, or half the time when the roll only lets
      // them cap.
      if (s.phase === "free" || (kind === "cap" && canFreeSow(s) && rng() < 0.5)) {
        kind = "sow";
        ids = freeSowable(s);
        s.free[s.turn]--;
      }
      const id = pick(ids);
      if (kind === "sow") {
        const path = [id];
        let prev = -1;
        while (path.length <= s.stacks[id].length) {
          const cur = path[path.length - 1];
          path.push(pick(board.neighbours[cur].filter((n) => n !== prev)));
          prev = cur;
        }
        sow(s, path);
      } else {
        put(s, id);
      }
      endTurn(s);
    }
    return s.winner;
  },

  // The dice stay up at the end, showing the roll that left no move.
  chanceView(s) {
    if (s.phase === "ready" || s.phase === "decide" || s.phase === "respond") return [];
    const result = s.dice[1] ? `difference ${difference(s)}` : null;
    return [dicePanel(s.dice.map((v) => v || null), { title: "Dice", owner: s.turn, active: !s.over && s.phase === "roll", result })];
  },
  boardDecor(board, scheme) {
    return [{ segments: cornerMarks(board), stroke: scheme?.cornerMarks || MARKS_LIGHT, width: MARK_WIDTH, optional: true }];
  },
  piecesOf(s) {
    const pieces = stackPieces(s.stacks);
    return isMatch(s) ? [...pieces, cubePiece(s)] : pieces;
  },
  // Outlines on the cells of the last move, and dots on the stacks the roll
  // lets the mover sow or cap.
  markers(s) {
    const out = [];
    if (s.last) for (const id of new Set(s.last)) out.push({ id, kind: "square" });
    if (!s.over && (s.phase === "move" || s.phase === "free")) {
      const { kind, ids } = s.phase === "free" ? { kind: "sow", ids: freeSowable(s) } : turnOptions(s);
      if (kind !== "place") {
        for (const id of ids) {
          // The dot goes under a short pile, clear of the bars.
          const h = s.stacks[id].length;
          out.push({ id, kind: "target", y: h > 1 && h < 5 ? pileHeight(h) / 2 + 0.13 : 0 });
        }
      }
    }
    return out;
  },
  // The second die also gives the difference: "rolled 2, difference 3".
  moveText(s, move, info) {
    if (move === KEEP) return "no swap";
    if (move === ROLL) return "";
    if (move === DOUBLE) return `doubles to ${2 * s.cube}`;
    if (move === TAKE) return "takes";
    const end = info && info.game && isMatch(s) ? gameText(info.game, nameOf) : "";
    if (move === DROP) return `drops${end}`;
    if (move === FREE) return "free sow";
    if (typeof move !== "string" || s.phase !== "roll" || !s.dice[0]) return null;
    const b = rolledValue(move);
    return `rolled ${b}, difference ${Math.abs(s.dice[0] - b)}${end}`;
  },
  scoreSummary(s, player) {
    const n = cornersOf(s, player);
    const corners = n === 1 ? "corner" : "corners";
    const title = `${PLAYERS[player].name} caps ${n} of the 3 corners`;
    const f = s.free[player];
    const free = s.freeSows ? `${f} free · ` : "";
    const freeTitle = s.freeSows ? `; ${f} free ${f === 1 ? "sow" : "sows"} left` : "";
    if (!isMatch(s)) return { main: String(n), sub: `${free}${corners}`, title: `${title}${freeTitle}` };
    const points = s.score[player];
    return {
      main: String(points), sub: `${free}${n} ${corners} · score`,
      title: `${PLAYERS[player].name}: ${pointsText(points)} of ${s.target}; caps ${n} of the 3 corners${freeTitle}`,
    };
  },
  outcomeLines(s) {
    const match = isMatch(s) ? [`${nameOf(s.winner)} wins the match ${scoreText(s.score)}, the last ${pointsText(s.lastGame.points)} from ${s.lastGame.dropped ? "a dropped double" : s.lastGame.kind === "sweep" ? "a sweep" : "this game"}.`] : [];
    if (s.lastGame.dropped) return match;
    const name = PLAYERS[s.turn].name;
    const full = s.stacks.every((st) => st.length);
    const why = full && !difference(s) ? `The board is full and ${name} rolled a double.` : `${name} has no legal move.`;
    return [...match, why, ...[BLACK, WHITE].map((p) => `${PLAYERS[p].name} caps ${cornersOf(s, p)} of the 3 corners.`)];
  },
  turnHint(s) {
    return s.over ? "" : matchHint(s) + hint(s);
  },
}, {
  // Offered at the second player's decision before their first roll.
  offer: (s) => s.phase === "ready",
});

export default game;

export const internals = { turnOptions, sowPaths, cornersOf, cornerMarks, freeSowable };
