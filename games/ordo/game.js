// Ordo: Dieter Stein's game, in its standard rules (formerly "Ordo X";
// spielstein.com, version of October 6th, 2009). Pure: no DOM. The board,
// setup and moves come from common/ordo.js.
//
// Your pieces must form one group after every half of a turn. Pieces move
// forward, diagonally forward or sideways, never backward: a single piece
// any distance (capturing at the end), or an ordo any distance in any of
// those directions (side by side, diagonally, or in single file along its
// own line), never capturing. A turn is one forward move, or a sideways
// move followed by a forward move; a sideways move is legal only when a
// forward move can follow it.
//
// A capture that splits the opponent's group removes every part but the
// largest. When parts tie for largest, the capturer removes all but one of
// them: a ply of their own per part, the move [id] naming a piece of it.
//
// You win when one of your pieces reaches the opponent's home row, when
// you capture all their pieces, or when they cannot move. Every turn moves
// a piece forward, so the game cannot repeat and has no draw.
//
// Plies: s.phase is "turn" (a forward or sideways move), "forward" (the
// forward move after a sideways one) or "choose" (removing a tied part);
// s.after is the phase that follows a choice ("forward" or "end").

import {
  WHITE, BLACK, PLAYERS, SIZE, other, rowOf, FORWARD, GOAL, forwardDirs, SIDEWAYS,
  createBoard, colorSchemes, initialCells, groups, candidateMoves, keepsGroup, shift, moveDir,
  onGoal, count, advance, cellMoveText, moveTints, pieceSummary,
} from "../../common/ordo.js";

// A red tint over a removed piece's square, and the ring on a part that
// may be removed.
const REMOVED = "rgba(210, 69, 59, 0.5)";
const CHOICE = "#d2453b";

const isForward = (move) => moveDir(move)[1] !== 0;

function allDirs(player) {
  const all = [...forwardDirs(player), ...SIDEWAYS];
  return { single: all, rowOrdo: all, colOrdo: all };
}
function forwardOnly(player) {
  const fwd = forwardDirs(player);
  return { single: fwd, rowOrdo: fwd, colOrdo: fwd };
}

// The forward moves of `player` that keep their pieces one group.
function forwardMoves(cells, player) {
  const scratch = cells.slice();
  return candidateMoves(cells, player, forwardOnly(player)).filter((m) => keepsGroup(cells, player, m, scratch));
}

// Whether `player` has a forward move that keeps their pieces one group.
function anyForward(cells, player) {
  const scratch = cells.slice();
  for (const m of candidateMoves(cells, player, forwardOnly(player))) {
    if (keepsGroup(cells, player, m, scratch)) return true;
  }
  return false;
}

// The moves that may start `player`'s turn: forward moves, and sideways
// moves after which a forward move exists (or that take the last enemy
// piece, which ends the game). Enemy parts a sideways capture would
// remove are left on the board for the check: removing enemy pieces
// never takes a forward move away.
function turnMoves(cells, player) {
  const scratch = cells.slice(), after = cells.slice();
  const q = other(player), enemies = count(cells, q);
  return candidateMoves(cells, player, allDirs(player)).filter((m) => {
    if (!keepsGroup(cells, player, m, scratch)) return false;
    if (isForward(m)) return true;
    after.set(cells);
    const captured = shift(after, player, m);
    if (captured >= 0 && enemies === 1) return true;
    return anyForward(after, player);
  });
}

// The choice moves: [id] for each piece of each tied part.
const choiceMoves = (choice) => choice.flat().map((id) => [id]);

const positionKey = (s) => String.fromCharCode(s.turn, s.phase.charCodeAt(0), ...s.cells);

// Remove the parts of `q`'s pieces cut off by a capture: all but the
// largest; returns the squares removed, and sets s.choice to the parts
// tied for largest when there are several.
function cutOff(s, q) {
  const gs = groups(s.cells, q);
  const removed = [];
  if (gs.length <= 1) return removed;
  const max = Math.max(...gs.map((g) => g.length));
  for (const g of gs) {
    if (g.length < max) for (const id of g) { s.cells[id] = 0; removed.push(id); }
  }
  const tied = gs.filter((g) => g.length === max);
  if (tied.length > 1) s.choice = tied;
  return removed;
}

// Move on to `phase` with `s.turn`'s pieces, or end the turn.
function proceed(s, phase, mover) {
  if (phase === "forward") {
    s.phase = "forward";
    s.moves = forwardMoves(s.cells, mover);
    if (s.moves.length) return;
  }
  const p = other(mover);
  s.turn = p;
  s.phase = "turn";
  s.moves = turnMoves(s.cells, p);
  if (!s.moves.length) finish(s, mover, "stuck");
}

function finish(s, winner, reason) {
  s.winner = winner;
  s.reason = reason;
  s.moves = [];
}

function play(s, move) {
  const p = s.turn, q = other(p);
  if (s.phase === "choose") {
    const part = s.choice.find((g) => g.includes(move[0]));
    for (const id of part) s.cells[id] = 0;
    s.removed = [...s.removed, ...part];
    s.choice = s.choice.filter((g) => g !== part);
    if (s.choice.length > 1) { s.moves = choiceMoves(s.choice); return {}; }
    s.choice = null;
    proceed(s, s.after, p);
    return {};
  }
  if (s.phase === "turn") { s.turnMoves = []; s.removed = []; }
  const sideways = !isForward(move);
  const captured = shift(s.cells, p, move);
  s.turnMoves = [...s.turnMoves, move];
  const removed = captured >= 0 ? cutOff(s, q) : [];
  s.removed = [...s.removed, ...removed];
  const info = { captured: captured >= 0, removed };
  if (!count(s.cells, q)) { finish(s, p, "captured"); return info; }
  if (onGoal(s.cells, p)) { finish(s, p, "goal"); return info; }
  const next = sideways ? "forward" : "end";
  if (s.choice) {
    s.phase = "choose";
    s.after = next;
    s.moves = choiceMoves(s.choice);
    return info;
  }
  proceed(s, next, p);
  return info;
}

// The AI's evaluation, for `player`: pieces and their advance (more near
// the goal row).
function evaluate(s, player) {
  let score = 0;
  const { cells } = s;
  for (let id = 0; id < SIZE; id++) {
    const p = cells[id];
    if (!p) continue;
    const a = advance(p, id);
    const value = 100 + a * a * 3;
    score += p === player ? value : -value;
  }
  return score;
}

const name = (s, id) => s.board.cells[id].tags.name;
const names = (s, ids) => ids.map((id) => name(s, id)).sort().join(", ");

const game = {
  id: "ordo",
  title: "Ordo",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes,
  schemesInText: true,

  createBoard,

  initialState(board) {
    const cells = initialCells();
    return {
      board,
      cells,
      turn: WHITE,
      phase: "turn",      // see the header
      after: null,
      choice: null,       // the tied parts the mover chooses among
      moves: turnMoves(cells, WHITE),   // the legal moves for the player to move
      turnMoves: [],      // the moves of this turn so far, or of the last turn
      removed: [],        // the squares cut off this turn (or the last)
      winner: null,       // null while on, else the winner
      reason: null,
    };
  },

  clone(s) {
    return { ...s, cells: s.cells.slice() };
  },

  toMove(s) {
    return s.turn;
  },

  legalMoves(s) {
    return s.moves;
  },

  applyMove(s, move) {
    return play(s, move);
  },

  outcome(s) {
    return s.winner === null ? null : { winner: s.winner };
  },

  // "c2–c5", "c5×c8", "c2:e2–c4" (common/ordo.js); a capture that cuts
  // off pieces lists them, and a choice names the part removed.
  moveText(s, move, info) {
    if (s.phase === "choose") return `removes ${names(s, s.choice.find((g) => g.includes(move[0])))}`;
    const text = cellMoveText(s, move, info?.captured);
    const removed = info?.removed ?? [];
    if (!removed.length) return text;
    return `${text}, removes ${removed.length > 3 ? `${removed.length} pieces` : names(s, removed)}`;
  },

  // The turn's moves tinted, removed pieces' squares tinted red, and the
  // tied parts ringed while the mover chooses.
  markers(s) {
    const out = s.turnMoves.flatMap(moveTints);
    for (const id of s.removed) out.push({ id, kind: "tint", color: REMOVED });
    if (s.choice) for (const id of s.choice.flat()) out.push({ id, kind: "ring", color: CHOICE });
    return out;
  },

  turnHint(s) {
    const who = PLAYERS[s.turn].name;
    if (s.phase === "forward") return `${who} to move forward.`;
    if (s.phase === "choose") return `${who} to choose a ${PLAYERS[other(s.turn)].name.toLowerCase()} group to remove.`;
    return `${who} to move.`;
  },

  scoreSummary(s, player) {
    return pieceSummary(s.cells, player);
  },

  outcomeLines(s) {
    const winner = PLAYERS[s.winner]?.name, loser = PLAYERS[other(s.winner)]?.name;
    return [{
      goal: `${winner} reached ${loser}'s home row.`,
      captured: `${loser} has no pieces left.`,
      stuck: `${loser} cannot move.`,
    }[s.reason]].filter(Boolean);
  },

  // Alpha-beta on pieces and advance; captures are searched on in the
  // quiescence search. Of an ordo move's two orders, the second is
  // searched last, where its twin's entry in the table answers it.
  alphaBeta: {
    evaluate,
    key: positionKey,
    noisy: (s, move) => move.length === 2 && s.cells[move[1]] !== 0,
    order(s, move) {
      const p = s.turn;
      if (move.length === 1) return 0;
      if (move.length === 3) {
        if (move[0] > move[1]) return -100;
        return (rowOf(move[2]) - rowOf(move[0])) * FORWARD[p];
      }
      const [from, to] = move;
      if (rowOf(to) === GOAL[p]) return 200;
      if (s.cells[to]) return 100;
      return (rowOf(to) - rowOf(from)) * FORWARD[p];
    },
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, turnMoves, positionKey };
