// Hordes' Realm (Dale Walton, 2024): eliminate the enemy by advancing columns
// of pieces, trading one for one, and by reinforcing the pieces you have.
// Pure: no DOM.
//
// Sources: the designer's post (boardgamegeek.com/thread/3222161) and, where it
// is silent, the defaults of his script in Ludii ("Hordes Realm.lud").
//
// Setup is the post's second way, the script's default: a white piece starts in
// the center, Black adds two pieces on the perimeter, then White and Black each
// put a marker on a corner, and White plays first. Two markers may not share a
// corner. (The first way, a pie of two pieces of each color, is not offered.)
//
// A turn is one of:
// - Reinforce, [corner, corner]: add a piece to each empty cell on the marker's
//   side of one of your pieces, unless an enemy is next to it. Then the marker
//   moves to another free corner. Not allowed if it would add nothing.
// - Advance, in several plies: [rear, to] moves the column from its rear piece
//   to the front, by its own length, so that `to` is the cell just ahead of it.
//   Then [rear] moves another column of the same length, next to one that has
//   moved, and "done" ends the turn. The turn ends by itself when no column can
//   join. See rules.js for the columns.
//
// Columns option: in the post, columns join as the player likes ("any"). In the
// script's default every column that can join must ("all"). Those are then moved
// at once, except where two in one lane could join, which is a choice of one.
//
// The designer's last post says that he is changing the advance to a
// parallelogram of pieces with an open front, with the details to follow. They
// did not, so that is not here.
//
// Other decisions:
// - The default board has 5 cells to a side. The script's has 4, but in the AI's
//   games White is well ahead there, and the sides are about even on 5 and 6.
// - The post bars a repeated position if the opponent objects. Here no turn may
//   bring back a position (pieces, markers and player to move). A player with
//   no other turn, which has never been seen, loses.
// - Stalemate is the post's: no change in either count for 3 turns of each
//   player. The script has 5 turns in all, and goes on while the counts are tied.
// - The script's markers count as pieces next to the corner cells, which bars
//   reinforcement there. The post says nothing of it, and it is not done here.
// - A player whose last piece goes with the enemy's last piece wins, if it was
//   their turn, as in the script.
//
// A marker shows as an arrow, and its owner's color, on the frame around its corner. Those six parts of
// the frame are cells of the board, after the hexagons.

import { hexHexBoard, hexHexFrame } from "../../common/board/hex.js";
import { makeBoard } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";
import { svgImage } from "../../common/pieces/svg-image.js";
import { BLACK, WHITE, attachTables, reinforcements, fronts, joining, rearOf, advanceColumn, countOf, keyOf } from "./rules.js";
import { aiMove } from "./ai.js";

const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const other = (p) => 3 - p;

const QUIET_LIMIT = 6;   // this many turns in a row with no change in the counts: 3 of each player
const SAND = "#ffd890", FRAME = "#75808d", CAPTURED = "rgba(210, 69, 59, 0.5)";
const FRAME_MARGIN = 0.42;   // how far the frame reaches past the outermost cell corners, in cells
const CORNERS = [["E", "east"], ["NE", "northeast"], ["NW", "northwest"], ["W", "west"], ["SW", "southwest"], ["SE", "southeast"]];

// Each player's arrow in the direction of their corner, by direction.
const ARROWS = Object.fromEntries([BLACK, WHITE].map((p) => [p, CORNERS.map((_, d) => svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">` +
  `<path d="M8 22.500H35M24 11.500L35 22.500L24 33.500" transform="rotate(${-60 * d} 22.500 22.500)" fill="none" stroke="${PLAYERS[p].mark}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`))]));

// The frame's part around each corner: from the middle of one side of the
// board to the middle of the next, between the frame's edge and the hexagons.
function framePieces(board) {
  const sides = hexHexFrame(board, FRAME_MARGIN), center = board.cells[board.at(0, 0)];
  const middle = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const use = new Map();   // the hexagons' corners -> how many hexagons meet there
  for (const { poly } of board.cells) {
    for (const [x, y] of poly) {
      const key = `${Math.round(x * 1000)},${Math.round(y * 1000)}`;   // -0 prints as 0
      if (!use.has(key)) use.set(key, { p: [x, y], n: 0 });
      use.get(key).n++;
    }
  }
  const rim = [...use.values()].filter(({ n }) => n < 3).map(({ p }) => p);
  return sides.map((side, d) => {
    // Angles from this corner's direction, counterclockwise on screen.
    const angle = ([x, y]) => {
      const a = (Math.atan2(center.y - y, x - center.x) * 180) / Math.PI - 60 * d;
      return ((((a + 180) % 360) + 360) % 360) - 180;
    };
    const inner = rim.filter((p) => Math.abs(angle(p)) < 30.01).sort((p, q) => angle(q) - angle(p));
    const tip = side[0], cell = board.cells[board.at(...board.dirs[d].map((k) => k * (board.side - 1)))];
    // Where dots go: midway from the corner hexagon's edge to the tip.
    const reach = Math.hypot(tip[0] - center.x, tip[1] - center.y), near = Math.hypot(cell.x - center.x, cell.y - center.y) + board.unit / 2;
    const k = (reach + near) / 2 / reach;
    return {
      x: center.x + (tip[0] - center.x) * k, y: center.y + (tip[1] - center.y) * k,
      poly: [middle(sides[(d + 5) % 6]), tip, middle(side), ...inner],
      tags: { corner: d, name: CORNERS[d][0] },
    };
  });
}

function buildBoard(side) {
  const hexes = hexHexBoard(side), count = hexes.size;
  const { dirs, at, step } = hexes;
  const board = makeBoard([...hexes.cells, ...framePieces(hexes)],
    { neighbours: [...hexes.neighbours, ...CORNERS.map(() => [])] });
  Object.assign(board, { dirs, at, step, side, shape: "hexhex", rotate: 0 });
  board.center = at(0, 0);
  return attachTables(board, count);
}

const positionKey = (s) => keyOf(s.cells, s.turn, s.markers);

function finish(s, winner, reason) {
  s.winner = winner;
  s.reason = reason;
  s.moves = [];
}

// The columns that can join the advance under way: { front, side }, side -1 or 1.
function joiners(s) {
  const { dir, n, low, high } = s.front;
  const lanes = fronts(s.board, s.cells, s.turn, dir);
  return [[low, -1], [high, 1]].flatMap(([end, side]) => joining(lanes, end, side, n).map((front) => ({ front, side })));
}

function join(s, { front, side }) {
  const f = s.front;
  advanceColumn(s.board, s.cells, s.turn, f.dir, front.id, f.n, s.last);
  s.front = { ...f, columns: f.columns + 1, [side < 0 ? "low" : "high"]: front };
}

// End the turn of s.turn.
function endTurn(s) {
  const p = s.turn, q = other(p), mine = countOf(s.board, s.cells, p), theirs = countOf(s.board, s.cells, q);
  const same = s.counts[p] === mine && s.counts[q] === theirs;
  s.quiet = same ? s.quiet + 1 : 0;
  s.counts = { [p]: mine, [q]: theirs };
  s.front = null;
  s.turn = q;
  if (!theirs) finish(s, p, "eliminated");
  else if (!mine) finish(s, q, "eliminated");
  else if (s.quiet >= QUIET_LIMIT) finish(s, mine === theirs ? WHITE : mine > theirs ? p : q, "stalemate");
}

// Play a move with no regard to repeated positions. Returns whether the turn is over.
function play(s, move) {
  const { board, cells, turn } = s;
  if (s.phase === "place") {
    cells[move[0]] = turn;
    s.last = { ...fresh(), placed: [...(s.last ? s.last.placed : []), move[0]] };
    if (countOf(board, cells, BLACK) < 2) return false;
    s.phase = "markers";
    s.counts = { [BLACK]: 2, [WHITE]: 1 };
    s.turn = WHITE;
    return true;
  }
  if (s.phase === "markers") {
    s.markers = { ...s.markers, [turn]: board.cells[move[0]].tags.corner };
    s.last = fresh();
    if (turn === BLACK) s.phase = "play";
    s.turn = other(turn);
    return true;
  }
  if (move === "done") {
    endTurn(s);
    return true;
  }
  if (!s.front) s.last = fresh();
  else s.last = { vacated: [...s.last.vacated], placed: [...s.last.placed], captured: [...s.last.captured] };
  if (move[0] >= board.count) {
    s.last.placed = reinforcements(board, cells, turn, s.markers[turn]);
    for (const id of s.last.placed) cells[id] = turn;
    s.markers = { ...s.markers, [turn]: board.cells[move[1]].tags.corner };
    endTurn(s);
    return true;
  }
  if (s.front) join(s, joiners(s).find(({ front }) => rearOf(board, front.id, s.front.dir, s.front.n) === move[0]));
  else {
    const { dir, n, front } = columnOf(s, move);
    advanceColumn(board, cells, turn, dir, front.id, n, s.last);
    s.front = { dir, n, columns: 1, low: front, high: front };
  }
  let open = joiners(s);
  if (s.all) {
    // Move every column that has no rival in its lane.
    for (let one; (one = open.find((j) => open.filter((k) => k.side === j.side).length === 1));) {
      join(s, one);
      open = joiners(s);
    }
  }
  if (open.length && countOf(board, cells, other(turn))) return false;
  endTurn(s);
  return true;
}

const fresh = () => ({ vacated: [], placed: [], captured: [] });

// The column that the ply [rear, to] moves.
function columnOf(s, [rear, to]) {
  const { board } = s;
  for (let dir = 0; dir < 6; dir++) {
    let id = rear, n = 1;
    for (; s.cells[id] === s.turn; n++) {
      const next = board.nbr[id * 6 + dir];
      if (next === to) return { dir, n, front: { id, lane: board.lane[dir][id], at: board.along[dir][id] } };
      if (next < 0) break;
      id = next;
    }
  }
  return null;
}

// The plies open to the player to move, before repetition is ruled out.
function candidates(s) {
  const { board, cells, turn } = s;
  if (s.phase === "place") {
    return board.cells.filter((c) => c.id < board.count && c.tags.edges.length && !cells[c.id]).map((c) => [c.id]);
  }
  const free = CORNERS.map((_, d) => d).filter((d) => d !== s.markers[BLACK] && d !== s.markers[WHITE]).map((d) => board.count + d);
  if (s.phase === "markers") return free.map((id) => [id]);
  if (s.front) {
    const out = joiners(s).map(({ front }) => [rearOf(board, front.id, s.front.dir, s.front.n)]);
    if (!s.all) out.push("done");
    return out;
  }
  const out = [];
  if (reinforcements(board, cells, turn, s.markers[turn]).length) for (const to of free) out.push([board.count + s.markers[turn], to]);
  for (let d = 0; d < 6; d++) {
    for (const front of fronts(board, cells, turn, d).flat()) {
      const to = board.nbr[front.id * 6 + d];
      for (let n = 1; n <= front.max; n++) out.push([rearOf(board, front.id, d, n), to]);
    }
  }
  return out;
}

const copy = (s) => ({ ...s, cells: s.cells.slice() });

// Whether the turn can go on from this ply to a position that is new.
function allowed(s, move) {
  const next = copy(s);
  if (play(next, move)) return next.winner !== null || !s.seen.has(positionKey(next));
  return candidates(next).some((m) => allowed(next, m));
}

function listMoves(s) {
  s.moves = candidates(s);
  if (s.phase !== "play") return;
  s.moves = s.moves.filter((m) => allowed(s, m));
  if (!s.moves.length) finish(s, other(s.turn), "stuck");
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default {
  id: "hordes-realm",
  title: "Hordes' Realm",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    size: { label: "Board side", choices: [4, 5, 6, 7, 8], default: 5 },
    columns: { label: "Adjacent columns", choices: [{ value: "any", label: "May join" }, { value: "all", label: "Must join" }], default: "any" },
  },
  colorSchemes: { classic: { name: "Classic", cellFill: (cell) => (cell.tags.corner === undefined ? SAND : FRAME) } },
  moveLabels: { done: "End turn" },

  createBoard: cachedBoards((o) => o.size, ({ size }) => buildBoard(size)),
  initialState(board, { columns }) {
    const s = {
      board,
      all: columns === "all",   // every column that can join an advance must
      cells: new Uint8Array(board.count),
      markers: { [BLACK]: -1, [WHITE]: -1 },   // the direction of each player's corner
      phase: "place",           // then "markers", then "play"
      turn: BLACK,
      front: null,              // an advance under way: { dir, n, columns, low, high }, the
                                //   outermost columns' fronts
      counts: { [BLACK]: 0, [WHITE]: 1 },   // pieces at the start of the turn
      quiet: 0,                 // turns since a count changed
      seen: new Set(),          // the positions so far, at the start of each turn
      last: null,               // the cells that the last turn, or this one so far, changed
      moves: [],
      winner: null,
      reason: null,
    };
    s.cells[board.center] = WHITE;
    listMoves(s);
    return s;
  },
  // `seen` is never changed, only replaced.
  clone: copy,
  toMove: (s) => s.turn,
  legalMoves: (s) => s.moves,
  applyMove(s, move) {
    const taken = s.front ? s.last.captured.length : 0;   // earlier in this turn
    const reinforced = s.phase === "play" && move[0] >= s.board.count;
    const over = play(s, move);
    if (over && s.phase === "play") s.seen = new Set(s.seen).add(positionKey(s));
    if (s.winner === null) listMoves(s);
    if (reinforced) return { added: s.last.placed.length };
    return { captured: s.last.captured.length - taken };
  },
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),
  // Start the turn afresh on a position edited by hand.
  refresh(s) {
    const counts = { [BLACK]: countOf(s.board, s.cells, BLACK), [WHITE]: countOf(s.board, s.cells, WHITE) };
    Object.assign(s, { front: null, counts, winner: null, reason: null, last: fresh() });
    s.seen = new Set(s.seen).add(positionKey(s));
    listMoves(s);
    return s;
  },
  aiMove,

  piecesOf(s) {
    const out = [];
    s.cells.forEach((player, id) => { if (player) out.push({ id, player }); });
    for (const p of [BLACK, WHITE]) {
      const d = s.markers[p], id = s.board.count + d;
      if (d >= 0) out.push({ id, player: p, tile: true }, { id, player: p, image: ARROWS[p][d], imageSize: [0.36, 0.36] });
    }
    return out;
  },
  // Cells left tinted, captures tinted red and pieces that arrived ringed.
  // During an advance, dots on the columns that can join it.
  markers(s) {
    const { vacated, placed, captured } = s.last;
    const out = captured.map((id) => ({ id, kind: "tint", color: CAPTURED }));
    for (const id of vacated) if (!s.cells[id] && !captured.includes(id)) out.push({ id, kind: "tint" });
    for (const id of placed) if (s.cells[id]) out.push({ id, kind: "ring" });
    if (s.front) for (const m of s.moves) if (m !== "done") out.push({ id: m[0], kind: "target" });
    return out;
  },
  moveText(s, move, info) {
    if (move === "done") return "";
    const [a, b] = move.map((id) => s.board.cells[id].tags.name);
    if (s.phase !== "play") return s.phase === "markers" ? `marker ${a}` : a;
    if (move[0] >= s.board.count) return `reinforce ${a}${info ? ` (+${info.added})` : ""}, marker ${b}`;
    const captured = info && info.captured ? ` (×${info.captured})` : "";
    return (s.front ? `+${a}` : `${a}→${b}`) + captured;
  },
  turnHint(s) {
    if (s.winner !== null) return "";
    const name = PLAYERS[s.turn].name;
    if (s.phase === "place") return `${name}: place a piece on the edge of the board.`;
    if (s.phase === "markers") return `${name}: choose a corner of the frame for your marker.`;
    if (s.front) return s.all ? `${name}: choose which column joins the advance.` : `${name}: move more columns, or end your turn.`;
    const reinforce = s.moves.some((m) => m[0] >= s.board.count);
    return `${name}: advance${reinforce ? `, or reinforce to the ${CORNERS[s.markers[s.turn]][1]}` : ""}.`;
  },
  scoreSummary(s, p) {
    const n = countOf(s.board, s.cells, p);
    return { main: n, sub: n === 1 ? "piece" : "pieces", title: "Pieces on the board" };
  },
  outcomeLines(s) {
    const winner = PLAYERS[s.winner].name, loser = PLAYERS[other(s.winner)].name;
    if (s.reason === "eliminated") return [`${loser} has no pieces left.`];
    if (s.reason === "stuck") return [`Every turn open to ${loser} would repeat a position.`];
    const [a, b] = [s.counts[s.winner], s.counts[other(s.winner)]];
    const lines = [`Stalemate: neither player's count changed for ${QUIET_LIMIT / 2} turns each.`];
    lines.push(a === b ? `Both have ${plural(a, "piece")}, and White wins ties.` : `${winner} has ${plural(a, "piece")} to ${loser}'s ${b}.`);
    return lines;
  },
};
