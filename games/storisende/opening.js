// Storisende's opening AI: the placements and the swap decision, by shallow
// alpha-beta searches of the positions the placements lead to. Pure: no DOM.
//
// The game is colour-symmetric, so taking Black's placement by swapping is
// worth to White exactly what replying to it is worth to Black: minus the
// value of White's best reply. White swaps when that reply would leave them
// behind, and Black looks for a placement whose best reply comes out level.
// (In self-play the first mover wins about 70% of games after random
// placements, so a strong placement mostly invites the swap.)
//
// The AI places its men as doubles (and a single if the number is odd):
// the second man of a double always goes on the first, so a placement
// spread over several plies stays one plan.
import { alphaBeta } from "../../common/ai/alphabeta.js";

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function makeOpening(game, { cheap = 1 } = {}) {
  const other = (p) => 3 - p;

  // The value for p of playing on from s with `first` to move, the men
  // still unplaced left out: the mean of searches d and d+1 plies deep,
  // which evens out the mover's edge at odd depths.
  function value(s, p, first, d) {
    const t = game.clone(s);
    t.phase = "play";
    t.left = 0;
    t.turn = first;
    let sum = 0;
    for (const depth of [d, d + 1]) {
      const stats = {};
      alphaBeta(game, t, { timeMs: 1e9, maxDepth: depth, stats });
      sum += first === p ? stats.score : -stats.score;
    }
    return sum / 2;
  }

  function place(s, list) {
    const c = game.clone(s);
    for (const id of list) game.applyMove(c, [id]);
    return c;
  }

  // Vacant cells, nearest the centre first (so a scan cut short by time has
  // tried the likelier ones).
  function vacant(s) {
    const cells = s.board.cells.filter((c) => !s.owner[c.id]);
    const d = ({ coord: { q, r } }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    return cells.sort((a, b) => d(a) - d(b)).map((c) => c.id);
  }

  // The stacks still to place: doubles, then a single if odd.
  const stacks = (left) => [...Array(left >> 1).fill(2), ...(left & 1 ? [1] : [])];

  // The second placer's (s.turn's) men left, each stack greedily on its best
  // vacant cell, valued for the placer, who then moves second. -> { list, v }
  function reply(s, { deadline = Infinity, d = cheap } = {}) {
    const p = s.turn, first = other(p);
    let t = s, list = [], v = 0;
    for (const h of stacks(s.left)) {
      let bestC = -1, bestV = -Infinity;
      for (const c of vacant(t)) {
        const cv = value(place(t, Array(h).fill(c)), p, first, d);
        if (cv > bestV) { bestV = cv; bestC = c; }
        if (now() > deadline) break;
      }
      const add = Array(h).fill(bestC);
      list = list.concat(add);
      t = place(t, add);
      v = bestV;
    }
    return { list, v, t };
  }

  // The first placement: the most even of some random ones, whose best
  // reply leaves the replier (moving second) nearest to level. By symmetry,
  // swapping is worth minus that reply's value to White, so White gains
  // least whichever they choose.
  function first(s, { deadline = Infinity, rng = Math.random } = {}) {
    let best = null;
    for (let i = 0; i < 200; i++) {
      const cells = vacant(s);
      const list = stacks(s.left).flatMap((h) => {
        const j = Math.floor(rng() * cells.length);
        return Array(h).fill(cells.splice(j, 1)[0]);
      });
      const t = place(s, list);
      const v = Math.abs(reply(t, { deadline }).v);
      if (!best || v < best.v) best = { list, v };
      if (now() > deadline) break;
    }
    return best;
  }

  function aiMove(s, { timeMs = 1000, rng = Math.random } = {}) {
    if (s.phase === "play") return null;
    // The second man of a double.
    if ((s.men - s.left) & 1) return [s.last[0]];
    const deadline = now() + timeMs;
    if (s.phase === "place2") {
      const swap = game.legalMoves(s).includes("swap");
      const r = reply(s, { deadline });
      // Swap when replying would leave White behind.
      if (swap && r.v < 0) return "swap";
      return [r.list[0]];
    }
    return [first(s, { deadline, rng }).list[0]];
  }
  return Object.assign(aiMove, { value, reply, first, place });
}
