// Slither's AI: alpha-beta over whole turns, on an evaluation by shortest
// paths. Pure: no DOM.
//
// Random playouts say little about Slither, where a stone's move and a
// placement together make or break a connection, so nothing is played out.
// Each side's distance is the least number of stones it still has to place
// for a chain between its edges, going orthogonally over its own stones (free)
// and empty points. The evaluation compares the two distances, and then how
// many points lie on a side's shortest and next shortest chains: a side with
// many has other ways round a block.
//
// The turns tried at a position are those whose stones land on points that
// matter: every turn is first scored by the evaluation of the position after
// it (one that wins is played at once), and the best few are searched deeper.
// Stone moves are paired only with placements near the best chains or next to
// the move, as there are too many pairs otherwise.
//
// A turn that moves a stone is two plies (see game.js). The search picks the
// whole turn at the first, and searches again for the placement at the second,
// among the placements that complete that move.

import { now } from "../../common/ai/mcts.js";
import { BLACK, brokenAt, placeable, placements, eachStoneMove } from "./rules.js";

const WIN = 1e6;
const FAR = 99;
const DISTANCE = 100;   // a stone's worth of distance, in the evaluation
const TEMPO = 50;       // the side to move is about half a stone ahead
const WIDTH = [40, 14, 10, 8, 6];   // turns searched at each depth
const MAX_DEPTH = 5;
const PAIRED = 14;      // placements tried with each stone move, at most

const TIMEOUT = Symbol("timeout");

const MAX = 19 * 19;
const fromA = new Int16Array(MAX), fromB = new Int16Array(MAX);
const here = new Int16Array(MAX * 8), next = new Int16Array(MAX * 8);

// Distances from one of p's edges: stones p must add, counting the point
// itself if it is empty. FAR where there is no way.
function flood(board, cells, p, bit, dist) {
  const { nbr } = board, goal = board.goal[p], size = cells.length;
  dist.fill(FAR, 0, size);
  let a = here, b = next, na = 0, nb = 0;
  for (let id = 0; id < size; id++) {
    if (!(goal[id] & bit)) continue;
    if (cells[id] === p) { if (dist[id] > 0) { dist[id] = 0; a[na++] = id; } }
    else if (!cells[id]) { dist[id] = 1; b[nb++] = id; }
  }
  for (let d = 0; na || nb; d++) {
    while (na) {
      const id = a[--na];
      if (dist[id] !== d) continue;
      for (let j = id * 4, e = j + 4; j < e; j++) {
        const m = nbr[j];
        if (m < 0) continue;
        if (cells[m] === p) { if (dist[m] > d) { dist[m] = d; a[na++] = m; } }
        else if (!cells[m] && dist[m] > d + 1) { dist[m] = d + 1; b[nb++] = m; }
      }
    }
    const t = a; a = b; b = t;
    na = nb; nb = 0;
  }
}

// How far p is from connecting: DISTANCE a stone, less a little for each
// point on a shortest chain or one a stone longer. `heat`, if given, gets
// each empty point's worth to p: high on short chains.
function reach(board, cells, p, heat = null) {
  flood(board, cells, p, 1, fromA);
  flood(board, cells, p, 2, fromB);
  const size = cells.length;
  let best = FAR;
  for (let id = 0; id < size; id++) {
    if (cells[id] && cells[id] !== p) continue;
    const d = fromA[id] + fromB[id] - (cells[id] ? 0 : 1);
    if (d < best) best = d;
  }
  if (best === 0) return 0;
  if (best >= FAR) return FAR * DISTANCE;
  let on = 0, near = 0;
  for (let id = 0; id < size; id++) {
    if (cells[id]) continue;
    const over = fromA[id] + fromB[id] - 1 - best;
    if (over === 0) on++;
    else if (over === 1) near++;
    if (heat && over < 4) heat[id] += 4 - over;
  }
  const ways = (on + near / 3) / best;   // points to choose from, per stone needed
  return best * DISTANCE - 40 * ways / (ways + 2);
}

// The evaluation for p, who has just completed a turn.
function evaluate(board, cells, p) {
  const mine = reach(board, cells, p);
  if (mine === 0) return WIN;
  return reach(board, cells, 3 - p) - mine - TEMPO;
}

// Turns are [from, to, placed], from and to -1 when no stone moves.
// All of p's turns worth a look, best first: [{ turn, score }]. `moved` is
// the stone move already made this turn, or null.
function turnsOf(s, cells, p, limit, deadline, moved = null) {
  const { board } = s;
  const heat = new Int16Array(cells.length);
  reach(board, cells, p, heat);
  reach(board, cells, 3 - p, heat);
  const out = [];
  const add = (from, to, id) => {
    cells[id] = p;
    out.push({ turn: [from, to, id], score: evaluate(board, cells, p) });
    cells[id] = 0;
  };
  const mend = moved ? brokenAt(board, cells, p, moved) : [];
  for (const id of placements(board, cells, p, mend)) add(-1, -1, id);
  if (moved) return out.sort((a, b) => b.score - a.score).slice(0, limit);
  const hot = [...heat.keys()].filter((id) => !cells[id] && heat[id] > 0).sort((a, b) => heat[b] - heat[a]).slice(0, PAIRED);
  const pairs = [];
  eachStoneMove(board, cells, p, s.advanced, (from, to, mends) => {
    const ids = mends.length ? placements(board, cells, p, mends) : hot.concat(board.king[to].filter((id) => !hot.includes(id)));
    // Filling the point just left is the placement on `to` alone.
    for (const id of ids) if (id !== from && !cells[id] && placeable(board, cells, p, id, mends)) pairs.push([from, to, id]);
  });
  for (let i = 0; i < pairs.length; i++) {
    if ((i & 63) === 0 && now() > deadline) throw TIMEOUT;
    const [from, to, id] = pairs[i];
    cells[from] = 0; cells[to] = p;
    add(from, to, id);
    cells[to] = 0; cells[from] = p;
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

function play(cells, p, [from, to, id]) {
  if (from >= 0) { cells[from] = 0; cells[to] = p; }
  cells[id] = p;
}
function unplay(cells, p, [from, to, id]) {
  cells[id] = 0;
  if (from >= 0) { cells[to] = 0; cells[from] = p; }
}

// The value for p, to move, searching `depth` turns.
function search(s, cells, p, depth, ply, alpha, beta, deadline) {
  if (now() > deadline) throw TIMEOUT;
  const turns = turnsOf(s, cells, p, WIDTH[Math.min(ply, WIDTH.length - 1)], deadline);
  if (!turns.length) return -evaluate(s.board, cells, 3 - p);
  if (turns[0].score >= WIN) return WIN - ply;
  if (depth <= 1) return turns[0].score;
  let best = -Infinity;
  for (const { turn } of turns) {
    play(cells, p, turn);
    let v;
    try {
      v = -search(s, cells, 3 - p, depth - 1, ply + 1, -beta, -alpha, deadline);
    } finally {
      unplay(cells, p, turn);
    }
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

export function bestTurn(s, { timeMs, iterations = Infinity }) {
  // Under an iteration budget (tests), a look one turn ahead.
  const deadline = now() + timeMs;
  const maxDepth = iterations < 1000 ? 1 : MAX_DEPTH;
  const cells = s.cells.slice(), p = s.turn;
  let turns = turnsOf(s, cells, p, WIDTH[0], Infinity, s.moved);
  if (!turns.length) return null;
  let best = turns[0];
  if (best.score >= WIN) return best.turn;
  for (let depth = 2; depth <= maxDepth; depth++) {
    const scored = [];
    let alpha = -Infinity;
    try {
      for (const { turn } of turns) {
        play(cells, p, turn);
        let v;
        try {
          v = -search(s, cells, 3 - p, depth - 1, 1, -Infinity, -alpha, deadline);
        } finally {
          unplay(cells, p, turn);
        }
        scored.push({ turn, score: v });
        if (v > alpha) { alpha = v; best = { turn, score: v }; }
      }
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      return best.turn;   // the best so far: the last depth's best came first
    }
    turns = scored.sort((a, b) => b.score - a.score);
    best = turns[0];
    if (Math.abs(best.score) > WIN / 2) break;
  }
  return best.turn;
}

export function aiMove(s, { timeMs = 1000, iterations, rng = Math.random } = {}) {
  if (s.winner !== null) return null;
  const { board, cells } = s, n = board.cols;
  const stones = cells.reduce((k, c) => k + (c ? 1 : 0), 0);
  if (!stones) return opening(n, rng);
  if (stones === 1 && s.turn !== BLACK && !s.swapClosed && central(board, cells.findIndex(Boolean))) return "swap";
  const turn = bestTurn(s, { timeMs, iterations });
  if (!turn) return null;
  const [from, to, id] = turn;
  return from >= 0 ? [from, to] : [id];
}

// With the swap in play, Black opens near an edge of the board, and White
// swaps an opening nearer the center than that. This is a rule of thumb: in
// quick self-play on 9 x 9, Black won 50-75% from every distance to the edge.
const RIM = (n) => Math.floor(n / 5);
const inset = (n, col, row) => Math.min(col, row, n - 1 - col, n - 1 - row);
const central = (board, id) => inset(board.cols, board.cells[id].coord.col, board.cells[id].coord.row) >= RIM(board.cols);
function opening(n, rng) {
  const out = [];
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (inset(n, col, row) === RIM(n) - 1) out.push([row * n + col]);
  return out[Math.floor(rng() * out.length)];
}
