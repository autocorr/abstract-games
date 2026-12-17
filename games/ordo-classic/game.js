// Ordo Classic: Dieter Stein's original rules for Ordo (spielstein.com,
// version of January 15, 2009), as Abstract Play's implementation plays
// them (abstract-play/gameslib, src/games/ordo.ts). Pure: no DOM. The
// board, setup and moves come from common/ordo.js.
//
// Your pieces must always form one group. On your turn you move either a
// single piece any distance forward, diagonally forward or sideways
// (capturing at the end), or an ordo: a horizontal one straight forward, a
// vertical one sideways. After your move your pieces must be one group. A
// capture may split the opponent's group; they must then reconnect it with
// their next move, and only then may pieces move backward (a single piece
// straight or diagonally back, a horizontal ordo straight back).
//
// You win when one of your pieces reaches the opponent's home row, or when
// your opponent cannot move: they have no pieces left, or cannot
// reconnect. The rules give no draw; here a position (with the same player
// to move) coming up a third time since the last capture is a draw.

import {
  WHITE, BLACK, PLAYERS, SIZE, other, rowOf, FORWARD, GOAL, forwardDirs, backwardDirs, SIDEWAYS,
  createBoard, colorSchemes, initialCells, connected, candidateMoves, groupTest, shift,
  onGoal, count, advance, cellMoveText, moveTints, pieceSummary,
} from "../../common/ordo.js";

// The legal moves of `player`: those that leave their pieces one group.
function legal(cells, player) {
  const back = !connected(cells, player);
  const f = FORWARD[player];
  const dirs = {
    single: back ? [...forwardDirs(player), ...SIDEWAYS, ...backwardDirs(player)] : [...forwardDirs(player), ...SIDEWAYS],
    rowOrdo: back ? [[0, f], [0, -f]] : [[0, f]],
    colOrdo: SIDEWAYS,
  };
  return candidateMoves(cells, player, dirs).filter(groupTest(cells, player));
}

const positionKey = (s) => String.fromCharCode(s.turn, ...s.cells);

// After a move by `mover`: end the game, or list the next player's moves.
function settle(s, mover) {
  const p = s.turn, key = positionKey(s);
  s.seen = [...s.seen, key];
  let reason = null, winner = mover;
  s.moves = legal(s.cells, p);
  if (onGoal(s.cells, mover)) reason = "goal";
  else if (!s.moves.length) {
    reason = !count(s.cells, p) ? "captured" : !connected(s.cells, p) ? "split" : "stuck";
  } else if (s.seen.filter((k) => k === key).length >= 3) { reason = "repeated"; winner = 0; }
  if (reason) {
    s.reason = reason;
    s.winner = winner;
    s.moves = [];
  }
}

function play(s, move) {
  const p = s.turn;
  const captured = shift(s.cells, p, move);
  if (captured >= 0) s.seen = [];   // pieces never return, so no earlier position can recur
  s.last = move;
  s.captured = captured;
  s.turn = other(p);
  settle(s, p);
  return { captured: captured >= 0 };
}

// The AI's evaluation, for `player`: pieces, their advance (more near the
// goal row), and a penalty for a split group.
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
  for (const p of [WHITE, BLACK]) {
    if (!connected(cells, p)) score += p === player ? -150 : 150;
  }
  return score;
}

const game = {
  id: "ordo-classic",
  title: "Ordo Classic",
  url: import.meta.url,
  players: PLAYERS,
  options: {},
  colorSchemes,
  schemesInText: true,

  createBoard,

  initialState(board) {
    const cells = initialCells();
    const s = {
      board,
      cells,
      turn: WHITE,
      moves: [],          // the legal moves for the player to move
      seen: [],           // position keys since the last capture, for repetition
      last: null,         // the last move
      captured: -1,       // the square it captured on, or -1
      winner: null,       // null while on, 0 drawn, else the winner
      reason: null,
    };
    s.seen = [positionKey(s)];
    s.moves = legal(cells, WHITE);
    return s;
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

  moveText(s, move, info) {
    return cellMoveText(s, move, info?.captured);
  },

  markers(s) {
    return s.last ? moveTints(s.last) : [];
  },

  turnHint(s) {
    const p = s.turn, who = PLAYERS[p].name;
    if (!connected(s.cells, p)) return `${who} to move, and must reconnect.`;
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
      split: `${loser} cannot reconnect.`,
      stuck: `${loser} cannot move.`,
      repeated: "The same position came up a third time.",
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
export const internals = { WHITE, BLACK, legal, connected, positionKey };
