// Martian Chess, by Andy Looney (Looney Labs), for two players, after the
// rules in Pyramid Primer #1 (2012). Pure: no DOM.
//
// Half a chessboard, 4 files by 8 ranks, split by a canal between ranks 4
// and 5. A piece belongs to whoever's half it stands in: Red (moving first)
// has ranks 1-4, Blue ranks 5-8. Each side starts with three Pawns, three
// Drones and three Queens in opposite corners.
//
// A Pawn moves one square diagonally, a Drone one or two squares
// orthogonally, a Queen any distance in any of the eight directions; none
// may jump. Landing on a piece in the other half captures it, for 1, 2 or 3
// points. Landing on a piece in your own half is a field promotion: a Drone
// and a Pawn merge into a Queen if you have no Queen, two Pawns into a Drone
// if you have no Drone.
//
// A piece that has just crossed the canal may not be moved straight back to
// the square it came from. The game ends when a half is empty; the higher
// score wins, and on a tie the player who made the last move. (A capture
// leaves the capturing piece in the other half, so only the mover's own half
// can empty.)
//
// These rules give no way out of endless play. As in Lines of Action, the
// game ends when a position (with the same player to move and the same
// return barred) comes up a third time; here the higher score wins, and a
// tie is a draw.
//
// A player always has a move: the piece nearest the canal can step toward
// or over it, and at most one move is barred.

import { squareBoard } from "../../common/board/square.js";
import { cachedBoards } from "../../common/engine.js";
import { svgImage } from "../../common/pieces/svg-image.js";

const RED = 1, BLUE = 2;
const PAWN = 1, DRONE = 2, QUEEN = 3;   // also their points and pips
const COLS = 4, ROWS = 8, SIZE = COLS * ROWS;
const NAMES = { [PAWN]: "Pawn", [DRONE]: "Drone", [QUEEN]: "Queen" };

const PLAYERS = {
  [RED]: { name: "Red", fill: "#b9502f", mark: "#ffffff" },
  [BLUE]: { name: "Blue", fill: "#3f74a8", mark: "#ffffff" },
};
const CANAL = "#2f8fc4";
const CAPTURED = "rgba(210, 30, 40, 0.6)";   // a red tint over a captured piece's square

const other = (p) => 3 - p;
const colOf = (id) => id % COLS;
const rowOf = (id) => (id / COLS) | 0;
const ownerOf = (id) => (id < SIZE / 2 ? RED : BLUE);

// RAYS[type][id]: the squares a piece can reach from id, a list per
// direction, nearest first.
const ORTHOGONAL = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const DIAGONAL = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
function raysFor(dirs, reach) {
  return Array.from({ length: SIZE }, (_, id) => dirs.map(([dc, dr]) => {
    const ray = [];
    for (let k = 1; k <= reach; k++) {
      const c = colOf(id) + dc * k, r = rowOf(id) + dr * k;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) break;
      ray.push(r * COLS + c);
    }
    return ray;
  }).filter((ray) => ray.length));
}
const RAYS = {
  [PAWN]: raysFor(DIAGONAL, 1),
  [DRONE]: raysFor(ORTHOGONAL, 2),
  [QUEEN]: raysFor([...ORTHOGONAL, ...DIAGONAL], ROWS),
};

// Red's corner from rank 1 up; Blue's is the same turned half round.
const SETUP = [
  [0, DRONE, QUEEN, QUEEN],
  [0, PAWN, DRONE, QUEEN],
  [0, PAWN, PAWN, DRONE],
];

// A pyramid standing on the square, seen from a little above: two faces,
// the lit one with its pips along the base. All pieces look alike whoever
// has them, as their color means nothing.
function pyramid(type) {
  const k = { [PAWN]: 0.56, [DRONE]: 0.78, [QUEEN]: 1 }[type];
  const at = (x, y) => `${(22.5 + (x - 22.5) * k).toFixed(2)},${(22.5 + (y - 22.5) * k).toFixed(2)}`;
  const face = (fill, ...points) => `<polygon points="${points.join(" ")}" fill="${fill}"/>`;
  // Pips along a line parallel to the lit face's base, from (8,35) to (27,41).
  const pips = Array.from({ length: type }, (_, i) => {
    const t = (i - (type - 1) / 2) * 5 / k;
    const [cx, cy] = at(18.4 + t, 33.2 + t * 6 / 19).split(",");
    return `<circle cx="${cx}" cy="${cy}" r="1.5"/>`;
  }).join("");
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
    `<g stroke="#1d1f24" stroke-width="1.4" stroke-linejoin="round">` +
    face("#fbfaf5", at(22.5, 3), at(8, 35), at(27, 41)) + face("#b9b6ab", at(22.5, 3), at(27, 41), at(37, 33)) +
    `</g><g fill="#1d1f24">${pips}</g></svg>`);
}
const IMAGES = { [PAWN]: pyramid(PAWN), [DRONE]: pyramid(DRONE), [QUEEN]: pyramid(QUEEN) };

// counts[type] of the pieces in p's half; counts[0] is their total.
function countPieces(cells, p) {
  const counts = [0, 0, 0, 0];
  const start = p === RED ? 0 : SIZE / 2;
  for (let id = start; id < start + SIZE / 2; id++) {
    if (cells[id]) { counts[cells[id]]++; counts[0]++; }
  }
  return counts;
}

function generateMoves(s) {
  const { cells, turn, barred } = s, out = [];
  const counts = countPieces(cells, turn);
  const start = turn === RED ? 0 : SIZE / 2;
  for (let from = start; from < start + SIZE / 2; from++) {
    const v = cells[from];
    if (!v) continue;
    for (const ray of RAYS[v][from]) {
      for (const to of ray) {
        const t = cells[to];
        if (t && ownerOf(to) === turn) {
          // A field promotion, to a type the player has none of.
          if (v + t <= QUEEN && !counts[v + t]) out.push([from, to]);
          break;
        }
        if (!barred || barred[0] !== from || barred[1] !== to) out.push([from, to]);
        if (t) break;
      }
    }
  }
  return out;
}

function movesFor(s) {
  if (!s.moves) s.moves = generateMoves(s);
  return s.moves;
}

// What a move does, before it is played: the type captured (0: none) and
// the type made by a field promotion (0: none).
function effect(cells, [from, to]) {
  const t = cells[to];
  if (!t) return { captured: 0, promoted: 0 };
  return ownerOf(from) === ownerOf(to) ? { captured: 0, promoted: cells[from] + t } : { captured: t, promoted: 0 };
}

// The position, with the scores, which decide what an ending is worth.
const positionKey = (s) =>
  String.fromCharCode(s.turn, s.scores[RED], s.scores[BLUE], s.barred ? 1 + s.barred[0] * SIZE + s.barred[1] : 0, ...s.cells);

function play(s, move) {
  const p = s.turn, [from, to] = move, cells = s.cells;
  const { captured, promoted } = effect(cells, move);
  const crossed = ownerOf(to) !== p;
  cells[to] = promoted || cells[from];
  cells[from] = 0;
  if (captured) s.scores[p] += captured;
  s.last = move.slice();
  s.captured = captured;
  s.barred = crossed ? [to, from] : null;
  s.turn = other(p);
  s.moves = null;

  const lead = s.scores[RED] - s.scores[BLUE];
  const ahead = lead > 0 ? RED : lead < 0 ? BLUE : 0;
  if (crossed && !countPieces(cells, p)[0]) {
    s.reason = "empty";
    s.emptied = p;
    s.winner = ahead || p;
  } else {
    // Captures and promotions leave a piece fewer, so no earlier position
    // can come up again.
    const key = positionKey(s);
    s.seen = captured || promoted ? [key] : [...s.seen, key];
    if (s.seen.filter((k) => k === key).length >= 3) {
      s.reason = "repeated";
      s.winner = ahead;
    }
  }
  return { captured, promoted };
}

// The AI's evaluation, for `player`: the lead in points, and for the leader
// how few pieces are left to push over the canal to end the game.
function evaluate(s, player) {
  const lead = s.scores[RED] - s.scores[BLUE];
  let v = lead * 100;
  if (lead > 0) v += 10 * (9 - countPieces(s.cells, RED)[0]);
  else if (lead < 0) v -= 10 * (9 - countPieces(s.cells, BLUE)[0]);
  return player === RED ? v : -v;
}

// Whether `move` ends the game by emptying the mover's half.
const empties = (s, [, to]) => ownerOf(to) !== s.turn && countPieces(s.cells, s.turn)[0] === 1;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const game = {
  id: "martian-chess",
  title: "Martian Chess",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes: {
    mars: {
      name: "Mars",
      cellFill: (cell) => (ownerOf(cell.id) === RED
        ? (cell.tags.dark ? "#cf8262" : "#f1cdb9")
        : (cell.tags.dark ? "#7f9fbe" : "#cddbe7")),
    },
  },

  createBoard: cachedBoards(() => "4x8", () => squareBoard({ cols: COLS, rows: ROWS, look: "lichess" })),

  initialState(board) {
    const cells = new Uint8Array(SIZE);
    SETUP.forEach((row, r) => row.forEach((v, c) => {
      cells[r * COLS + c] = v;
      cells[SIZE - 1 - (r * COLS + c)] = v;
    }));
    const s = {
      board,
      cells,            // piece types; a piece's owner is its square's
      turn: RED,
      scores: [0, 0, 0],   // points captured, by player
      barred: null,     // [from, to]: the move that would undo the last one
      moves: null,      // cached legal moves for the player to move
      seen: [],         // position keys since the last capture or promotion
      last: null,       // the last move
      captured: 0,      // the type it captured
      winner: null,     // null while on, 0 drawn, else the winner
      reason: null,     // "empty" or "repeated"
      emptied: 0,       // whose half is empty
    };
    s.seen = [positionKey(s)];
    return s;
  },

  clone(s) {
    return { ...s, cells: s.cells.slice(), scores: s.scores.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.winner === null ? movesFor(s) : [];
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  piecesOf(s) {
    const out = [];
    s.cells.forEach((v, id) => { if (v) out.push({ id, player: ownerOf(id), image: IMAGES[v] }); });
    return out;
  },

  // The canal, between ranks 4 and 5.
  boardDecor(board) {
    const below = board.cells[SIZE / 2 - COLS], above = board.cells[SIZE / 2];
    const y = (below.y + above.y) / 2, half = board.unit / 2;
    const x0 = below.x - half, x1 = board.cells[SIZE / 2 - 1].x + half;
    return [{ segments: [[[x0, y], [x1, y]]], stroke: CANAL, width: 0.05 }];
  },

  markers(s) {
    if (!s.last) return [];
    return [
      { id: s.last[0], kind: "tint" },
      s.captured ? { id: s.last[1], kind: "tint", color: CAPTURED } : { id: s.last[1], kind: "tint" },
    ];
  },

  // "c3–b4", "c3×b5 (Drone)" or, for a promotion, "c3+b2 (Queen)".
  moveText(s, move) {
    const [from, to] = move.map((id) => s.board.cells[id].tags.name);
    const { captured, promoted } = effect(s.cells, move);
    if (captured) return `${from}×${to} (${NAMES[captured]})`;
    if (promoted) return `${from}+${to} (${NAMES[promoted]})`;
    return `${from}–${to}`;
  },

  turnHint(s) {
    const name = PLAYERS[s.turn].name;
    if (!s.barred) return `${name} to move.`;
    const [from, to] = s.barred.map((id) => s.board.cells[id].tags.name);
    return `${name} to move, but not ${from} back to ${to}.`;
  },

  // A player's points, and the pieces in their half.
  scoreSummary(s, player) {
    const pieces = countPieces(s.cells, player)[0];
    return {
      main: String(s.scores[player]),
      sub: `${s.scores[player] === 1 ? "point" : "points"} · ${plural(pieces, "piece")}`,
      title: `${PLAYERS[player].name} has ${plural(s.scores[player], "point")} and ${plural(pieces, "piece")} left`,
    };
  },

  outcomeLines(s) {
    const lines = [s.reason === "empty"
      ? `${PLAYERS[s.emptied].name}'s half is empty.`
      : "The same position came up a third time."];
    const red = s.scores[RED], blue = s.scores[BLUE];
    if (red !== blue) lines.push(`${PLAYERS[s.winner].name} has ${Math.max(red, blue)} points to ${Math.min(red, blue)}.`);
    else if (s.winner) lines.push(`The score is tied at ${red}, and ${PLAYERS[s.winner].name} made the last move.`);
    else lines.push(`The score is tied at ${red}.`);
    return lines;
  },

  // Alpha-beta on the score; quiescence follows captures and the moves that
  // end the game.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s, move) => effect(s.cells, move).captured > 0 || empties(s, move),
    // The most valuable piece captured by the least valuable.
    order(s, move) {
      const { captured } = effect(s.cells, move);
      return captured ? captured * 10 - s.cells[move[0]] : 0;
    },
  },
};

export default game;

// For tests.
export const internals = { RED, BLUE, PAWN, DRONE, QUEEN, countPieces, evaluate };
