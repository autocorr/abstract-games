// The AI's judgment of a Three-Marble Chess position, for the tree search's
// win chances. Pure: no DOM.
//
// Material and a little placement, plus the mover's best capture under each
// marble they may have, averaged over the marbles: capturing the King wins,
// and another capture gains its victim less the capturer, weighed by the
// chance that the reply can recapture. The search itself sees the rest.

import { WHITE, BLACK, other, ownerOf, typeOf, pseudoMoves } from "../../common/chess/rules.js";

const PAWN = 1, HYBRID = 4, KING = 8;   // the King only as a capturer
const SCALE = 3;                       // points ahead that give odds of e to 1
const COLOURS = ["R", "Y", "B"];

// The marbles, as bits, of COLOURS for a step by (dx, dy).
const bitOf = (dx, dy) => (!dx || !dy ? 1 : Math.abs(dx) === Math.abs(dy) ? 4 : 2);
const ANY = 7;

const valueOf = (type) => (type.pawn ? PAWN : type.royal ? KING : HYBRID);
const chance = (points) => 1 / (1 + Math.exp(-points / SCALE));

// The marbles under which `by` could capture on `sq` once `gone` is vacated.
function capturers(s, sq, by, gone) {
  const r = s.board.chess, cells = s.cells;
  let bits = 0;
  for (const { rv, reach } of r.attack[by]) {
    const ray = r.rays[rv][sq];
    for (let i = 0; i < ray.length; i++) {
      const x = cells[ray[i]];
      if (!x || ray[i] === gone) continue;
      if (ownerOf(x) === by && reach[typeOf(x)] > i) {
        if (!r.types[typeOf(x)].hybrid) return ANY;
        bits |= bitOf(r.vecs[rv][0], r.vecs[rv][1]);
      }
      break;
    }
  }
  return bits;
}

// Points for `player`'s pieces, less the other's.
function standing(s, player) {
  const r = s.board.chess;
  let score = 0;
  for (let sq = 0; sq < s.cells.length; sq++) {
    const x = s.cells[sq];
    if (!x) continue;
    const type = r.types[typeOf(x)], owner = ownerOf(x);
    const rank = owner === WHITE ? r.row[sq] : 7 - r.row[sq];
    const centre = Math.min(r.col[sq], 7 - r.col[sq]) + Math.min(r.row[sq], 7 - r.row[sq]);
    const v = type.royal ? -0.15 * rank
      : type.pawn ? PAWN + 0.06 * (rank - 1) + (rank >= 5 ? 0.5 * (rank - 4) : 0)
      : HYBRID + 0.05 * centre;
    score += owner === player ? v : -v;
  }
  return score;
}

// White's chance of winning. nextBag(s): the bag the next draw is from.
export function winChance(s, nextBag) {
  const r = s.board.chess, me = s.turn, foe = other(me);
  const drawing = s.phase === "draw";
  const bag = nextBag(s).counts;
  // Chance that the marble drawn after the mover's is among `bits`. While the
  // mover is yet to draw it is taken as even, which is near enough.
  const total = bag.R + bag.Y + bag.B;
  const reply = (bits) => {
    let n = 0;
    for (let i = 0; i < 3; i++) if (bits & (1 << i)) n += drawing ? 1 / 3 : bag[COLOURS[i]] / total;
    return n;
  };
  const best = [0, 0, 0];
  for (const [from, to] of pseudoMoves(s, me)) {
    const y = s.cells[to];
    if (!y) continue;
    const mover = r.types[typeOf(s.cells[from])], victim = r.types[typeOf(y)];
    const bits = mover.hybrid ? bitOf(r.col[to] - r.col[from], r.row[to] - r.row[from]) : ANY;
    let gain = Infinity;
    if (!victim.royal) {
      gain = valueOf(victim);
      if (gain <= Math.max(0, Math.min(best[0], best[1], best[2]))) continue;
      const recapture = capturers(s, to, foe, from);
      if (recapture) gain -= reply(recapture) * valueOf(mover);
    }
    for (let i = 0; i < 3; i++) if (bits & (1 << i) && gain > best[i]) best[i] = gain;
  }
  const points = standing(s, me);
  let mine = 0;
  if (drawing) {
    for (let i = 0; i < 3; i++) mine += (bag[COLOURS[i]] / total) * chance(points + best[i]);
  } else {
    mine = chance(points + best[COLOURS.indexOf(s.colour)]);
  }
  return me === BLACK ? 1 - mine : mine;
}
