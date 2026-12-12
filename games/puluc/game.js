// Puluc (Bul, Boolik): the running-fight game of the Kekchi Maya of
// Guatemala, after R. C. Bell's rules as Damian Walker's Cyningstan
// leaflet gives them. Pure: no DOM.
//
// A row of eleven spaces, taller than wide: White's city (cell 0), the
// track (cells 1-9) and Black's city (cell 10). Cell 11 is a tray below
// them where the last throw's sticks lie; no move uses it. Each side starts with five pieces in its city
// and runs towards the other's. A turn is a throw of four sticks, each
// marked on one side (the number of marked sides, or 5 when all are
// blank; a chance ply "throw:<n>"), then one move [from, to]:
//   - a piece from your city onto the track, n spaces in, or
//   - a stack you top on the track, n spaces on; one that reaches or passes
//     the enemy city goes there (`to` is that city's cell).
// You may not land on a stack you top. Landing on a stack the enemy tops
// captures it: the moving stack goes on top, so the enemy pieces in it are
// captives and yours in it are freed, and the whole stack moves as one
// under its top piece. A stack reaching the enemy city goes home: your
// pieces in it return to your city and the enemy's are killed.
// You win when every enemy piece is killed or captive. Throws are 1-5 and
// the stack nearest the enemy city can always move, so there is always a
// move.

import { makeBoard } from "../../common/board/graph.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const WHITE = 1, BLACK = 2;
const PIECES = 5;
const TRACK = 9;
const SIZE = TRACK + 2;
const TRAY = SIZE;
const CELL_H = 1.6, TRAY_H = 1.3;
const HOME = { [WHITE]: 0, [BLACK]: SIZE - 1 };
const DIR = { [WHITE]: 1, [BLACK]: -1 };
const other = (p) => 3 - p;

const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };

// The throw: the number of marked sides of four sticks, 5 for none.
const THROW = "throw:";
const THROWS = [
  { move: THROW + 1, p: 4 / 16 },
  { move: THROW + 2, p: 6 / 16 },
  { move: THROW + 3, p: 4 / 16 },
  { move: THROW + 4, p: 1 / 16 },
  { move: THROW + 5, p: 1 / 16 },
];
const CUMULATIVE = [4, 10, 14, 15, 16];
const isThrow = (move) => typeof move === "string" && move.startsWith(THROW);

// Parchment, as Murus Gallicus, and terracotta with the dark theme; the
// cities darker than the track.
const colorSchemes = {
  parchment: {
    name: "Parchment",
    cellFill: (c) => (c.tags.tray ? "none" : c.tags.city ? "#d9cfa6" : "#f1ebcf"),
    ink: "#6b5a3a",
    dark: { cellFill: (c) => (c.tags.tray ? "none" : c.tags.city ? "#5e4234" : "#7a5848"), ink: "#2b1d16" },
  },
};

function buildBoard() {
  const cells = [];
  for (let i = 0; i < SIZE; i++) {
    const city = i === HOME[WHITE] ? WHITE : i === HOME[BLACK] ? BLACK : 0;
    const y = CELL_H / 2;
    cells.push({
      x: i, y: 0,
      poly: [[i - 0.5, -y], [i + 0.5, -y], [i + 0.5, y], [i - 0.5, y]],
      coord: { i },
      tags: { name: city ? `${PLAYERS[city].name}'s city` : String(i), ...(city ? { city } : {}) },
    });
  }
  const top = CELL_H / 2, bottom = top + TRAY_H;
  cells.push({
    x: (SIZE - 1) / 2, y: (top + bottom) / 2,
    poly: [[-0.5, top], [SIZE - 0.5, top], [SIZE - 0.5, bottom], [-0.5, bottom]],
    tags: { name: "sticks", tray: true, seamless: true },
  });
  return makeBoard(cells);
}

// A stack of coins as Murus Gallicus draws them, listed bottom to top by
// player, as an image a cell wide (100 units) and tall (160): each coin a
// top face over a rim, on a soft shadow; coins thin as the stack grows, to
// fit the cell.
const COIN_FACE = { [WHITE]: "#f2f2f0", [BLACK]: "#202329" };
const COIN_RIM = { [WHITE]: "#d9d4c4", [BLACK]: "#5c5a55" };
function coinStack(stack) {
  const n = stack.length;
  const rx = 38, ry = 21, h = Math.min(14, 100 / n), base = 80 + (n * h) / 2;
  let coins = "";
  for (let i = 0; i < n; i++) {
    const y = base - i * h;
    coins += `<path d="M${50 - rx} ${y - h}V${y}A${rx} ${ry} 0 0 0 ${50 + rx} ${y}V${y - h}" fill="${COIN_RIM[stack[i]]}"/>` +
      `<ellipse cx="50" cy="${y - h}" rx="${rx}" ry="${ry}" fill="${COIN_FACE[stack[i]]}"/>`;
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 160">` +
    `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.5"/></filter>` +
    `<ellipse cx="53" cy="${base + 4}" rx="${rx}" ry="${ry}" fill="#000" opacity="0.3" filter="url(#b)"/>` +
    `<g stroke="#0e0f13" stroke-width="${n > 7 ? 2 : 3}" stroke-linejoin="round">${coins}</g></svg>`);
}
const IMAGES = new Map();
function stackImage(stack) {
  const key = stack.join("");
  if (!IMAGES.has(key)) IMAGES.set(key, coinStack(stack));
  return IMAGES.get(key);
}

// The four sticks as they fell, as an image 7.5 cells by 1.1 (750 by 110
// units): each a wooden slat lying a little askew, scorched on its marked
// side, and the number thrown beside them.
const STICKS_SIZE = [7.5, 1.1];
const TILT = [-4, 3, -2, 5];
function sticksImage(marked, n) {
  let sticks = "";
  marked.forEach((m, i) => {
    const cx = 75 + i * 150, cy = 55;
    const grain = m
      ? [-40, -10, 20, 50].map((x) => `<path d="M${cx + x - 8} ${cy - 13}l16 13l-16 13" fill="none" stroke="#e0b878" stroke-width="4"/>`).join("")
      : `<path d="M${cx - 55} ${cy - 5}h70M${cx - 20} ${cy + 6}h65" stroke="#c49a5c" stroke-width="2.5"/>`;
    sticks += `<g transform="rotate(${TILT[i]} ${cx} ${cy})">` +
      `<rect x="${cx - 68}" y="${cy - 17}" width="136" height="34" rx="9" fill="${m ? "#6b4423" : "#ecd3a0"}"/>` + grain +
      `<rect x="${cx - 68}" y="${cy - 17}" width="136" height="34" rx="9" fill="none" stroke="#0e0f13" stroke-width="3"/></g>`;
  });
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 110">` +
    `<filter id="b" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="3"/></filter>` +
    `<g filter="url(#b)" opacity="0.3">${marked.map((_, i) => `<rect x="${12 + i * 150}" y="45" width="136" height="34" rx="9" transform="rotate(${TILT[i]} ${75 + i * 150} 55)"/>`).join("")}</g>` +
    sticks +
    `<text x="660" y="57" font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="64" text-anchor="middle" dominant-baseline="central" ` +
    `fill="#202329" stroke="#f2f2f0" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${n}</text></svg>`);
}

// Which sticks show their marked side for a throw of `n`: the n marked
// ones vary from throw to throw (by the count of throws), deterministically.
function sticksFor(n, count) {
  const k = n === 5 ? 0 : n;
  const combos = [];
  for (let mask = 0; mask < 16; mask++) {
    let bits = 0;
    for (let b = 0; b < 4; b++) if (mask & (1 << b)) bits++;
    if (bits === k) combos.push(mask);
  }
  const mask = combos[(count * 7 + 3) % combos.length];
  return [0, 1, 2, 3].map((b) => (mask & (1 << b)) !== 0);
}
function throwImage(n, count) {
  const key = n + ":" + count % 12;
  if (!IMAGES.has(key)) IMAGES.set(key, sticksImage(sticksFor(n, count % 12), n));
  return IMAGES.get(key);
}

const top = (stack) => stack[stack.length - 1] || 0;

// Where a stack of `p` on `from` lands with a throw of `n`: a track cell,
// or the enemy city once it reaches or passes it.
function landing(p, from, n) {
  const to = from + DIR[p] * n;
  return p === WHITE ? Math.min(to, HOME[BLACK]) : Math.max(to, HOME[WHITE]);
}

function generateMoves(s) {
  const p = s.turn, n = s.thrown, stacks = s.stacks, moves = [];
  const enemyCity = HOME[other(p)];
  const from0 = HOME[p];
  if (stacks[from0].length) {
    const to = from0 + DIR[p] * n;
    if (top(stacks[to]) !== p) moves.push([from0, to]);
  }
  for (let i = 1; i <= TRACK; i++) {
    const from = p === WHITE ? i : SIZE - 1 - i;   // from the home end
    if (top(stacks[from]) !== p) continue;
    const to = landing(p, from, n);
    if (to === enemyCity || top(stacks[to]) !== p) moves.push([from, to]);
  }
  return moves;
}

// Free pieces of `p`: in its city, or topping a stack on the track.
function freePieces(s, p) {
  let n = s.stacks[HOME[p]].length;
  for (let i = 1; i <= TRACK; i++) {
    const st = s.stacks[i];
    if (top(st) === p) for (const q of st) if (q === p) n++;
  }
  return n;
}

function countOnTrack(s, p, free) {
  let n = 0;
  for (let i = 1; i <= TRACK; i++) {
    const st = s.stacks[i];
    if (st.length && (top(st) === p) === free) for (const q of st) if (q === p) n++;
  }
  return n;
}

// Play [from, to] for the player to move; returns what it did.
function play(s, move) {
  const p = s.turn, [from, to] = move;
  const stacks = s.stacks;
  const info = { enter: from === HOME[p], capture: 0, home: 0, killed: 0 };
  const moving = from === HOME[p] ? [stacks[from].pop()] : stacks[from];
  if (from !== HOME[p]) stacks[from] = [];
  if (to === HOME[other(p)]) {
    for (const q of moving) {
      if (q === p) { stacks[HOME[p]].push(p); info.home++; } else { s.killed[q]++; info.killed++; }
    }
  } else {
    const target = stacks[to];
    for (const q of target) if (q !== p) info.capture++;
    stacks[to] = target.concat(moving);
  }
  s.last = move;
  s.thrown = 0;
  if (freePieces(s, other(p)) === 0) s.winner = p;
  else s.turn = other(p);
  return info;
}

function applyThrow(s, move) {
  s.thrown = s.lastThrow = Number(move.slice(THROW.length));
  s.throws++;
  s.moves = generateMoves(s);
  return {};
}

const game = {
  id: "puluc",
  title: "Puluc",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,

  createBoard: cachedBoards(() => "", buildBoard),

  initialState(board) {
    const stacks = Array.from({ length: SIZE }, () => []);
    for (const p of [WHITE, BLACK]) for (let k = 0; k < PIECES; k++) stacks[HOME[p]].push(p);
    return {
      board,
      stacks,
      turn: WHITE,
      thrown: 0,          // the throw to move by, 0 while it is to come
      moves: [],          // the legal moves for that throw
      lastThrow: 0,       // the last throw, shown on the tray
      throws: 0,          // throws so far, to vary how the sticks fall
      killed: { [WHITE]: 0, [BLACK]: 0 },
      last: null,         // the last move
      winner: null,
    };
  },

  clone(s) {
    return { ...s, stacks: s.stacks.map((st) => st.slice()), killed: { ...s.killed } };
  },

  toMove(s) {
    if (s.winner !== null) return s.turn;
    return s.thrown ? s.turn : CHANCE;
  },

  currentPlayer(s) {
    return s.turn;
  },

  chances() {
    return THROWS;
  },

  legalMoves(s) {
    if (s.winner !== null) return [];
    return s.thrown ? s.moves : THROWS.map((o) => o.move);
  },

  applyMove(s, move) {
    return isThrow(move) ? applyThrow(s, move) : play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // Rollouts that take a capture or a run home when there is one, most of
  // the time, and otherwise move at random.
  playout(s, rng) {
    while (s.winner === null) {
      if (!s.thrown) {
        const r = rng() * 16;
        s.thrown = 1 + CUMULATIVE.findIndex((c) => r < c);
      }
      const moves = generateMoves(s);
      let move = null;
      if (rng() < 0.7) {
        const good = moves.filter(([, to]) => to === HOME[other(s.turn)] || s.stacks[to].length);
        if (good.length) move = good[Math.floor(rng() * good.length)];
      }
      play(s, move || moves[Math.floor(rng() * moves.length)]);
    }
    return s.winner;
  },

  // "threw 3"; "in–3" from the city, "3–5", "3×5" capturing, and "7–home"
  // reaching the enemy city, with the enemy pieces it killed.
  moveText(s, move, info) {
    if (isThrow(move)) return `threw ${move.slice(THROW.length)}`;
    const [from, to] = move;
    const name = (id) => s.board.cells[id].tags.name;
    if (to === HOME[other(s.turn)]) return `${name(from)}–home` + (info.killed ? ` (${info.killed} killed)` : "");
    return (info.enter ? "in" : name(from)) + (info.capture ? "×" : "–") + name(to);
  },

  // Stacks a cell tall; the sticks of the last throw on the tray, faded
  // once it has been moved by.
  piecesOf(s) {
    const out = [];
    s.stacks.forEach((st, id) => { if (st.length) out.push({ id, player: top(st), image: stackImage(st), imageSize: [1, CELL_H] }); });
    if (s.lastThrow) {
      out.push({
        id: TRAY, player: null, fill: "none", image: throwImage(s.lastThrow, s.throws), imageSize: STICKS_SIZE,
        ...(s.thrown || s.winner !== null ? {} : { opacity: 0.4 }),
      });
    }
    return out;
  },

  markers(s) {
    if (!s.last) return [];
    return s.last.map((id) => ({ id, kind: "tint" }));
  },

  // Heavier lines between the cities and the track.
  boardDecor(board, scheme) {
    const ink = (scheme || colorSchemes.parchment).ink;
    const segments = [0.5, SIZE - 1.5].map((x) => [[x, -CELL_H / 2], [x, CELL_H / 2]]);
    return [{ segments, stroke: ink, width: 0.06 }];
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    return s.thrown ? `${name} to move ${s.thrown}.` : `${name} to throw.`;
  },

  scoreSummary(s, p) {
    const free = freePieces(s, p), captive = countOnTrack(s, p, false), killed = s.killed[p];
    return { main: free, sub: "free", title: `${free} free, ${captive} captive, ${killed} killed` };
  },

  outcomeLines(s) {
    const loser = PLAYERS[other(s.winner)].name;
    return [`Every ${loser} piece is killed or captive.`];
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, HOME, THROWS, generateMoves, freePieces, play };
