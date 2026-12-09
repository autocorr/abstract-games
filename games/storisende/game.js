// Storisende (Christian Freeling): a territory game in which moving stacks
// turn virgin cells into territory or Wall. Pure: no DOM.
//
// Board: a hexagon of hexagons, side 4-7. Every cell starts virgin; a cell
// becomes territory or Wall the moment its occupant vacates it, and never
// changes again.
//
// Men stack, and a stack is always of one colour (a capture replaces the
// whole stack). A move takes a whole stack, or the top part of one, exactly
// as many cells as it is tall, in a straight line ([from, to]; the distance
// gives the height). Landing on your own stack merges; landing on the
// opponent's captures it. From a non-Wall cell a piece may not land on the
// Wall, and may jump a Wall cell only if a man of its colour stands there;
// from the Wall it may jump and land anywhere.
//
// A virgin cell that is vacated becomes territory, unless it touches two or
// more separate territories, when it becomes Wall instead (territories never
// merge). A virgin cell vacated by a double (a stack of exactly two) sprouts
// a new man of the mover's colour.
//
// Opening: Black places `men` men one at a time ([id] plies), stacked as
// they like. White may then swap (common/swap.js): the men become White's
// and Black places the same number of their own; or White places them.
// Either way the second placement may not go on the opponent's men, and the
// player who did not make it moves next.
//
// Play: move a piece or pass ("pass"). The game ends as AbstractPlay ends it
// (see checkEnd): after two passes in a row, or 100 plies without a
// conversion or capture, it is scored. Then the non-Wall cells (virgin cells
// count as territory) fall into nations, the connected regions between
// Walls; a player controls a nation when only their men stand in it, and
// scores its cells. Before that, a player with no men loses, and so does one
// who is behind and can no longer gain territory.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap, SWAP } from "../../common/swap.js";
import { makeOpening } from "./opening.js";

const BLACK = 1, WHITE = 2;
const other = (p) => 3 - p;
const PLAYERS = {
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff", edge: "#f2f2f0" },
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
};
const PASS = "pass";
const VIRGIN = 0, TERRITORY = 1, WALL = 2;
const SIZES = [4, 5, 6, 7];
const MEN = [2, 3, 4, 5];
const QUIET = 100;   // plies without a conversion or capture that end the game

// Flat cells in the style of Ai Ai: beige virgin land, green territory, and
// a brick Wall.
const COLORS = { virgin: "#e6d3a8", territory: "#8db86b", wall: "#9c5b45", mortar: "#5b3327" };
const colorSchemes = {
  land: { name: "Land", cellFill: () => COLORS.virgin },
};

// The board with each cell's rays: rays[id][d] lists the cells from id
// (exclusive) to the edge in direction d.
function buildBoard({ size }) {
  const board = hexHexBoard(size);
  board.rays = board.cells.map((c) => board.dirs.map((_, d) => {
    const out = [];
    for (let n = board.step(c.id, d); n >= 0; n = board.step(n, d)) out.push(n);
    return out;
  }));
  return board;
}

// ---- moves -----------------------------------------------------------------

// Every [from, to] for the player to move.
function pieceMoves(s) {
  const { board, owner, height, tile } = s;
  const me = s.turn;
  const out = [];
  for (let from = 0; from < owner.length; from++) {
    if (owner[from] !== me) continue;
    const h = height[from];
    const fromWall = tile[from] === WALL;
    for (const ray of board.rays[from]) {
      const n = Math.min(h, ray.length);
      for (let i = 0; i < n; i++) {
        const to = ray[i];
        if (fromWall) { out.push([from, to]); continue; }
        if (tile[to] === WALL) {
          if (owner[to] !== me) break;   // cannot jump it, nor land beyond
          continue;                       // jump it, but never land on it
        }
        out.push([from, to]);
      }
    }
  }
  return out;
}

// Cells where the player placing may put a man: any not held by the opponent.
function placements(s) {
  const out = [];
  for (let id = 0; id < s.owner.length; id++) if (s.owner[id] !== other(s.turn)) out.push([id]);
  return out;
}

// Distinct territories next to a cell (territories keep the label they were
// founded with, since they never merge).
function territoriesAround(s, id) {
  const seen = [];
  for (const n of s.board.neighbours[id]) {
    const l = s.label[n];
    if (s.tile[n] === TERRITORY && !seen.includes(l)) seen.push(l);
  }
  return seen;
}

// A vacated virgin cell turns: territory, joining the one territory next to
// it or founding a new one, or Wall between two or more.
function convert(s, id) {
  const around = territoriesAround(s, id);
  if (around.length > 1) {
    s.tile[id] = WALL;
  } else {
    s.tile[id] = TERRITORY;
    s.label[id] = around.length ? around[0] : s.labels++;
  }
}

// Hex distance between two cells on a line.
function distance(board, a, b) {
  const p = board.cells[a].coord, q = board.cells[b].coord;
  const dq = p.q - q.q, dr = p.r - q.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

// Play [from, to]; returns what happened, for the log and markers.
function movePiece(s, from, to) {
  const { owner, height } = s;
  const me = s.turn;
  const n = distance(s.board, from, to);
  const captured = owner[to] === other(me) ? height[to] : 0;
  if (owner[to] === me) height[to] += n;
  else { owner[to] = me; height[to] = n; }
  height[from] -= n;
  let turned = null, sprout = false;
  if (!height[from]) {
    owner[from] = 0;
    if (s.tile[from] === VIRGIN) {
      convert(s, from);
      turned = s.tile[from];
      if (n === 2) {
        owner[from] = me;
        height[from] = 1;
        sprout = true;
      }
    }
  }
  return { n, captured, turned, sprout };
}

// ---- scoring ---------------------------------------------------------------

// The nations: connected regions of non-Wall cells, as lists of cell ids.
function nations(s) {
  const { board, tile } = s;
  const seen = new Uint8Array(tile.length);
  const out = [];
  for (let id = 0; id < tile.length; id++) {
    if (seen[id] || tile[id] === WALL) continue;
    const group = [id];
    seen[id] = 1;
    for (let i = 0; i < group.length; i++) {
      for (const n of board.neighbours[group[i]]) {
        if (!seen[n] && tile[n] !== WALL) { seen[n] = 1; group.push(n); }
      }
    }
    out.push(group);
  }
  return out;
}

// Cells each player controls: [_, black, white], and nations held, by player.
function scores(s) {
  const score = [0, 0, 0], held = [0, 0, 0];
  for (const nation of nations(s)) {
    let mask = 0;
    for (const id of nation) mask |= s.tile[id] === WALL ? 0 : s.owner[id];
    if (mask === BLACK || mask === WHITE) {
      score[mask] += nation.length;
      held[mask]++;
    }
  }
  return { score, held };
}

function finish(s, reason) {
  const { score } = scores(s);
  s.over = true;
  s.reason = reason;
  s.winner = score[BLACK] > score[WHITE] ? BLACK : score[WHITE] > score[BLACK] ? WHITE : 0;
}

// ---- ending early (AbstractPlay's rules) -----------------------------------

// Whether the player could still gain territory: they have a man on the
// Wall, or a stack of two or more, or two men in one nation (or the board is
// still a single nation).
function canCatchUp(s, p) {
  const { owner, height, tile } = s;
  for (let id = 0; id < owner.length; id++) {
    if (owner[id] === p && (tile[id] === WALL || height[id] > 1)) return true;
  }
  const all = nations(s);
  if (all.length === 1) return true;
  return all.some((nation) => nation.filter((id) => owner[id] === p).length > 1);
}

// After each move from the second on, for the player now to move: the game
// ends on two passes in a row or after QUIET plies without a conversion or a
// capture (scored as usual); a player with no men loses; and a player behind
// with a single man, or with no way to catch up, loses.
function checkEnd(s, quietBefore) {
  if (s.played < 2) return;
  if (s.passes >= 2) return finish(s, "passes");
  if (quietBefore >= QUIET) return finish(s, "quiet");
  const p = s.turn;
  let men = 0;
  for (let id = 0; id < s.owner.length; id++) if (s.owner[id] === p) men += s.height[id];
  if (!men) {
    s.over = true;
    s.reason = "no men";
    s.winner = other(p);
  } else if (men === 1 || !canCatchUp(s, p)) {
    const { score } = scores(s);
    if (score[p] < score[other(p)]) {
      s.over = true;
      s.reason = "hopeless";
      s.winner = other(p);
    }
  }
}

// ---- playing ---------------------------------------------------------------

function apply(s, move) {
  const me = s.turn;
  if (s.phase !== "play") {
    const [id] = move;
    s.owner[id] = me;
    s.height[id]++;
    s.left--;
    s.quiet++;
    s.last = [id];
    if (!s.left) {
      if (s.phase === "place1") {
        s.phase = "place2";
        s.left = s.men;
      } else {
        s.phase = "play";
      }
      s.turn = other(me);
    }
    return { place: true };
  }
  let info;
  if (move === PASS) {
    s.passes++;
    s.last = null;
    info = { pass: true, turned: null, captured: 0 };
  } else {
    s.passes = 0;
    info = movePiece(s, move[0], move[1]);
    s.last = move.slice();
  }
  const quietBefore = s.quiet;
  s.quiet = info.turned !== null || info.captured ? 0 : s.quiet + 1;
  s.played++;
  s.turn = other(me);
  checkEnd(s, quietBefore);
  return info;
}

// ---- text ------------------------------------------------------------------

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const menText = (n) => `${n} ${n === 1 ? "man" : "men"}`;

function hint(s) {
  const name = PLAYERS[s.turn].name;
  if (s.phase === "place1") {
    return `${name}: place ${s.left === s.men ? "" : "the next of "}${menText(s.men)}, stacked on any cells you like (${s.left} to go).`;
  }
  if (s.phase === "place2") {
    return `${name}: place ${s.left === s.men ? "" : "the next of "}${menText(s.men)}, on empty cells or your own men (${s.left} to go).`;
  }
  const passed = s.passes ? `${PLAYERS[other(s.turn)].name} passed. ` : "";
  if (!pieceMoves(s).length) return `${passed}${name} has no move and must pass.`;
  return `${passed}${name}: move a stack, or the top of one, as many cells as it is tall, or pass.`;
}

const game = withSwap({
  id: "storisende",
  title: "Storisende",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board size", choices: SIZES, default: 4 },
    men: { label: "Opening men", choices: MEN, default: 4, testDefault: true },
  },
  moveLabels: { [PASS]: "Pass" },
  colorSchemes,

  createBoard: cachedBoards((o) => String(o.size), buildBoard),
  initialState(board, { men }) {
    const n = board.size;
    return {
      board,
      owner: new Uint8Array(n),      // 0, BLACK or WHITE
      height: new Uint16Array(n),    // men in the stack
      tile: new Uint8Array(n),       // VIRGIN, TERRITORY or WALL
      label: new Int16Array(n),      // a territory cell's territory
      labels: 0,                     // territories founded so far
      turn: BLACK,
      phase: "place1",               // "place1", "place2" (the opening placements) or "play"
      men,                           // men in each opening placement
      left: men,                     // men still to place in this one
      passes: 0,                     // passes in a row
      quiet: 1,                      // plies (and the start) since a conversion or capture
      played: 0,                     // plies since the opening placements
      last: null,
      over: false,
      winner: 0,
      reason: null,                  // once over: "passes", "quiet", "no men" or "hopeless"
    };
  },
  clone(s) {
    return {
      ...s,
      owner: s.owner.slice(),
      height: s.height.slice(),
      tile: s.tile.slice(),
      label: s.label.slice(),
      last: s.last && s.last.slice(),
    };
  },
  toMove(s) {
    return s.turn;
  },
  legalMoves(s) {
    if (s.over) return [];
    if (s.phase !== "play") return placements(s);
    return [...pieceMoves(s), PASS];
  },
  applyMove: apply,
  // The swap: the opening men change colour, and Black places next.
  swapColours(s) {
    for (let id = 0; id < s.owner.length; id++) if (s.owner[id]) s.owner[id] = other(s.owner[id]);
    s.turn = other(s.turn);
  },
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  // Territory and Wall as tiles, then the stacks as discs showing their
  // height.
  piecesOf(s) {
    const out = [];
    for (let id = 0; id < s.tile.length; id++) {
      if (s.tile[id] === TERRITORY) out.push({ id, player: null, fill: COLORS.territory, tile: true });
      else if (s.tile[id] === WALL) out.push({ id, player: null, fill: COLORS.wall, bricks: COLORS.mortar, tile: true });
    }
    for (let id = 0; id < s.owner.length; id++) {
      if (!s.owner[id]) continue;
      const h = s.height[id];
      out.push({ id, player: s.owner[id], size: 0.74, ...(h > 1 ? { label: String(h) } : {}) });
    }
    return out;
  },
  markers(s) {
    return s.last ? s.last.map((id) => ({ id, kind: "square" })) : [];
  },
  moveText(s, move, info) {
    if (move === SWAP || move === PASS || !info) return null;
    const name = (id) => s.board.cells[id].tags.name;
    if (info.place) return name(move[0]);
    const notes = [];
    if (info.n < s.height[move[0]]) notes.push(`top ${info.n}`);
    if (info.turned === WALL) notes.push("Wall");
    if (info.sprout) notes.push("new man");
    const text = `${name(move[0])}${info.captured ? "×" : "–"}${name(move[1])}`;
    return notes.length ? `${text} (${notes.join(", ")})` : text;
  },
  turnHint(s) {
    return s.over ? "" : hint(s);
  },
  scoreSummary(s, player) {
    const { score, held } = scores(s);
    let men = 0;
    for (let id = 0; id < s.owner.length; id++) if (s.owner[id] === player) men += s.height[id];
    return {
      main: String(score[player]),
      sub: `${plural(held[player], "nation")} · ${menText(men)}`,
      title: `${PLAYERS[player].name} controls ${plural(score[player], "cell")} in ${plural(held[player], "nation")}, with ${menText(men)} on the board`,
    };
  },
  outcomeLines(s) {
    const { score } = scores(s);
    const loser = PLAYERS[other(s.winner)]?.name;
    const why = {
      passes: "Both players passed.",
      quiet: `${QUIET} moves passed without a conversion or capture.`,
      "no men": `${loser} has no men left.`,
      hopeless: `${loser} is behind and can no longer gain territory.`,
    }[s.reason];
    return [why, `Cells controlled: Black ${score[BLACK]}, White ${score[WHITE]}.`];
  },
}, {
  // Offered at White's first placement.
  offer: (s) => s.phase === "place2" && s.left === s.men && s.turn === WHITE,
});

// ---- alpha-beta --------------------------------------------------------------

// Evaluation weights, in hundredths of a cell (exported for tuning).
const WEIGHTS = {
  cell: 100,        // a cell of a nation held alone
  shared: 50,       // a shared nation's cells, times the share of men there
  man: 60,          // a man on the board
  wall: 150,        // a man on the Wall
  double: 30,       // a double on a virgin cell (a man to come)
  wallAny: 0,       // any man on the Wall at all
};

// The position for player p: nations held (and shares of contested ones),
// men, and men on the Wall.
function evaluate(s, p, w = WEIGHTS) {
  const { owner, height, tile } = s;
  const o = other(p);
  let v = 0;
  for (const nation of nations(s)) {
    let mine = 0, theirs = 0;
    for (const id of nation) {
      if (owner[id] === p) mine += height[id];
      else if (owner[id] === o) theirs += height[id];
    }
    if (mine && !theirs) v += w.cell * nation.length;
    else if (theirs && !mine) v -= w.cell * nation.length;
    else if (mine) v += (w.shared * nation.length * (mine - theirs)) / (mine + theirs);
  }
  const onWall = [0, 0, 0];
  for (let id = 0; id < owner.length; id++) {
    if (!owner[id]) continue;
    const sign = owner[id] === p ? 1 : -1;
    v += sign * height[id] * w.man;
    if (tile[id] === WALL) {
      v += sign * w.wall;
      onWall[owner[id]] = 1;
    } else if (height[id] === 2 && tile[id] === VIRGIN) {
      v += sign * w.double;
    }
  }
  v += w.wallAny * (onWall[p] - onWall[o]);
  return Math.round(v);
}

function positionKey(s) {
  let k = `${s.turn}${s.passes}`;
  for (let id = 0; id < s.owner.length; id++) k += String.fromCharCode(48 + s.owner[id] + 3 * s.tile[id] + 9 * s.height[id]);
  return k;
}

const captures = (s, move) => Array.isArray(move) && s.owner[move[1]] === other(s.turn);

const alphaBetaHooks = {
  enabled: (s) => s.phase === "play",
  evaluate: (s, p) => evaluate(s, p),
  key: positionKey,
  noisy: captures,
  order: (s, move) => (captures(s, move) ? 10 + s.height[move[1]] : move === PASS ? -1 : 0),
};
game.alphaBeta = alphaBetaHooks;

// The swap hands over the placement, not the move: say so in place of the
// wrapper's generic hint.
game.turnHint = (s) => {
  if (s.over) return "";
  if (!game.swapOffered(s)) return hint(s);
  return `${hint(s)} Or swap: Black's men become yours, and Black places ${menText(s.men)} in reply, then you move first.`;
};

// The opening (placements and the swap) is decided by opening.js. In play,
// after the opponent passes, the AI passes too whenever that wins: the
// search sees every move win alike, and would play on aimlessly.
const opening = makeOpening(game);
game.aiMove = (s, opts) => {
  if (s.phase !== "play") return opening(s, opts);
  if (s.passes !== 1) return null;
  const { score } = scores(s);
  return score[s.turn] > score[other(s.turn)] ? PASS : null;
};

export default game;

export const internals = { pieceMoves, nations, scores, canCatchUp, evaluate, WEIGHTS, alphaBetaHooks, VIRGIN, TERRITORY, WALL };
