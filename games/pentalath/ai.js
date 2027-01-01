// The AI of Pentalath: the generic search (common/ai/mcts.js) with RAVE over
// the cells, the playouts below, and forced moves. Pure: no DOM.
//
// In the search and in playouts alike, a player who can make five does so,
// and otherwise stops the opponent's five if there is one to stop.

import { SWAP } from "../../common/swap.js";
import { randInt } from "../../common/rng.js";
import { place, takeBack, makesRow } from "./rules.js";

// Cells where `player` would make five at once, could they place there now.
function rows(board, cells, player) {
  const out = [];
  for (let id = 0; id < cells.length; id++) if (!cells[id] && makesRow(board, cells, id, player)) out.push(id);
  return out;
}

// Of the legal moves, those worth a look: a winning one, or those after
// which the opponent cannot win at once, or all of them if none do that.
export function candidates(s, moves) {
  const { board, cells, turn } = s, enemy = 3 - turn;
  const win = moves.find(([id]) => makesRow(board, cells, id, turn));
  if (win) return [win];
  if (!rows(board, cells, enemy).length) return moves;
  const safe = moves.filter(([id]) => {
    const removed = place(board, cells, id, turn);
    const lost = rows(board, cells, enemy).some((n) => {
      const back = place(board, cells, n, enemy);
      if (!back) return false;
      takeBack(cells, n, enemy, back);
      return true;
    });
    takeBack(cells, id, turn, removed);
    return !lost;
  });
  return safe.length ? safe : moves;
}

// Is `id` an empty cell with the player's stones on every side?
function isEye(board, cells, id, player) {
  for (let a = 6 * id, e = a + 6; a < e; a++) if (board.nbr[a] >= 0 && cells[board.nbr[a]] !== player) return false;
  return true;
}

// Plays `s` out and returns the winner. The mover makes five, or blocks the
// opponent's, or else plays at random, but fills a cell among their own stones
// only for want of another move. (Having them also capture or save groups with
// one freedom left made the search no stronger in self-play.) Repeats
// are not looked for, as they are very rare (two cells side by side share a
// neighbor, so there is no simple ko); should stones go round in circles, the
// playout stops as a draw.
// `s.placed` is left with the player who first put a stone on each cell.
export function playout(s, rng) {
  const { board, cells } = s, { nbr, size } = board;
  const placed = s.placed = cells.slice();
  if (s.winner !== null) return s.winner;
  const order = Int16Array.from({ length: size }, (_, i) => i), eyes = [];
  // Per player, cells that may make five: all that do are listed, and those
  // listed are checked before use.
  const hot = [null, rows(board, cells, 1), rows(board, cells, 2)];
  let turn = s.turn, last = -1;   // the last stone
  let removed = null;

  const attempt = (id) => {
    if (cells[id]) return false;
    removed = place(board, cells, id, turn);
    if (!removed) return false;
    last = id;
    if (!placed[id]) placed[id] = turn;
    return true;
  };
  // Plays a cell of hot[player] that still makes five, if the mover may.
  const five = (player) => {
    const list = hot[player];
    for (let i = list.length - 1; i >= 0; i--) {
      const id = list[i];
      if (cells[id] || !makesRow(board, cells, id, player)) { list[i] = list[list.length - 1]; list.pop(); }
      else if (attempt(id)) return true;
    }
    return false;
  };
  // Lists the cells round the stone at `id` that may now make five.
  const heat = (id, player) => {
    for (let d = 0; d < 6; d++) {
      let n = nbr[6 * id + d];
      while (n >= 0 && cells[n] === player) n = nbr[6 * n + d];
      if (n >= 0 && !cells[n] && makesRow(board, cells, n, player)) hot[player].push(n);
    }
  };

  for (let ply = 0; ply < 4 * size; ply++) {
    if (five(turn)) { s.winner = turn; return turn; }
    let done = five(3 - turn);
    eyes.length = 0;
    for (let i = 0; i < size && !done; i++) {
      const j = i + randInt(rng, size - i), id = order[j];
      order[j] = order[i]; order[i] = id;
      if (cells[id]) continue;
      if (isEye(board, cells, id, turn)) eyes.push(id);
      else done = attempt(id);
    }
    for (let i = 0; i < eyes.length && !done; i++) done = attempt(eyes[i]);
    if (!done) { s.winner = 3 - turn; return s.winner; }
    heat(last, turn);
    for (const id of removed) for (const p of [1, 2]) if (makesRow(board, cells, id, p)) hot[p].push(id);
    turn = 3 - turn;
  }
  s.winner = 0;
  return 0;
}

// White's first move and Black's answer to the swap offer, from self-play (36
// games from each kind of cell): White wins most games from the center and
// the cells beside it, about half from two cells away, and few from nearer the
// edge. So White opens two cells from the center, and Black takes over anything
// nearer. Null for any other move.
export function openingMove(s, rng) {
  const out = (id) => { const { q, r } = s.board.cells[id].coord; return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); };
  if (!s.history.length) {
    const even = s.board.moves.filter(([id]) => out(id) === 2);
    return even[randInt(rng, even.length)];
  }
  return s.swapClosed === false && s.turn === 2 && out(s.last) < 2 ? SWAP : null;
}
