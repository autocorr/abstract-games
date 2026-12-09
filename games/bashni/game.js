// Bashni ("towers"): Russian column checkers, in which captured checkers
// are not removed but go under the capturing piece, building towers. Pure:
// no DOM.
//
// 8x8 board, played on the dark squares, White first, moving up the board.
// Each side starts with 12 checkers on the dark squares of its first three
// ranks.
//
// A tower is one checker or a stack of them; its top checker decides who
// owns it and how it moves, and the whole tower moves with it. A man steps
// one square diagonally forward; it captures by jumping an adjacent opposing
// tower diagonally, forward or backward, onto the empty square beyond. A
// king slides any distance diagonally, and captures by jumping a single
// opposing tower any distance away, landing on any empty square beyond it.
// A capture takes only the top checker of the jumped tower and puts it at
// the bottom of the capturing tower; what is left of the jumped tower stays,
// owned by whoever's checker is now on top.
//
// Capturing is compulsory, and a capture continues while the capturing
// tower can capture again, but you may choose any route (no majority rule).
// A tower may not be jumped twice in one move (the Turkish strike). As in
// Russian draughts, a king must land where it can capture again if any
// landing square allows it, and a man reaching the far rank mid-capture is
// crowned at once and goes on capturing as a king. Crowning turns only the
// top checker of a tower into a king; a captured king stays a king inside
// the tower.
//
// Moves are cell paths: [from, to] for a step or slide, [from, l1, l2, ...]
// for captures, each landing one jump on from the last.
//
// You win if your opponent has no legal move at the start of their turn (no
// towers, or blocked). The game is drawn after 15 moves each (QUIET_LIMIT
// plies) in which the number and composition of the checkers do not change
// (no capture or crowning), or when the same position comes up a third time
// with the same player to move.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { stackDrawer, STACK_SHADES } from "../../common/stacks.js";

const WHITE = 1, BLACK = 2;
const N = 8;
const QUIET_LIMIT = 30;

const PLAYERS = {
  [WHITE]: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
  [BLACK]: { name: "Black", fill: "#202329", mark: "#ffffff" },
};

// Board colors from Lichess's default boards.
const colorSchemes = {
  brown: { name: "Brown", cellFill: (cell) => (cell.tags.dark ? "#b58863" : "#f0d9b5") },
  blue: { name: "Blue", cellFill: (cell) => (cell.tags.dark ? "#8ca2ad" : "#dee3e6") },
};

// A tower is a string of checkers, bottom to top: "w" a white man, "W" a
// white king, "b" and "B" the same for Black; "" is an empty square.
const MAN = { [WHITE]: "w", [BLACK]: "b" };
const ownerOf = (c) => (c === "w" || c === "W" ? WHITE : BLACK);
const isKing = (c) => c === "W" || c === "B";
const topOf = (t) => t[t.length - 1];
const other = (p) => 3 - p;

const at = (col, row) => row * N + col;
const colOf = (id) => id % N;
const rowOf = (id) => (id - (id % N)) / N;
const farRow = (p) => (p === WHITE ? N - 1 : 0);

// Diagonal directions as [dc, dr]: the first two are White's forward ones,
// the last two Black's.
const DIRS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
const FORWARD = { [WHITE]: [0, 1], [BLACK]: [2, 3] };
// STEP[id][d]: the square one step from id in direction d, or -1.
const STEP = Array.from({ length: N * N }, (_, id) => DIRS.map(([dc, dr]) => {
  const c = colOf(id) + dc, r = rowOf(id) + dr;
  return c < 0 || c >= N || r < 0 || r >= N ? -1 : at(c, r);
}));

// The tower `t` (owned by `player`) arriving on `id`: its top man is crowned
// on the far rank.
function arrive(t, id, player) {
  const top = topOf(t);
  return !isKing(top) && rowOf(id) === farRow(player) ? t.slice(0, -1) + top.toUpperCase() : t;
}

// The square of the tower a capture from `from` in direction d would jump,
// or -1: the nearest tower along the line (adjacent for a man), if it is
// the opponent's, has not been jumped this move, and has an empty square
// beyond it.
function victimAt(towers, from, d, king, opp, jumped) {
  let sq = STEP[from][d];
  if (king) while (sq >= 0 && towers[sq] === "") sq = STEP[sq][d];
  if (sq < 0 || towers[sq] === "" || ownerOf(topOf(towers[sq])) !== opp || jumped.includes(sq)) return -1;
  const land = STEP[sq][d];
  return land >= 0 && towers[land] === "" ? sq : -1;
}

function canCapture(towers, from, t, player, jumped) {
  const king = isKing(topOf(t)), opp = other(player);
  for (let d = 0; d < 4; d++) if (victimAt(towers, from, d, king, opp, jumped) >= 0) return true;
  return false;
}

// All capture routes for `player`. `towers` is changed while searching and
// restored.
function captureRoutes(towers, player) {
  const routes = [];
  const opp = other(player);
  const jumped = [];
  // Extend `path` from `from`, where the capturing tower `t` now stands
  // (its starting square left empty).
  function extend(from, t, path) {
    const king = isKing(topOf(t));
    let extended = false;
    for (let d = 0; d < 4; d++) {
      const sq = victimAt(towers, from, d, king, opp, jumped);
      if (sq < 0) continue;
      extended = true;
      const victim = towers[sq];
      towers[sq] = victim.slice(0, -1);
      jumped.push(sq);
      const grown = topOf(victim) + t;
      const lands = [];
      for (let l = STEP[sq][d]; l >= 0 && towers[l] === ""; l = king ? STEP[l][d] : -1) {
        lands.push(l);
      }
      // A king must land where it can capture again, if it can anywhere.
      const onward = lands.filter((l) => canCapture(towers, l, arrive(grown, l, player), player, jumped));
      for (const l of onward.length ? onward : lands) {
        path.push(l);
        extend(l, arrive(grown, l, player), path);
        path.pop();
      }
      jumped.pop();
      towers[sq] = victim;
    }
    if (!extended && path.length > 1) routes.push(path.slice());
  }
  for (let id = 0; id < N * N; id++) {
    const t = towers[id];
    if (t === "" || ownerOf(topOf(t)) !== player) continue;
    towers[id] = "";
    extend(id, t, [id]);
    towers[id] = t;
  }
  return routes;
}

function quietMoves(towers, player) {
  const out = [];
  for (let id = 0; id < N * N; id++) {
    const t = towers[id];
    if (t === "" || ownerOf(topOf(t)) !== player) continue;
    if (isKing(topOf(t))) {
      for (let d = 0; d < 4; d++) {
        for (let sq = STEP[id][d]; sq >= 0 && towers[sq] === ""; sq = STEP[sq][d]) out.push([id, sq]);
      }
    } else {
      for (const d of FORWARD[player]) {
        const sq = STEP[id][d];
        if (sq >= 0 && towers[sq] === "") out.push([id, sq]);
      }
    }
  }
  return out;
}

// The player's legal moves, cached on the state; s.capturing tells whether
// they are captures.
function movesFor(s) {
  if (!s.moves) {
    const caps = captureRoutes(s.towers, s.turn);
    s.capturing = caps.length > 0;
    s.moves = s.capturing ? caps : quietMoves(s.towers, s.turn);
  }
  return s.moves;
}

// The square between a and b (on one diagonal) holding a tower, or -1.
function between(towers, a, b) {
  const dc = Math.sign(colOf(b) - colOf(a)), dr = Math.sign(rowOf(b) - rowOf(a));
  for (let sq = at(colOf(a) + dc, rowOf(a) + dr); sq !== b; sq = at(colOf(sq) + dc, rowOf(sq) + dr)) {
    if (towers[sq] !== "") return sq;
  }
  return -1;
}

const positionKey = (s) => s.towers.join(",") + s.turn;

function applyPath(s, path) {
  const p = s.turn;
  const from = path[0];
  let t = s.towers[from];
  const wasMan = !isKing(topOf(t));
  s.towers[from] = "";
  const captured = [];
  let promotedAt = -1;   // index in path of the square where the man was crowned
  for (let i = 1; i < path.length; i++) {
    const sq = between(s.towers, path[i - 1], path[i]);
    if (sq >= 0) {
      const victim = s.towers[sq];
      s.towers[sq] = victim.slice(0, -1);
      t = topOf(victim) + t;
      captured.push(sq);
    }
    const crowned = arrive(t, path[i], p);
    if (crowned !== t) promotedAt = i;
    t = crowned;
  }
  const to = path[path.length - 1];
  s.towers[to] = t;
  s.last = path.slice();
  s.captured = captured;
  s.turn = other(p);
  s.moves = null;
  // A capture or crowning changes the composition and makes every earlier
  // position unrepeatable; so does any man's move.
  if (captured.length || promotedAt >= 0) s.quiet = 0;
  else s.quiet++;
  if (captured.length || wasMan) s.history = [];
  const key = positionKey(s);
  s.history.push(key);
  if (!movesFor(s).length) {
    s.winner = p;
    s.reason = s.towers.some((x) => x !== "" && ownerOf(topOf(x)) === s.turn) ? "blocked" : "captured";
  } else if (s.quiet >= QUIET_LIMIT) {
    s.winner = 0; s.reason = "quiet";
  } else if (s.history.filter((k) => k === key).length >= 3) {
    s.winner = 0; s.reason = "repeated";
  }
  return { captured, promotedAt };
}

// Counts for a player: the towers they own, the kings on top of them, and
// the opposing checkers held in them.
function tally(towers, player) {
  let towersOwned = 0, kings = 0, prisoners = 0;
  for (const t of towers) {
    if (t === "" || ownerOf(topOf(t)) !== player) continue;
    towersOwned++;
    if (isKing(topOf(t))) kings++;
    for (const c of t) if (ownerOf(c) !== player) prisoners++;
  }
  return { towers: towersOwned, kings, prisoners };
}

// Alpha-beta evaluation: the top checker of each tower is in play (a king
// worth three men), and each of the owner's checkers under it is a reserve
// that takes over when the top is captured.
function towerValue(t, id, player) {
  const top = topOf(t);
  if (ownerOf(top) !== player) return 0;
  const advance = player === WHITE ? rowOf(id) : N - 1 - rowOf(id);
  let v = isKing(top) ? 300 : 100 + 4 * advance;
  for (let i = 0; i < t.length - 1; i++) v += ownerOf(t[i]) === player ? 45 : 10;
  return v;
}

function evaluate(s, player) {
  let v = 0;
  s.towers.forEach((t, id) => {
    if (t !== "") v += towerValue(t, id, player) - towerValue(t, id, other(player));
  });
  return v;
}

// Towers are drawn as piles of bars on a square shaded for the player on top,
// as Broadcast draws its stacks (common/stacks.js), every checker shown. A
// king's bar has three gold dots along it, and a square topped by a king an inset gold
// outline (positionMarkers).
const GOLD = "#d4a017";
const piles = stackDrawer({ scale: 0.87, shades: { [WHITE]: STACK_SHADES[2], [BLACK]: STACK_SHADES[1] } });
function towerPieces(towers) {
  let id = -1, i = 0;   // the bars come bottom to top, tower by tower
  return piles.piecesOf(towers.map((t) => [...t].map(ownerOf)), "shaded").flatMap((p) => {
    if (!p.bar) return [p];
    if (p.id !== id) { id = p.id; i = 0; }
    if (!isKing(towers[id][i++])) return [p];
    // Three gold dots along the bar, a quarter of its width apart.
    const { width, height, x = 0, y } = p.bar;
    const d = Math.max(0.03, Math.min(0.065, height * 0.7));
    const dots = [-1, 0, 1].map((k) => ({
      id, player: null, fill: GOLD, edge: GOLD, stroke: 0.001, shadow: false,
      bar: { width: d, height: d, x: x + (k * width) / 4, y },
    }));
    return [p, ...dots];
  });
}
const CAPTURED = "rgba(210, 69, 59, 0.5)";   // a red tint over a captured tower's square

const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

const game = {
  id: "bashni",
  title: "Bashni",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes,
  schemesInText: true,

  createBoard: cachedBoards(() => "8", () => squareBoard({ cols: N, look: "lichess" })),

  initialState(board) {
    const towers = new Array(N * N).fill("");
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < N; col++) {
        if ((col + row) % 2) continue;
        towers[at(col, row)] = MAN[WHITE];
        towers[at(N - 1 - col, N - 1 - row)] = MAN[BLACK];
      }
    }
    const s = {
      board,
      towers,
      turn: WHITE,
      quiet: 0,         // plies since a capture or crowning
      history: [],      // position keys since the last capture or man's move
      moves: null,      // cached legal moves for the player to move
      capturing: false, // whether they are captures
      last: null,       // the last move's path
      captured: [],     // squares of the towers it jumped
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.history.push(positionKey(s));
    return s;
  },

  clone(s) {
    return { ...s, towers: s.towers.slice(), history: s.history.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.winner === null ? movesFor(s) : [];
  },

  applyMove(s, move) {
    return applyPath(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    return towerPieces(s.towers);
  },

  // A tower with a king on top: an inset gold outline round its square.
  positionMarkers(s) {
    const out = [];
    s.towers.forEach((t, id) => { if (t !== "" && isKing(topOf(t))) out.push({ id, kind: "square", color: GOLD, scale: 0.84 }); });
    return out;
  },

  markers(s) {
    const out = game.positionMarkers(s);
    if (s.last) for (const id of s.last) out.push({ id, kind: "tint" });
    for (const id of s.captured) out.push({ id, kind: "tint", color: CAPTURED });
    return out;
  },

  // "c3–d4" for a step or slide, "c3×e5×c7" for captures, with "=K" after
  // the square where a man is crowned.
  moveText(s, move, info) {
    if (!info) info = applyPath(game.clone(s), move);
    const name = (id) => s.board.cells[id].tags.name;
    const sep = info.captured.length ? "×" : "–";
    return move.map((id, i) => name(id) + (i === info.promotedAt ? "=K" : "")).join(sep);
  },

  turnHint(s) {
    movesFor(s);
    const name = PLAYERS[s.turn].name;
    return s.capturing ? `${name} must capture.` : `${name} to move.`;
  },

  scoreSummary(s, player) {
    const { towers, kings, prisoners } = tally(s.towers, player);
    const parts = [plural(towers, "tower")];
    if (kings) parts.push(plural(kings, "king"));
    if (prisoners) parts.push(`${prisoners} captured`);
    return { sub: parts.join(", "), title: `${PLAYERS[player].name} crowns on rank ${farRow(player) + 1}` };
  },

  outcomeLines(s) {
    const loser = s.winner ? PLAYERS[other(s.winner)].name : null;
    switch (s.reason) {
      case "captured": return [`${loser} has no towers left.`];
      case "blocked": return [`${loser} has no legal move.`];
      case "quiet": return ["15 moves each without a capture or crowning."];
      case "repeated": return ["The same position came up a third time."];
    }
    return [];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s) => (movesFor(s), s.capturing),
    order(s, move) {
      const to = move[move.length - 1];
      const t = s.towers[move[0]];
      return move.length * 10 + (!isKing(topOf(t)) && rowOf(to) === farRow(s.turn) ? 50 : 0);
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, QUIET_LIMIT, captureRoutes, positionKey, evaluate };
