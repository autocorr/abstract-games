// The AI for Hordes' Realm: alpha-beta over whole turns, though an advance is
// a ply for each column (see game.js). Pure: no DOM.
//
// Every turn at a position is scored by the evaluation of the position after
// it, and the best few are searched deeper. The evaluation counts the pieces,
// and those that each player's next reinforcement would add.
//
// A turn is an array: [d, 0] reinforces, or places the first marker, and leaves
// the marker at corner d; [d, n, ...ids] advances in direction d the columns
// of n pieces up to the cells `ids`, in the order in which they can join.

import { now } from "../../common/ai/mcts.js";
import { BLACK, WHITE, reinforcements, fronts, joining, rearOf, advanceColumn, countOf, keyOf } from "./rules.js";

const WIN = 1e6;
const QUIET_LIMIT = 6;
const WEIGHTS = { piece: 100, theirs: 45, mine: 30 };   // for pieces, and those about to be added
const WIDTH = [60, 24, 16, 12, 10, 8];   // turns searched at each depth
const MAX_DEPTH = 12;
const TIMEOUT = Symbol("timeout");

// The ways to go on from a front with columns of n on one side of it, each a
// list of ids: none, one, two ... If `all`, only those that no column can join.
function extensions(lanes, front, side, n, all) {
  const next = joining(lanes, front, side, n);
  const out = all && next.length ? [] : [[]];
  for (const f of next) for (const rest of extensions(lanes, f, side, n, all)) out.push([f.id, ...rest]);
  return out;
}

function turnsOf(node, all) {
  const { board, cells, p, markers } = node, out = [];
  if (markers[p] < 0 || reinforcements(board, cells, p, markers[p]).length) {
    for (let d = 0; d < 6; d++) if (d !== markers[BLACK] && d !== markers[WHITE]) out.push([d, 0]);
    if (markers[p] < 0) return out;
  }
  for (let d = 0; d < 6; d++) {
    const lanes = fronts(board, cells, p, d);
    for (const lane of lanes) {
      for (const front of lane) {
        for (let n = 1; n <= front.max; n++) {
          if (all && joining(lanes, front, -1, n).length) continue;
          for (const more of extensions(lanes, front, 1, n, all)) out.push([d, n, front.id, ...more]);
        }
      }
    }
  }
  return out;
}

// The position after a turn, with the other player to move.
function after(node, [d, n, ...ids]) {
  const { board, p } = node, cells = node.cells.slice();
  let { markers, mine, theirs, quiet } = node;
  quiet++;
  if (!n) {
    if (markers[p] >= 0) {
      const added = reinforcements(board, cells, p, markers[p]);
      for (const id of added) cells[id] = p;
      mine += added.length;
    }
    quiet = 0;
    markers = { ...markers, [p]: d };
  } else {
    for (const id of ids) {
      const captured = advanceColumn(board, cells, p, d, id, n);
      if (captured) { mine -= captured; theirs -= captured; quiet = 0; }
    }
  }
  return { board, cells, p: 3 - p, markers, mine: theirs, theirs: mine, quiet };
}

const growth = (node, p) => (node.markers[p] < 0 ? 0 : reinforcements(node.board, node.cells, p, node.markers[p]).length);

// The value of a position for the player who has just moved: `theirs` are
// their pieces, and `p` is to move. The game may be over.
function evaluate(node, ply) {
  const { p, mine, theirs, quiet } = node;
  if (!mine) return WIN - ply;
  if (!theirs) return ply - WIN;
  if (quiet >= QUIET_LIMIT) return (theirs > mine || theirs === mine && p === BLACK ? 1 : -1) * (WIN - ply);
  return WEIGHTS.piece * (theirs - mine) + WEIGHTS.mine * growth(node, 3 - p) - WEIGHTS.theirs * growth(node, p);
}

const isOver = (score) => Math.abs(score) > WIN / 2;

// The positions after `turns`, best first for the player to move at `node`.
function children(node, turns, ply) {
  return turns.map((turn) => {
    const next = after(node, turn);
    return { turn, next, score: evaluate(next, ply) };
  }).sort((a, b) => b.score - a.score);
}

function search(node, depth, ply, alpha, beta, ctx) {
  if (now() > ctx.deadline) throw TIMEOUT;
  let best = -Infinity;
  for (const { next, score } of children(node, turnsOf(node, ctx.all), ply).slice(0, WIDTH[Math.min(ply - 1, WIDTH.length - 1)])) {
    const v = depth <= 1 || isOver(score) ? score : -search(next, depth - 1, ply + 1, -beta, -alpha, ctx);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta || depth <= 1) break;   // at depth 1 they are in order
  }
  return best;
}

// The best of `turns` for the player to move.
function bestTurn(node, turns, ctx, maxDepth) {
  let list = children(node, turns, 1);
  let best = list[0];
  if (list.length === 1) return best.turn;
  list = list.slice(0, WIDTH[0]);
  for (let depth = 2; depth <= maxDepth && !isOver(best.score); depth++) {
    const scored = [];
    let alpha = -Infinity;
    try {
      for (const { turn, next, score } of list) {
        const over = !next.mine || !next.theirs || next.quiet >= QUIET_LIMIT;
        const v = over ? score : -search(next, depth - 1, 2, -Infinity, -alpha, ctx);
        scored.push({ turn, next, score: v });
        if (v > alpha) { alpha = v; best = { turn, score: v }; }
      }
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      break;   // the best so far: the last depth's best came first
    }
    list = scored.sort((a, b) => b.score - a.score);
    best = list[0];
  }
  return best.turn;
}

// Black's openings by board side, as pairs of [q, r]: the best of those tried in
// self-play in which a side now and then played a quick move instead of its best
// (without that, the games from an opening are nearly all the same). Black
// won 45-70% of 14 to 16 games from each for sides 5 and 6, but at most 30% of
// 20 for side 4, where White is ahead. Those for 7 and 8 are like them, and
// hardly tested. From most other pairs Black rarely wins.
const OPENINGS = {
  4: [[[1, -3], [1, 2]], [[1, -3], [2, 1]], [[1, -3], [-1, 3]]],
  5: [[[1, -4], [2, 2]], [[2, -4], [-2, 4]], [[1, -4], [-4, 2]], [[1, -4], [3, 1]], [[2, -4], [-4, 2]]],
  6: [[[0, -5], [5, -5]], [[1, -5], [5, -1]]],
  7: [[[0, -6], [6, -6]], [[2, -6], [-2, 6]], [[1, -6], [6, -1]]],
  8: [[[0, -7], [7, -7]], [[1, -7], [7, -1]]],
};

// A cell to place on, from an opening turned or reflected at random: one that
// goes with the piece placed already, if there is one that does.
function placement(s, rng) {
  const { board, cells } = s, out = [];
  for (const pair of OPENINGS[board.side]) {
    for (let k = 0; k < 12; k++) {
      const ids = pair.map(([q, r]) => {
        if (k >= 6) [q, r] = [r, q];
        for (let i = 0; i < k % 6; i++) [q, r] = [-r, q + r];
        return board.at(q, r);
      });
      out.push(ids, [ids[1], ids[0]]);
    }
  }
  const placed = cells.indexOf(BLACK);
  const next = placed < 0 ? out.map(([id]) => [id]) : out.filter(([id]) => id === placed).map(([, id]) => [id]);
  const from = next.length ? next : s.moves;
  return from[Math.floor(rng() * from.length)];
}

// The advance being played, found at its first ply: { key, rears }. `key` is
// the position at the start of the turn.
let plan = null;

export function aiMove(s, { timeMs = 1000, iterations = Infinity, rng = Math.random } = {}) {
  if (s.winner !== null || s.moves.length === 1) return s.moves[0] ?? null;
  const { board, cells, turn, front } = s;
  if (s.phase === "place") return placement(s, rng);
  const startKey = [...s.seen].at(-1);
  if (!front || !plan || plan.key !== startKey) {
    const q = 3 - turn;
    const node = { board, cells, p: turn, markers: s.markers, mine: countOf(board, cells, turn), theirs: countOf(board, cells, q), quiet: s.quiet };
    let turns;
    if (front) {
      const { dir, n, low, high } = front, lanes = fronts(board, cells, turn, dir);
      const down = extensions(lanes, low, -1, n, s.all), up = extensions(lanes, high, 1, n, s.all);
      turns = down.flatMap((a) => up.map((b) => [dir, n, ...a, ...b]));
    } else turns = turnsOf(node, s.all);
    if (s.phase === "play") {
      turns = turns.filter((t) => {
        const next = after(node, t);
        return !next.mine || !next.theirs || !s.seen.has(keyOf(next.cells, next.p, next.markers));
      });
    }
    // Under an iteration budget (tests), a look one turn ahead.
    const best = bestTurn(node, turns, { all: s.all, deadline: now() + timeMs }, iterations < 1000 ? 1 : MAX_DEPTH);
    const [d, n, ...ids] = best;
    if (!n) return s.moves.find((m) => m[0] >= board.count && board.cells[m.at(-1)].tags.corner === d);
    plan = { key: startKey, rears: ids.map((id) => rearOf(board, id, d, n)) };
    if (!front) return [plan.rears[0], board.nbr[ids[0] * 6 + d]];
  }
  return s.moves.find((m) => plan.rears.includes(m[0])) ?? "done";
}
