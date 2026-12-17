// Tak: James Ernest and Patrick Rothfuss's 2016 game of roads, as the
// adapted rulebook (V2) gives it, with 7x7 and a komi as PlayTak offers
// them. Pure: no DOM.
//
// An n x n board (3 to 8). Each player has a supply of stones and
// capstones by board size. White moves first, but on the first turn each
// player places a flat stone of the opponent's on an empty square.
// Afterwards, on your turn, either
//   place ([square] a flat stone; [slot, square] a standing stone or the
//     capstone, from a hand slot) on an empty square, or
//   move a stack you control (your piece on top): take up to n pieces off
//     its top and carry them in a straight line, dropping at least one off
//     the bottom on each square along the way. Standing stones and
//     capstones cannot be covered, except that a capstone moving alone on
//     the last step flattens a standing stone.
// A stack move is entered as on PlayTak: the stack is lifted, up to n
// pieces, and each click drops its bottom piece, back on the stack's own
// square first for pieces left behind. So it is written [from, then one
// square per piece lifted, in order]: from a stack of three on a 5x5
// board, [a, a, b, c] leaves one piece on a, drops one on b and one on c.
// You win by making a road, an orthogonally connected line of your flat
// stones and capstones (on top) joining opposite edges; if a move makes
// roads for both players, the mover wins. When either player has placed
// all their pieces, or the board is full, the player with more flat stones
// on top wins, Black's count adding the komi (a tie is a draw).

import { squareBoard } from "../../common/board/square.js";
import { extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { stackImage, pieceImage, STACK_H } from "../../common/pieces/slabs.js";

const WHITE = 1, BLACK = 2;
const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;

// Each player's pieces by board size.
const SUPPLY = {
  3: { stones: 10, caps: 0 },
  4: { stones: 15, caps: 0 },
  5: { stones: 21, caps: 1 },
  6: { stones: 30, caps: 1 },
  7: { stones: 40, caps: 2 },
  8: { stones: 50, caps: 2 },
};
const SIZES = Object.keys(SUPPLY).map(Number);

// What tops a square: nothing, or a flat stone, a standing stone or a
// capstone (the pieces under the top are always flat).
const EMPTY = 0, FLAT = 1, WALL = 2, CAP = 3;
const KIND_NAME = [null, "flat", "wall", "cap"];

// The four directions, as steps of (col, row), with their PTN symbols.
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const DIR_SYMBOL = ["+", "-", ">", "<"];

// Parchment, as Murus Gallicus, and terracotta with the dark theme.
const colorSchemes = {
  parchment: {
    name: "Parchment", cellFill: () => "#f1ebcf", road: "#c0392b", carry: "#e0a800",
    dark: { cellFill: () => "#7a5848", road: "#ff7a5c" },
  },
};

// Per board size: the squares along each direction from each square.
const geometries = new Map();
function geometry(n) {
  if (!geometries.has(n)) {
    const size = n * n, rays = [];
    for (let id = 0; id < size; id++) {
      const c = id % n, r = Math.floor(id / n);
      rays.push(DIRS.map(([dc, dr]) => {
        const out = [];
        for (let k = 1; ; k++) {
          const cc = c + k * dc, rr = r + k * dr;
          if (cc < 0 || cc >= n || rr < 0 || rr >= n) break;
          out.push(rr * n + cc);
        }
        return out;
      }));
    }
    const neighbours = [];
    for (let id = 0; id < size; id++) neighbours.push(rays[id].filter((ray) => ray.length).map((ray) => ray[0]));
    geometries.set(n, { n, size, rays, neighbours });
  }
  return geometries.get(n);
}

// Hand slots: per player, flat (shown, but placed by tapping a square),
// standing stone and capstone.
const slotOf = (s, player, kind) => s.size + 3 * (player - 1) + (kind - 1);
const slotKind = (s, id) => ((id - s.size) % 3) + 1;

const ownerAt = (s, id) => (s.top[id] ? s.stacks[id].charCodeAt(s.stacks[id].length - 1) - 48 : 0);
const isRoad = (s, id, p) => (s.top[id] === FLAT || s.top[id] === CAP) && ownerAt(s, id) === p;

// A road of `player`: the squares of a shortest one, or null.
function findRoad(s, player) {
  const { n, size, neighbours } = geometry(s.n);
  for (const [start, goal] of [[(id) => id % n === 0, (id) => id % n === n - 1], [(id) => id < n, (id) => id >= size - n]]) {
    const parent = new Int16Array(size).fill(-2);
    const queue = [];
    for (let id = 0; id < size; id++) if (start(id) && isRoad(s, id, player)) { parent[id] = -1; queue.push(id); }
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (goal(id)) {
        const path = [];
        for (let at = id; at >= 0; at = parent[at]) path.push(at);
        return path;
      }
      for (const nb of neighbours[id]) {
        if (parent[nb] === -2 && isRoad(s, nb, player)) { parent[nb] = id; queue.push(nb); }
      }
    }
  }
  return null;
}

function flatCount(s, player) {
  let count = 0;
  for (let id = 0; id < s.size; id++) if (s.top[id] === FLAT && ownerAt(s, id) === player) count++;
  return count;
}

const opening = (s) => s.ply < 2;
const piecesLeft = (s, p) => s.stones[p] + s.caps[p];

// The legal moves of the player to move.
function generateMoves(s) {
  const p = s.turn, out = [];
  const { n, size, rays } = geometry(s.n);
  for (let id = 0; id < size; id++) if (!s.top[id]) out.push([id]);
  if (opening(s)) return out;
  if (s.stones[p]) for (let id = 0; id < size; id++) if (!s.top[id]) out.push([slotOf(s, p, WALL), id]);
  if (s.caps[p]) for (let id = 0; id < size; id++) if (!s.top[id]) out.push([slotOf(s, p, CAP), id]);
  for (let from = 0; from < size; from++) {
    if (!s.top[from] || ownerAt(s, from) !== p) continue;
    const most = Math.min(n, s.stacks[from].length), capTop = s.top[from] === CAP;
    for (const ray of rays[from]) {
      if (!ray.length) continue;
      for (let k = 1; k <= most; k++) {
        const prefix = Array(most - k + 1).fill(from);
        // Drop the `left` pieces still carried, from square ray[j] on.
        const spread = (j, left, drops) => {
          const to = ray[j];
          if (to === undefined) return;
          const t = s.top[to];
          if (t === CAP) return;
          if (t === WALL) {
            if (left === 1 && capTop) out.push([...prefix, ...drops, to]);
            return;
          }
          for (let d = 1; d <= left; d++) {
            const next = drops.concat(Array(d).fill(to));
            if (d === left) out.push([...prefix, ...next]);
            else spread(j + 1, left - d, next);
          }
        };
        spread(0, k, []);
      }
    }
  }
  return out;
}

// The parts of a cell move: a placement { place: kind, at, owner }, or a
// stack move { from, k, drops }.
function parse(s, move) {
  if (move.length === 1) return { place: FLAT, at: move[0] };
  if (move[0] >= s.size) return { place: slotKind(s, move[0]), at: move[1] };
  const from = move[0];
  let j = 1;
  while (move[j] === from) j++;
  return { from, k: move.length - j, drops: move.slice(j) };
}

// After a move: end the game, or list the next player's moves.
function settle(s, mover) {
  const mine = findRoad(s, mover);
  const theirs = mine ? null : findRoad(s, other(mover));
  if (mine || theirs) {
    s.winner = mine ? mover : other(mover);
    s.reason = "road";
    s.road = mine || theirs;
  } else if (!piecesLeft(s, WHITE) || !piecesLeft(s, BLACK) || s.top.every((t) => t)) {
    const w = flatCount(s, WHITE), b = flatCount(s, BLACK) + s.komi;
    s.winner = w > b ? WHITE : b > w ? BLACK : 0;
    s.reason = s.top.every((t) => t) ? "full" : "supply";
  }
  s.moves = s.winner === null ? generateMoves(s) : [];
}

function play(s, move) {
  const p = s.turn, m = parse(s, move);
  let flattened = false;
  if (m.place) {
    const owner = opening(s) ? other(p) : p;
    if (m.place === CAP) s.caps[owner]--;
    else s.stones[owner]--;
    s.stacks[m.at] = String(owner);
    s.top[m.at] = m.place;
  } else {
    const { from, k, drops } = m;
    const stack = s.stacks[from], kind = s.top[from];
    const carried = stack.slice(stack.length - k);
    s.stacks[from] = stack.slice(0, stack.length - k);
    s.top[from] = s.stacks[from].length ? FLAT : EMPTY;
    drops.forEach((to, i) => {
      if (s.top[to] === WALL) flattened = true;
      s.stacks[to] += carried[i];
      s.top[to] = i === k - 1 ? kind : FLAT;
    });
  }
  s.ply++;
  s.last = move;
  s.turn = other(p);
  settle(s, p);
  return { flattened };
}

// ---- AI ----

// The squares in each row and column, for road potential.
const lineSets = new Map();
function linesOf(n) {
  if (!lineSets.has(n)) {
    const lines = [];
    for (let r = 0; r < n; r++) lines.push(Array.from({ length: n }, (_, c) => r * n + c));
    for (let c = 0; c < n; c++) lines.push(Array.from({ length: n }, (_, r) => r * n + c));
    lineSets.set(n, lines);
  }
  return lineSets.get(n);
}

// The evaluation, for `player`: flat stones on top (the flat count), the
// stones held under one's own pieces, how far each group of road pieces
// spans, and rows and columns filling with road pieces.
function evaluate(s, player) {
  const { n, size, neighbours } = geometry(s.n);
  let score = 0;
  const owner = new Uint8Array(size);
  for (let id = 0; id < size; id++) owner[id] = ownerAt(s, id);
  for (let id = 0; id < size; id++) {
    const t = s.top[id];
    if (!t) continue;
    const q = owner[id], sign = q === player ? 1 : -1;
    let v = t === FLAT ? 100 : t === CAP ? 70 : 45;
    const st = s.stacks[id];
    for (let i = 0; i < st.length - 1; i++) v += st.charCodeAt(i) - 48 === q ? 14 : 6;
    score += sign * v;
  }
  // Groups of road pieces, by their span across the board.
  const seen = new Uint8Array(size);
  const stack = [];
  for (let id = 0; id < size; id++) {
    if (seen[id] || !(s.top[id] === FLAT || s.top[id] === CAP)) continue;
    const q = owner[id];
    let c0 = n, c1 = -1, r0 = n, r1 = -1;
    seen[id] = 1;
    stack.push(id);
    while (stack.length) {
      const at = stack.pop(), c = at % n, r = (at / n) | 0;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
      for (const nb of neighbours[at]) {
        if (!seen[nb] && owner[nb] === q && (s.top[nb] === FLAT || s.top[nb] === CAP)) { seen[nb] = 1; stack.push(nb); }
      }
    }
    const span = Math.max(c1 - c0, r1 - r0) + 1;
    if (span > 1) {
      const f = span / n;
      score += (q === player ? 1 : -1) * Math.round(260 * f * f * f);
    }
  }
  // Rows and columns: road pieces count, unless the opponent blocks.
  for (const line of linesOf(n)) {
    const count = [0, 0, 0], block = [0, 0, 0];
    for (const id of line) {
      const t = s.top[id];
      if (!t) continue;
      const q = owner[id];
      if (t === WALL || t === CAP) block[q] = 1;
      if (t !== WALL) count[q]++;
    }
    for (const q of [WHITE, BLACK]) {
      const c = count[q] - count[other(q)];
      if (c <= 1) continue;
      const v = (block[other(q)] ? 3 : 8) * c * c;
      score += q === player ? v : -v;
    }
  }
  score += (player === BLACK ? 100 : -100) * s.komi;
  return score + (s.turn === player ? 40 : -40);
}

function positionKey(s) {
  let key = String.fromCharCode(48 + s.turn, opening(s) ? 49 : 48);
  for (let id = 0; id < s.size; id++) key += s.stacks[id] + s.top[id] + ",";
  return key;
}

function moveOrder(s, move) {
  if (move.length === 1) return 3;
  if (move[0] >= s.size) return slotKind(s, move[0]) === CAP ? 2 : 1;
  return move.length === 2 ? 2 : 1.5;
}

// ---- display ----

// The stacks as images, back rows first so front stacks overlap them.
function stackPieces(s, stacks, top) {
  const out = [];
  const n = s.n;
  for (let r = n - 1; r >= 0; r--) {
    for (let c = 0; c < n; c++) {
      const id = r * n + c;
      if (!top[id]) continue;
      const st = stacks[id];
      const owner = st.charCodeAt(st.length - 1) - 48;
      const piece = { id, player: owner, image: stackImage(st, KIND_NAME[top[id]]), imageSize: [1, STACK_H] };
      if (st.length > 1) piece.label = String(st.length);
      out.push(piece);
    }
  }
  return out;
}

const name = (s, id) => s.board.cells[id].tags.name;

// The direction of a stack move, as an index into DIRS.
function dirOf(s, from, to) {
  const n = s.n, dc = (to % n) - (from % n), dr = Math.floor(to / n) - Math.floor(from / n);
  return DIRS.findIndex(([c, r]) => c === Math.sign(dc) && r === Math.sign(dr));
}

const game = {
  id: "tak",
  title: "Tak",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,
  options: {
    size: { label: "Board size", choices: SIZES.map((n) => ({ value: n, label: `${n}×${n}` })), default: 5 },
    komi: { label: "Komi", choices: [0, 0.5, 1, 1.5, 2, 2.5, 3], default: 0, testDefault: true },
  },
  pieceLabels: "Stack heights",
  repeatCells: true,

  // Room above the board for the tall stacks of its far row.
  createBoard: cachedBoards((opts) => String(opts.size), (opts) => extendView(squareBoard({ cols: opts.size }), [[-0.5, -1.1]])),

  initialState(board, opts) {
    const n = opts.size, size = n * n, supply = SUPPLY[n];
    const s = {
      board, n, size,
      stacks: Array(size).fill(""),   // bottom to top, "1" white and "2" black
      top: new Uint8Array(size),       // EMPTY, FLAT, WALL or CAP
      stones: [0, supply.stones, supply.stones],
      caps: [0, supply.caps, supply.caps],
      turn: WHITE,
      ply: 0,
      moves: [],
      last: null,
      winner: null,   // null while on, 0 drawn, else the winner
      reason: null,   // "road", "full" or "supply"
      road: null,     // the winning road's squares
      komi: opts.komi,   // added to Black's flat count
    };
    s.moves = generateMoves(s);
    return s;
  },

  clone(s) {
    return { ...s, stacks: s.stacks.slice(), top: s.top.slice(), stones: s.stones.slice(), caps: s.caps.slice() };
  },

  toMove: (s) => s.turn,
  legalMoves: (s) => s.moves,
  applyMove: play,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  // Portable Tak Notation: "c3", "Sc3", "Cc3" for placements; "3c3>12"
  // for three pieces from c3 moved right, one dropped then two ("*" when
  // a capstone flattens a standing stone).
  moveText(s, move) {
    const m = parse(s, move);
    if (m.place) return ["", "", "S", "C"][m.place] + name(s, m.at);
    const counts = [];
    for (let i = 0; i < m.drops.length; i++) {
      if (i && m.drops[i] === m.drops[i - 1]) counts[counts.length - 1]++;
      else counts.push(1);
    }
    const last = m.drops[m.drops.length - 1];
    return (m.k > 1 ? m.k : "") + name(s, m.from) + DIR_SYMBOL[dirOf(s, m.from, m.drops[0])] +
      (counts.length > 1 ? counts.join("") : "") + (s.top[last] === WALL ? "*" : "");
  },

  hands(s) {
    return [WHITE, BLACK].map((player) => ({
      player,
      side: player === WHITE ? "bottom" : "top",
      slots: [
        { id: slotOf(s, player, FLAT), image: pieceImage(player, "flat"), name: "Stones (tap an empty square to place a flat stone)", count: s.stones[player] },
        { id: slotOf(s, player, WALL), image: pieceImage(player, "wall"), name: "Standing stone", count: s.stones[player] },
        ...(SUPPLY[s.n].caps ? [{ id: slotOf(s, player, CAP), image: pieceImage(player, "cap"), name: "Capstone", count: s.caps[player] }] : []),
      ],
    }));
  },

  piecesOf(s) {
    return stackPieces(s, s.stacks, s.top);
  },

  // A stack move in progress: the pieces lifted float, haloed, over the
  // square they reached, and those dropped so far lie where they fell.
  selectionPieces(s, selection, style, scheme) {
    if (selection[0] >= s.size || !s.top[selection[0]]) return null;
    // The pieces lifted, and those dropped so far (back on `from` first).
    const from = selection[0], dropped = selection.slice(1);
    const stacks = s.stacks.slice(), top = s.top.slice();
    const st = stacks[from], kind = top[from];
    const lifted = st.slice(st.length - Math.min(s.n, st.length));
    stacks[from] = st.slice(0, st.length - lifted.length);
    top[from] = stacks[from] ? FLAT : EMPTY;
    dropped.forEach((to, i) => { stacks[to] += lifted[i]; top[to] = FLAT; });
    const at = selection[selection.length - 1];
    const pieces = stackPieces(s, stacks, top);
    const below = stacks[at].length;
    const rest = lifted.slice(dropped.length);
    pieces.push({
      id: at, player: s.turn, imageSize: [1, STACK_H],
      image: stackImage(rest, KIND_NAME[kind], { lift: 40 + Math.min(below, 8) * 12, halo: (scheme || colorSchemes.parchment).carry }),
    });
    return pieces;
  },

  // The last move's squares tinted; a winning road traced.
  markers(s, move, info, style, scheme) {
    const out = [];
    if (s.last) {
      const m = parse(s, s.last);
      const ids = m.place ? [m.at] : [m.from, ...new Set(m.drops)];
      for (const id of ids) out.push({ id, kind: "tint" });
    }
    if (s.road) {
      const color = (scheme || colorSchemes.parchment).road;
      out.push({ id: s.road[0], kind: "path", ids: s.road, color, width: 0.12 });
    }
    return out;
  },

  turnHint(s) {
    if (opening(s)) return `${PLAYERS[s.turn].name}: place a ${PLAYERS[other(s.turn)].name.toLowerCase()} flat stone.`;
    return `${PLAYERS[s.turn].name} to move.`;
  },

  scoreSummary(s, player) {
    const f = flatCount(s, player);
    if (player === BLACK && s.komi) return { main: String(f + s.komi), sub: `flats + ${s.komi} komi`, title: "Flat stones on top, and the komi" };
    return { main: String(f), sub: f === 1 ? "flat" : "flats", title: "Flat stones on top" };
  },

  outcomeLines(s) {
    if (s.reason === "road") return [`${PLAYERS[s.winner].name} made a road.`];
    const w = flatCount(s, WHITE), b = flatCount(s, BLACK);
    const why = s.reason === "full" ? "The board is full."
      : `${PLAYERS[piecesLeft(s, WHITE) ? BLACK : WHITE].name} has placed every piece.`;
    return [why, `Flat stones: White ${w}, Black ${b}${s.komi ? ` + ${s.komi} komi` : ""}.`];
  },

  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: () => false,
    order: moveOrder,
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, FLAT, WALL, CAP, SUPPLY, slotOf, parse, findRoad, flatCount, generateMoves, evaluate };
