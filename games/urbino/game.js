// Urbino: Dieter Stein's game of building districts. Pure: no DOM.
//
// 9x9 board. Each side has 18 houses, 6 palaces and 3 towers; two neutral
// architects stand on the board. Black places the first architect ([cell]),
// White the second, and then Black either builds or lets White build first
// ("yield"). The first building is erected without moving an architect.
//
// A turn after that is one or two plies: optionally reposition an architect
// ([from, to], onto any empty square, provided a building can then be
// erected), then erect a building ([slot, cell], slot a hand slot naming
// the type). A building goes on an empty square that both architects see
// along a row, column or diagonal (buildings and the other architect block
// sight), provided (1) no two palaces and no two towers are orthogonally
// adjacent, and (2) each district (orthogonally connected buildings) still
// holds at most one block (connected buildings of one color) per player.
// A player who cannot build passes ("pass"); two passes in a row end the
// game.
//
// Scoring: in each district with both colors, the block of higher value
// (house 1, palace 2, tower 3) scores its value; a tie goes to more towers,
// then palaces, then houses, else neither. With the monuments option, a
// block's best monument (three in a line: house-house-house, palace-house-
// palace, tower-palace-tower) counts twice, and the better monument breaks
// a tie first. The higher total wins; a tie goes to the more valuable
// buildings that scored (towers, palaces, houses), else it is a draw.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const BLACK = 1, WHITE = 2;
const N = 9, SIZE = N * N;
const HOUSE = 1, PALACE = 2, TOWER = 3;
const TYPE_NAMES = ["", "house", "palace", "tower"];
const SUPPLY = [0, 18, 6, 3];
const YIELD = "yield", PASS = "pass";

const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

// A square holds 0 (empty) or a building: (owner - 1) * 3 + type.
const code = (p, t) => (p - 1) * 3 + t;
const ownerOf = (v) => (v > 3 ? WHITE : BLACK);
const typeOf = (v) => ((v - 1) % 3) + 1;

// Hand slots, the ids after the board's: one per player and type.
const slot = (p, t) => SIZE + (p - 1) * 3 + (t - 1);
const slotPlayer = (id) => (id - SIZE < 3 ? BLACK : WHITE);
const slotType = (id) => ((id - SIZE) % 3) + 1;

const at = (col, row) => row * N + col;

// RAYS[id][d]: the squares from `id` outward in king direction d.
// ORTH[id]: its orthogonal neighbors.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const RAYS = [], ORTH = [];
for (let id = 0; id < SIZE; id++) {
  const c = id % N, r = Math.floor(id / N);
  RAYS.push(DIRS.map(([dc, dr]) => {
    const out = [];
    for (let k = 1; c + k * dc >= 0 && c + k * dc < N && r + k * dr >= 0 && r + k * dr < N; k++) out.push(at(c + k * dc, r + k * dr));
    return out;
  }));
  ORTH.push([[1, 0], [0, 1], [-1, 0], [0, -1]]
    .filter(([dc, dr]) => c + dc >= 0 && c + dc < N && r + dr >= 0 && r + dr < N)
    .map(([dc, dr]) => at(c + dc, r + dr)));
}

// The building lots: empty squares both architects `a` and `b` see. Sight
// stops at buildings and at the other architect.
const seen = new Int32Array(SIZE);
let stamp = 0;
function lots(cells, a, b) {
  stamp++;
  const out = [];
  for (const ray of RAYS[a]) {
    for (const id of ray) {
      if (cells[id] || id === b) break;
      seen[id] = stamp;
    }
  }
  for (const ray of RAYS[b]) {
    for (const id of ray) {
      if (cells[id] || id === a) break;
      if (seen[id] === stamp) out.push(id);
    }
  }
  return out;
}

// Districts: label[id] (-1 for no building) and, per label, a bit for each
// color present (1 Black, 2 White).
function districts(cells) {
  const label = new Int16Array(SIZE).fill(-1), colors = [];
  const stack = [];
  for (let id = 0; id < SIZE; id++) {
    if (!cells[id] || label[id] >= 0) continue;
    const k = colors.length;
    let mask = 0;
    label[id] = k;
    stack.push(id);
    while (stack.length) {
      const x = stack.pop();
      mask |= ownerOf(cells[x]);
      for (const y of ORTH[x]) {
        if (cells[y] && label[y] < 0) { label[y] = k; stack.push(y); }
      }
    }
    colors.push(mask);
  }
  return { label, colors };
}

// Whether a building of `p` on empty square `id` keeps every district to
// at most one block per player: each district it joins that holds `p`'s
// buildings must touch it through one of them, and at most one of the
// districts it joins may hold the opponent's.
function districtOk(cells, d, id, p) {
  let n = 0;
  const labels = districtOk.labels, touched = districtOk.touched;
  for (const y of ORTH[id]) {
    const v = cells[y];
    if (!v) continue;
    const k = d.label[y];
    let i = 0;
    while (i < n && labels[i] !== k) i++;
    if (i === n) { labels[n] = k; touched[n] = false; n++; }
    if (ownerOf(v) === p) touched[i] = true;
  }
  let enemy = 0;
  for (let i = 0; i < n; i++) {
    const colors = d.colors[labels[i]];
    if (colors & (3 - p) && ++enemy > 1) return false;
    if (colors & p && !touched[i]) return false;
  }
  return true;
}
districtOk.labels = new Int32Array(4);
districtOk.touched = [false, false, false, false];

// Whether a palace or tower may go on `id`: no orthogonal neighbor of the
// same type, of either color.
function typeOk(cells, id, t) {
  if (t === HOUSE) return true;
  for (const y of ORTH[id]) if (cells[y] && typeOf(cells[y]) === t) return false;
  return true;
}

// The builds [slot, cell] open to `p` with the architects on `a` and `b`.
function builds(s, d, p, a, b, out = []) {
  const supply = s.supply[p];
  for (const id of lots(s.cells, a, b)) {
    if (!districtOk(s.cells, d, id, p)) continue;
    for (let t = HOUSE; t <= TOWER; t++) {
      if (supply[t] && typeOk(s.cells, id, t)) out.push([slot(p, t), id]);
    }
  }
  return out;
}

function canBuild(s, d, p, a, b) {
  const supply = s.supply[p];
  if (!supply[HOUSE] && !supply[PALACE] && !supply[TOWER]) return false;
  for (const id of lots(s.cells, a, b)) {
    if (!districtOk(s.cells, d, id, p)) continue;
    for (let t = HOUSE; t <= TOWER; t++) if (supply[t] && typeOk(s.cells, id, t)) return true;
  }
  return false;
}

// The repositions [from, to] after which `p` can build.
function repositions(s, d, p, out = []) {
  const [a, b] = s.arch;
  for (let id = 0; id < SIZE; id++) {
    if (s.cells[id] || id === a || id === b) continue;
    if (canBuild(s, d, p, id, b)) out.push([a, id]);
    if (canBuild(s, d, p, a, id)) out.push([b, id]);
  }
  return out;
}

function generateMoves(s) {
  if (s.over) return [];
  const p = s.turn;
  if (s.arch[1] < 0) {
    const out = [];
    for (let id = 0; id < SIZE; id++) if (id !== s.arch[0]) out.push([id]);
    return out;
  }
  const d = districts(s.cells);
  const [a, b] = s.arch;
  const out = builds(s, d, p, a, b);
  if (s.step === 0 && !s.first) repositions(s, d, p, out);
  if (s.first && p === BLACK && !s.yielded) out.push(YIELD);
  return out.length ? out : [PASS];
}

// ---- scoring ----

// The value of the best monument in a block (its cells in `inBlock`): three
// of its buildings in an orthogonal line, as house-house-house (3),
// palace-house-palace (5) or tower-palace-tower (8). Scored, it counts
// twice, so this is the bonus.
const MONUMENTS = { "111": 3, "212": 5, "323": 8 };
function bestMonument(cells, block) {
  const inBlock = new Set(block);
  let best = 0;
  for (const id of block) {
    const c = id % N, r = Math.floor(id / N);
    for (const [ok, step] of [[c + 2 < N, 1], [r + 2 < N, N]]) {
      if (!ok || !inBlock.has(id + step) || !inBlock.has(id + 2 * step)) continue;
      const key = `${typeOf(cells[id])}${typeOf(cells[id + step])}${typeOf(cells[id + 2 * step])}`;
      best = Math.max(best, MONUMENTS[key] || 0);
    }
  }
  return best;
}

// The position's scoring: points per player, and per player the towers,
// palaces and houses of the blocks that scored (for the final tie-break),
// and per two-color district its blocks' values and the winner (0: tie).
function scoring(s) {
  const d = districts(s.cells);
  const blocks = d.colors.map(() => ({ [BLACK]: [], [WHITE]: [] }));
  for (let id = 0; id < SIZE; id++) if (s.cells[id]) blocks[d.label[id]][ownerOf(s.cells[id])].push(id);
  const points = [0, 0, 0];
  const scored = [null, [0, 0, 0, 0], [0, 0, 0, 0]];   // per player, counts by type
  const results = [];
  for (let k = 0; k < d.colors.length; k++) {
    if (d.colors[k] !== 3) continue;
    const info = {};
    for (const p of [BLACK, WHITE]) {
      const counts = [0, 0, 0, 0];
      for (const id of blocks[k][p]) counts[typeOf(s.cells[id])]++;
      const base = counts[HOUSE] + 2 * counts[PALACE] + 3 * counts[TOWER];
      const monument = s.monuments ? bestMonument(s.cells, blocks[k][p]) : 0;
      info[p] = { counts, monument, value: base + monument };
    }
    const b = info[BLACK], w = info[WHITE];
    let winner = Math.sign(b.value - w.value);
    if (!winner) winner = Math.sign(b.monument - w.monument);
    for (const t of [TOWER, PALACE, HOUSE]) if (!winner) winner = Math.sign(b.counts[t] - w.counts[t]);
    winner = winner > 0 ? BLACK : winner < 0 ? WHITE : 0;
    if (winner) {
      points[winner] += info[winner].value;
      for (const t of [HOUSE, PALACE, TOWER]) scored[winner][t] += info[winner].counts[t];
    }
    results.push({ black: b.value, white: w.value, winner });
  }
  return { points, scored, results };
}

// The winner of a finished game: more points, else more scored towers,
// palaces, houses; 0 for a draw.
function finalWinner(sc) {
  let w = Math.sign(sc.points[BLACK] - sc.points[WHITE]);
  for (const t of [TOWER, PALACE, HOUSE]) if (!w) w = Math.sign(sc.scored[BLACK][t] - sc.scored[WHITE][t]);
  return w > 0 ? BLACK : w < 0 ? WHITE : 0;
}

// ---- playing moves ----

// The legal moves of positions, once generated (play clears them).
const MOVES = new WeakMap();

function play(s, move) {
  MOVES.delete(s);
  const p = s.turn;
  if (move === PASS) {
    s.passes++;
    s.first = false;
    s.turn = other(p);
    s.step = 0;
    s.last = null;
    if (s.passes >= 2) {
      s.over = true;
      s.winner = finalWinner(scoring(s));
    }
    return {};
  }
  if (move === YIELD) {
    s.yielded = true;
    s.turn = WHITE;
    s.last = null;
    return {};
  }
  if (move.length === 1) {
    const k = s.arch[0] < 0 ? 0 : 1;
    s.arch[k] = move[0];
    s.turn = other(p);
    if (k === 1) s.first = true;
    s.last = { built: -1, from: -1, to: move[0] };
    return {};
  }
  const [x, y] = move;
  if (x < SIZE) {
    s.arch[s.arch[0] === x ? 0 : 1] = y;
    s.step = 1;
    s.last = { built: -1, from: x, to: y };
    return {};
  }
  const t = slotType(x);
  s.cells[y] = code(p, t);
  s.supply[p][t]--;
  s.passes = 0;
  s.first = false;
  s.last = s.step === 1 ? { ...s.last, built: y } : { built: y, from: -1, to: -1 };
  s.step = 0;
  s.turn = other(p);
  return {};
}

// A random playout, on `s` itself: each turn keeps the architects or tries random
// repositions, builds at random among the builds found, and passes only
// when an exhaustive search finds nothing.
function playout(s, rng) {
  const tmp = [];
  while (!s.over) {
    const p = s.turn;
    if (s.arch[1] < 0 || s.first) {
      const moves = generateMoves(s);
      const pick = moves.filter((m) => m !== YIELD);
      play(s, pick.length ? pick[Math.floor(rng() * pick.length)] : moves[0]);
      continue;
    }
    const d = districts(s.cells);
    let [a, b] = s.arch;
    tmp.length = 0;
    if (s.step === 0) {
      const keep = rng() < 0.4;
      if (keep) builds(s, d, p, a, b, tmp);
      for (let tries = 0; !tmp.length && tries < 12; tries++) {
        const id = Math.floor(rng() * SIZE);
        if (s.cells[id] || id === a || id === b) continue;
        const moveA = rng() < 0.5;
        const [na, nb] = moveA ? [id, b] : [a, id];
        builds(s, d, p, na, nb, tmp);
        if (tmp.length) { play(s, [moveA ? a : b, id]); a = na; b = nb; }
      }
      if (!tmp.length && !keep) builds(s, d, p, a, b, tmp);
    } else {
      builds(s, d, p, a, b, tmp);
    }
    if (tmp.length) {
      play(s, tmp[Math.floor(rng() * tmp.length)]);
      continue;
    }
    const moves = generateMoves(s);
    play(s, moves[Math.floor(rng() * moves.length)]);
  }
  return s.winner;
}

// ---- drawing ----

// Buildings as front-on pictograms a cell wide (100 units), as in the
// rules: a low house, a palace with a pitched roof, and a tall tower,
// which rises over the cell above (TOWER_RISE of a cell). Hand slots show
// each in a square (HAND_IMAGES), all scaled alike so that the tower fits.
const INK = { [BLACK]: "#9b9ea6", [WHITE]: "#3a2f2f" };
const FILL = { [BLACK]: "#2a2c33", [WHITE]: "#fbfbf8" };
const TOWER_RISE = 0.3;
function buildingSvg(p, t, viewBox) {
  let body;
  if (t === HOUSE) {
    body = `<path d="M12 56H88V82H12Z"/><path d="M16 42H84L88 56H12Z"/>`;
  } else {
    const top = t === PALACE ? 48 : 10, peak = top - 22;
    body = `<path d="M14 ${top}L50 ${peak}L86 ${top}V88H14Z"/>` +
      `<path d="M14 ${top}L50 ${peak}L86 ${top}L84 ${top - 8}L50 ${peak - 9}L16 ${top - 8}Z"/>`;
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">` +
    `<g fill="${FILL[p]}" stroke="${INK[p]}" stroke-width="4.5" stroke-linejoin="round">${body}</g></svg>`);
}
// On the board a tower's image is centered on its cell, so it reaches as
// far below the cell as above it.
const rise = 100 * TOWER_RISE;
const IMAGES = [null], HAND_IMAGES = [null];
for (const p of [BLACK, WHITE]) {
  for (let t = HOUSE; t <= TOWER; t++) {
    IMAGES[code(p, t)] = buildingSvg(p, t, t === TOWER ? `0 ${-rise} 100 ${100 + 2 * rise}` : "0 0 100 100");
    HAND_IMAGES[code(p, t)] = buildingSvg(p, t, `${-rise / 2} ${-rise} ${100 + rise} ${100 + rise}`);
  }
}

// The architect: a red figure, a short cap over a waist and a taller
// flared base, as in the rules.
const ARCHITECT = svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
  `<path d="M34 14H66L56 38L74 86H26L44 38Z" fill="#f20d0d" stroke="#46302e" stroke-width="5" stroke-linejoin="round"/></svg>`);

const LOT = "#4a3a3a";

const name = (s, id) => s.board.cells[id].tags.name;

const game = {
  id: "urbino",
  title: "Urbino",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    monuments: {
      label: "Monuments",
      choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }],
      default: "off",
    },
  },
  colorSchemes: {
    stone: { name: "Stone", cellFill: () => "#e4e4e2" },
  },
  schemesInText: false,
  moveLabels: { [YIELD]: "White builds first", [PASS]: "Pass" },

  createBoard: cachedBoards(() => "9", () => squareBoard({ cols: N, rows: N })),

  initialState(board, opts = {}) {
    return {
      board,
      cells: new Uint8Array(SIZE),
      arch: [-1, -1],
      supply: [null, SUPPLY.slice(), SUPPLY.slice()],
      turn: BLACK,
      step: 0,          // 1 after repositioning an architect, before building
      first: false,     // the first building is still to come
      yielded: false,   // Black let White build first
      passes: 0,        // passes in a row
      monuments: opts.monuments === "on",
      last: null,       // { built, from, to } of the last turn, -1 for none
      over: false,
      winner: null,
    };
  },

  clone(s) {
    return {
      ...s, cells: s.cells.slice(), arch: s.arch.slice(),
      supply: [null, s.supply[1].slice(), s.supply[2].slice()],
    };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    let moves = MOVES.get(s);
    if (!moves) MOVES.set(s, moves = generateMoves(s));
    return moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  playout,

  moveText(before, move) {
    if (typeof move === "string") return null;
    if (move.length === 1) return `Architect ${name(before, move[0])}`;
    if (move[0] < SIZE) return `${name(before, move[0])}–${name(before, move[1])}`;
    const t = TYPE_NAMES[slotType(move[0])];
    return `${t[0].toUpperCase()}${t.slice(1)} ${name(before, move[1])}`;
  },

  turnHint(s) {
    const who = PLAYERS[s.turn].name;
    if (s.arch[0] < 0) return `${who}: place the first architect.`;
    if (s.arch[1] < 0) return `${who}: place the second architect.`;
    if (game.legalMoves(s)[0] === PASS) return `${who} cannot build and must pass.`;
    if (s.first && s.turn === BLACK && !s.yielded) return `${who}: build, or let White build first.`;
    if (s.step === 1 || s.first) return `${who}: build.`;
    return `${who}: move an architect, or build.`;
  },

  // Top row first, so that a tower is drawn over the cell above it.
  piecesOf(s) {
    const out = [];
    for (let row = N - 1; row >= 0; row--) {
      for (let id = row * N; id < (row + 1) * N; id++) {
        const v = s.cells[id];
        if (v) out.push({ id, player: ownerOf(v), image: IMAGES[v], ...(typeOf(v) === TOWER ? { imageSize: [1, 1 + 2 * TOWER_RISE] } : {}) });
        else if (s.arch.includes(id)) out.push({ id, player: null, fill: "none", image: ARCHITECT });
      }
    }
    return out;
  },

  // The last turn's squares tinted (the building, and an architect's move),
  // and the current building lots marked with small squares.
  markers(s) {
    const out = [];
    if (s.last) for (const id of [s.last.from, s.last.to, s.last.built]) if (id >= 0) out.push({ id, kind: "tint" });
    if (!s.over && s.arch[1] >= 0) {
      for (const id of lots(s.cells, s.arch[0], s.arch[1])) out.push({ id, kind: "square", scale: 0.15, color: LOT });
    }
    return out;
  },

  hands(s) {
    return [BLACK, WHITE].map((p) => ({
      player: p,
      side: p === BLACK ? "top" : "bottom",
      slots: [HOUSE, PALACE, TOWER].map((t) => ({
        id: slot(p, t), image: HAND_IMAGES[code(p, t)], name: `${PLAYERS[p].name} ${TYPE_NAMES[t]}`, count: s.supply[p][t],
      })),
    }));
  },

  scoreSummary(s, p) {
    const sc = scoring(s);
    return { main: sc.points[p], sub: PLAYERS[p].name, title: `${PLAYERS[p].name}'s points in the districts won so far` };
  },

  outcomeLines(s) {
    const sc = scoring(s);
    const b = sc.points[BLACK], w = sc.points[WHITE];
    const lines = [`Black ${b}, White ${w}.`];
    if (b === w && s.winner) lines.push(`${PLAYERS[s.winner].name} scored more valuable buildings.`);
    return lines;
  },
};

export default game;

// For tests.
export const internals = {
  BLACK, WHITE, HOUSE, PALACE, TOWER, SIZE, YIELD, PASS, code, slot, lots, districts, districtOk, typeOk,
  scoring, finalWinner, bestMonument, generateMoves,
};
