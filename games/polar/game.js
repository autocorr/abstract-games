// Polar: Dieter Stein's placement game (2015-2017), as the designer's rules
// give it (spielstein.com, mindsports.nl). Pure: no DOM.
//
// An odd n x n board of points, connected orthogonally. Every stone placed
// stays. Connected stones of either color form a *group*; the connected
// stones of one color within a group form a *section*. A group may never
// hold more than two sections, so a group is all one color, or one black
// section joined to one white section.
//
// Opening: one player places a black and a white stone on neighboring
// points, and the other chooses a color; then Black starts. Here Black
// places the pair as one move [black, white], and White then either keeps
// their color ("keep": Black moves next) or swaps (common/swap.js): the two
// stones exchange colors, so White owns the stone placed as black, and White
// moves first, as the player choosing Black would. After that the players
// alternate, a stone a turn. You pass only when you have no legal point, and
// the game ends when neither player has one.
//
// Scoring: a group of one section, or of two equal sections, scores nothing.
// Otherwise the owner of the larger section scores T(n) = n(n + 1) / 2, n
// being that section's size. (The rules leave n implicit; the size of the
// larger section reproduces the worked example's 101 to 124, which the
// tests check.) The higher total wins; equal totals draw.
//
// Placing color c at p makes one group of p and its neighboring groups: the
// sections of color c that touch p merge with it, and every other section
// stays separate. So the move is legal iff 1 + (opposite-color sections in
// those groups) + (c sections in them not touching p) <= 2. Groups and
// sections only ever merge, so union-find tracks both; each group root
// records its black and white section (-1 for none).

import { squareBoard, starPoints } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { withSwap } from "../../common/swap.js";
import { randInt } from "../../common/rng.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const name = (p) => PLAYERS[p].name;
const SIZES = [9, 11, 13];
const KEEP = "keep", PASS = "pass";
const SETUP = 0, DECIDE = 1, PLAY = 2;

export const triangle = (n) => (n * (n + 1)) / 2;

function buildBoard(n) {
  const board = squareBoard({ cols: n, style: "points", stars: starPoints(n) });
  // nbr[id * 4 + k]: the k-th orthogonal neighbor, -1 for none.
  const nbr = new Int16Array(board.size * 4).fill(-1);
  board.neighbours.forEach((ns, id) => ns.forEach((m, k) => { nbr[id * 4 + k] = m; }));
  board.nbr = nbr;
  // Every setup move: a point and a neighbor, in both orders.
  board.pairs = [];
  board.neighbours.forEach((ns, id) => { for (const m of ns) board.pairs.push([id, m]); });
  return board;
}

// ---- union-find over groups and sections ----------------------------------

// Roots, without changing the trees: queries leave the state as it was, so
// that replaying the moves reproduces it exactly. place() compresses the
// paths it walks (rootG, rootS), which depends only on the moves.
function findG(s, i) {
  const gp = s.gp;
  while (gp[i] !== i) i = gp[i];
  return i;
}

function findS(s, i) {
  const sp = s.sp;
  while (sp[i] !== i) i = sp[i];
  return i;
}

function rootG(s, i) {
  const gp = s.gp;
  while (gp[i] !== i) { gp[i] = gp[gp[i]]; i = gp[i]; }
  return i;
}

function rootS(s, i) {
  const sp = s.sp;
  while (sp[i] !== i) { sp[i] = sp[sp[i]]; i = sp[i]; }
  return i;
}

// Whether color c may be placed on the empty point p.
function legal(s, p, c) {
  const { cells } = s, nbr = s.board.nbr;
  const roots = [-1, -1, -1, -1];
  const touches = [false, false, false, false];
  let k = 0;
  for (let j = p * 4; j < p * 4 + 4; j++) {
    const n = nbr[j];
    if (n < 0 || !cells[n]) continue;
    const g = findG(s, n);
    let i = 0;
    while (i < k && roots[i] !== g) i++;
    if (i === k) roots[k++] = g;
    if (cells[n] === c) touches[i] = true;
  }
  let sections = 1;
  for (let i = 0; i < k; i++) {
    const g = roots[i];
    if (s.sec[g * 2 + (2 - c)] >= 0) sections++;
    if (s.sec[g * 2 + (c - 1)] >= 0 && !touches[i]) sections++;
    if (sections > 2) return false;
  }
  return true;
}

function hasMove(s, c) {
  for (let p = 0; p < s.cells.length; p++) if (!s.cells[p] && legal(s, p, c)) return true;
  return false;
}

// Puts color c on p (assumed legal) and merges groups and sections.
function place(s, p, c) {
  const { cells } = s, nbr = s.board.nbr;
  const mine = c - 1, theirs = 2 - c;
  let opposite = -1;
  for (let j = p * 4; j < p * 4 + 4; j++) {
    const n = nbr[j];
    if (n >= 0 && cells[n]) {
      const o = s.sec[rootG(s, n) * 2 + theirs];
      if (o >= 0) opposite = o;
    }
  }
  cells[p] = c;
  s.gp[p] = p;
  s.sp[p] = p;
  s.size[p] = 1;
  s.empty--;
  for (let j = p * 4; j < p * 4 + 4; j++) {
    const n = nbr[j];
    if (n < 0 || !cells[n]) continue;
    s.gp[rootG(s, n)] = rootG(s, p);
    if (cells[n] === c) {
      const a = rootS(s, p), b = rootS(s, n);
      if (a !== b) {
        const [big, small] = s.size[a] >= s.size[b] ? [a, b] : [b, a];
        s.sp[small] = big;
        s.size[big] += s.size[small];
      }
    }
  }
  const r = rootG(s, p);
  s.sec[r * 2 + mine] = rootS(s, p);
  s.sec[r * 2 + theirs] = opposite >= 0 ? rootS(s, opposite) : -1;
}

// Each player's points: [_, black, white].
export function scores(s) {
  const out = [0, 0, 0];
  for (let i = 0; i < s.cells.length; i++) {
    if (!s.cells[i] || findG(s, i) !== i) continue;
    const b = s.sec[i * 2], w = s.sec[i * 2 + 1];
    if (b < 0 || w < 0) continue;
    const nb = s.size[findS(s, b)], nw = s.size[findS(s, w)];
    if (nb > nw) out[BLACK] += triangle(nb);
    else if (nw > nb) out[WHITE] += triangle(nw);
  }
  return out;
}

function finish(s) {
  s.over = true;
  const t = scores(s);
  s.winner = t[BLACK] > t[WHITE] ? BLACK : t[WHITE] > t[BLACK] ? WHITE : 0;
}

// After a stone or a pass: hand the move over, and end the game when
// neither player has a legal point.
function nextTurn(s) {
  s.turn = 3 - s.turn;
  if (!hasMove(s, s.turn) && !hasMove(s, 3 - s.turn)) finish(s);
}

function initialState(board) {
  const n = board.size;
  return {
    board,
    cells: new Uint8Array(n),
    gp: new Int16Array(n),
    sp: new Int16Array(n),
    size: new Int16Array(n),
    sec: new Int16Array(n * 2).fill(-1),
    turn: BLACK,
    phase: SETUP,
    empty: n,
    over: false,
    winner: null,
  };
}

function clone(s) {
  return { ...s, cells: s.cells.slice(), gp: s.gp.slice(), sp: s.sp.slice(), size: s.size.slice(), sec: s.sec.slice() };
}

function legalMoves(s) {
  if (s.over) return [];
  if (s.phase === SETUP) return s.board.pairs.map((m) => m.slice());
  if (s.phase === DECIDE) return [KEEP];
  const out = [];
  for (let p = 0; p < s.cells.length; p++) if (!s.cells[p] && legal(s, p, s.turn)) out.push([p]);
  return out.length ? out : [PASS];
}

function applyMove(s, move) {
  if (s.phase === SETUP) {
    place(s, move[0], BLACK);
    place(s, move[1], WHITE);
    s.phase = DECIDE;
    s.turn = WHITE;
  } else if (move === KEEP) {
    s.phase = PLAY;
    s.turn = BLACK;
  } else if (move === PASS) {
    nextTurn(s);
  } else {
    place(s, move[0], s.turn);
    nextTurn(s);
  }
  return null;
}

// The swap: the opening stones exchange colors, and White moves first.
function swapColours(s) {
  for (let i = 0; i < s.cells.length; i++) {
    if (!s.cells[i]) continue;
    s.cells[i] = 3 - s.cells[i];
    if (findG(s, i) === i) {
      const b = s.sec[i * 2];
      s.sec[i * 2] = s.sec[i * 2 + 1];
      s.sec[i * 2 + 1] = b;
    }
  }
  s.phase = PLAY;
  s.turn = WHITE;
}

// Random legal stones until neither player has one; never swaps.
function playout(s, rng) {
  if (s.phase === SETUP) applyMove(s, s.board.pairs[randInt(rng, s.board.pairs.length)]);
  if (s.phase === DECIDE) applyMove(s, KEEP);
  if (s.over) return s.winner;
  const empties = [];
  for (let p = 0; p < s.cells.length; p++) if (!s.cells[p]) empties.push(p);
  let passes = 0;
  while (passes < 2) {
    let found = -1;
    for (let t = empties.length; t > 0; t--) {
      const j = randInt(rng, t);
      const p = empties[j];
      if (legal(s, p, s.turn)) {
        found = p;
        empties[j] = empties[empties.length - 1];
        empties.pop();
        break;
      }
      empties[j] = empties[t - 1];
      empties[t - 1] = p;
    }
    if (found >= 0) {
      place(s, found, s.turn);
      passes = 0;
    } else {
      passes++;
    }
    s.turn = 3 - s.turn;
  }
  finish(s);
  return s.winner;
}

const base = {
  id: "polar",
  title: "Polar",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES.map((n) => ({ value: n, label: `${n}×${n}` })), default: 11 },
  },
  moveLabels: { [KEEP]: "No swap", [PASS]: "Pass" },
  stoneSequences: true,
  pieceLabels: "Section sizes",
  pieceLabelsDefault: "off",

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState,
  clone,
  toMove: (s) => s.turn,
  legalMoves,
  applyMove,
  outcome: (s) => (s.over ? { winner: s.winner } : null),
  swapColours,
  playout,

  amaf: {
    index: (move) => (Array.isArray(move) && move.length === 1 ? move[0] : -1),
    owners: (s) => s.cells,
  },

  piecesOf(s) {
    const out = [];
    for (let i = 0; i < s.cells.length; i++) {
      if (s.cells[i]) out.push({ id: i, player: s.cells[i], label: String(s.size[findS(s, i)]) });
    }
    return out;
  },
  markers(s, move) {
    return Array.isArray(move) ? move.map((id) => ({ id, kind: "ring" })) : [];
  },
  moveText(before, move) {
    if (!Array.isArray(move) || move.length !== 2) return null;
    const cell = (id) => before.board.cells[id].tags.name;
    return `black ${cell(move[0])}, white ${cell(move[1])}`;
  },

  turnHint(s) {
    if (s.over) return "";
    if (s.phase === SETUP) return `${name(BLACK)}: place a black stone, then a white stone on a neighboring point.`;
    if (!hasMove(s, s.turn)) return `${name(s.turn)} has no legal point and must pass.`;
    return `${name(s.turn)}: place a stone on an empty point.`;
  },
  scoreSummary(s, player) {
    return { main: scores(s)[player], sub: name(player), title: `${name(player)}'s points` };
  },
  outcomeLines(s) {
    const t = scores(s);
    return [`${name(BLACK)} ${t[BLACK]}, ${name(WHITE)} ${t[WHITE]}.`];
  },
};

const game = withSwap(base, { offer: (s) => s.phase === DECIDE });
game.turnHint = (s) => s.phase === DECIDE && game.swapOffered(s)
  ? `${name(WHITE)}: swap to take the black stone as white and move first, or don't swap and let ${name(BLACK)} move first.`
  : base.turnHint(s);

export default game;
export const internals = { legal, place, hasMove, findG, findS };
