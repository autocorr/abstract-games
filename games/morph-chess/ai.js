// The AI of Morph Chess: an alpha-beta search over whole turns (a
// figurine and a move together), on a board of its own that it plays moves
// on and takes them back from. Pure: no DOM.
//
// The King is what the search is built around. Whether a side could capture
// the enemy King is one walk out from its square, giving the figurines that
// would do it, so
// - a side that can capture the King has won, without searching;
// - a turn after which the opponent could capture the King is never tried,
//   and a side with no other turn has lost (as has one with no move);
// - a side whose King is in danger whichever figurine it takes must answer
//   that: such positions are searched a turn deeper, and the captures-only
//   search at the leaves looks at all their turns.
// Otherwise it is usual: iterative deepening, principal variation search
// with late move reductions, a transposition table (kept between searches,
// so choosing the move goes on from choosing the figurine), and killer and
// history ordering.
//
// Figurines are bits: Rook 1, Knight 2, Bishop 4. A turn is packed as
// from | to << 6 | figurine << 12. Squares are the board's cell ids.

import { ownerOf, typeOf } from "../../common/chess/rules.js";
import { seededRng } from "../../common/rng.js";

const ALL = 7;
const FIGURINES = ["R", "N", "B"];
export const bitOf = (figurine) => 1 << FIGURINES.indexOf(figurine);
export const figurineOfBit = (bit) => FIGURINES[bit >> 1];
// The bag after `fig` is taken from it: all three go back after the last.
const after = (bag, fig) => (bag & ~fig) || ALL;

// Pieces: kind | side << 2, side 0 White and 1 Black.
const PAWN = 1, HYBRID = 2, KING = 3;

const MATE = 1000000, MATED = MATE - 1000;   // beyond MATED: won or lost
const MAX_PLY = 100;
const FIFTY = 100;
const EXACT = 1, LOWER = 2, UPPER = 3;
const TT_BITS = 18, TT_MASK = (1 << TT_BITS) - 1;   // 16 bytes an entry: 4 MB

// Centipawns.
const PAWN_VALUE = 100, HYBRID_VALUE = 450;
const EXPOSURE = 5;    // an empty square on a line to the King, with all 7 enemy Hybrids
const TEMPO = 15;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

// Thrown when time runs out. The search's board is then left as it stands,
// with turns still played on it, and is not used again.
class Timeout extends Error {}

// Tables shared by every search: squares are numbered by `board`.
let T = null;
function tables(board) {
  if (T && T.board === board) return T;
  const at = (c, r) => (c < 0 || r < 0 || c > 7 || r > 7 ? -1 : board.at(c, r));
  const col = board.cells.map((c) => c.coord.col), row = board.cells.map((c) => c.coord.row);
  const ray = (sq, dx, dy) => {
    const out = [];
    for (let k = 1, to; (to = at(col[sq] + k * dx, row[sq] + k * dy)) >= 0; k++) out.push(to);
    return out;
  };
  const steps = (vecs) => board.cells.map((_, sq) => vecs.map(([x, y]) => at(col[sq] + x, row[sq] + y)).filter((to) => to >= 0));
  const lines = (vecs) => board.cells.map((_, sq) => vecs.map(([x, y]) => ray(sq, x, y)).filter((l) => l.length));
  const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  // Piece-square values for the side, positive for either.
  const psq = Array.from({ length: 8 }, () => new Int32Array(64));
  for (let sq = 0; sq < 64; sq++) {
    const centre = Math.min(col[sq], 7 - col[sq]) + Math.min(row[sq], 7 - row[sq]);
    for (const side of [0, 1]) {
      const rank = side ? 7 - row[sq] : row[sq];
      psq[PAWN | side << 2][sq] = PAWN_VALUE + [0, 0, 4, 10, 25, 60, 130, 0][rank] + (rank < 5 && col[sq] > 1 && col[sq] < 6 ? 4 * (rank - 1) : 0);
      psq[HYBRID | side << 2][sq] = HYBRID_VALUE + 5 * centre;
      psq[KING | side << 2][sq] = -8 * rank;
    }
  }
  // Zobrist keys, as two 32-bit halves.
  const rng = seededRng(1);
  const keys = (n) => Int32Array.from({ length: n }, () => rng() * 4294967296);
  T = {
    board, col, row, psq,
    ortho: lines(ORTHO), diag: lines(DIAG),
    knight: steps([[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]),
    king: steps([...ORTHO, ...DIAG]),
    // Where a side's Pawn on sq captures; and so where the other's attack from.
    pawn: [steps([[-1, 1], [1, 1]]), steps([[-1, -1], [1, -1]])],
    ahead: [board.cells.map((_, sq) => at(col[sq], row[sq] + 1)), board.cells.map((_, sq) => at(col[sq], row[sq] - 1))],
    z1: keys(8 * 64), z2: keys(8 * 64), zs1: keys(80), zs2: keys(80),
    tt1: new Int32Array(1 << TT_BITS), ttMove: new Int32Array(1 << TT_BITS),
    ttScore: new Int32Array(1 << TT_BITS), ttInfo: new Int32Array(1 << TT_BITS),
  };
  return T;
}

// A search on the position `s` of the game (at either ply of a turn).
function makeSearch(s) {
  const t = tables(s.board);
  const { psq, ortho, diag, knight, king, pawn, ahead, row, z1, z2, zs1, zs2 } = t;
  const cells = new Uint8Array(64);
  const kings = [-1, -1], hybrids = [0, 0];
  let score = 0;   // piece-square total, White's less Black's
  let h1 = 0, h2 = 0;
  let side = s.turn - 1, bag = 0, ep = s.ep, clock = s.clock;

  function set(sq, x) {
    const y = cells[sq];
    if (y) {
      score -= y >> 2 ? -psq[y][sq] : psq[y][sq];
      h1 ^= z1[y * 64 + sq]; h2 ^= z2[y * 64 + sq];
      if ((y & 3) === HYBRID) hybrids[y >> 2]--;
    }
    cells[sq] = x;
    if (x) {
      score += x >> 2 ? -psq[x][sq] : psq[x][sq];
      h1 ^= z1[x * 64 + sq]; h2 ^= z2[x * 64 + sq];
      if ((x & 3) === HYBRID) hybrids[x >> 2]++;
      else if ((x & 3) === KING) kings[x >> 2] = sq;
    }
  }
  const types = s.board.chess.types;
  const kindOf = (x) => {
    const type = types[typeOf(x)];
    return (type.pawn ? PAWN : type.royal ? KING : HYBRID) | (ownerOf(x) - 1) << 2;
  };
  for (let sq = 0; sq < 64; sq++) if (s.cells[sq]) set(sq, kindOf(s.cells[sq]));
  for (const f of FIGURINES) if (s.bag.counts[f]) bag |= bitOf(f);
  // In the move phase the figurine is out of the bag: put it back, and keep
  // the root to turns with it.
  const held = s.phase === "move" ? bitOf(s.figurines[s.turn]) : 0;
  bag |= held;

  const key1 = () => h1 ^ zs1[side | bag << 1] ^ (ep >= 0 ? zs1[16 + ep] : 0);
  const key2 = () => h2 ^ zs2[side | bag << 1] ^ (ep >= 0 ? zs2[16 + ep] : 0);

  // The figurines with which side `by` could capture on sq (ALL if a Pawn or
  // King could).
  function attackers(sq, by) {
    const h = HYBRID | by << 2, own = by << 2;
    for (const from of pawn[by ^ 1][sq]) if (cells[from] === (PAWN | own)) return ALL;
    for (const from of king[sq]) if (cells[from] === (KING | own)) return ALL;
    let bits = 0;
    for (const line of ortho[sq]) {
      for (let i = 0; i < line.length; i++) {
        const x = cells[line[i]];
        if (x) { if (x === h) bits |= 1; break; }
      }
      if (bits) break;
    }
    for (const from of knight[sq]) if (cells[from] === h) { bits |= 2; break; }
    for (const line of diag[sq]) {
      for (let i = 0; i < line.length; i++) {
        const x = cells[line[i]];
        if (x) { if (x === h) bits |= 4; break; }
      }
      if (bits & 4) break;
    }
    return bits;
  }

  // The turns of the side to move, appended to `out`: all, or only captures
  // and promotions.
  function generate(out, noisy) {
    const own = side, last = side ? 0 : 7;
    for (let from = 0; from < 64; from++) {
      const x = cells[from];
      if (!x || x >> 2 !== own) continue;
      const kind = x & 3;
      if (kind === HYBRID) {
        for (let fig = 1; fig <= 4; fig <<= 2) {
          if (!(bag & fig)) continue;
          for (const line of fig === 1 ? ortho[from] : diag[from]) {
            for (let i = 0; i < line.length; i++) {
              const to = line[i], y = cells[to];
              if (!y) { if (!noisy) out.push(from | to << 6 | fig << 12); continue; }
              if (y >> 2 !== own) out.push(from | to << 6 | fig << 12);
              break;
            }
          }
        }
        if (bag & 2) {
          for (const to of knight[from]) {
            const y = cells[to];
            if (y ? y >> 2 !== own : !noisy) out.push(from | to << 6 | 2 << 12);
          }
        }
        continue;
      }
      const each = (to) => {
        for (let fig = 1; fig <= 4; fig <<= 1) if (bag & fig) out.push(from | to << 6 | fig << 12);
      };
      if (kind === KING) {
        for (const to of king[from]) {
          const y = cells[to];
          if (y ? y >> 2 !== own : !noisy) each(to);
        }
        continue;
      }
      for (const to of pawn[own][from]) {
        const y = cells[to];
        if (y ? y >> 2 !== own : to === ep) each(to);
      }
      const one = ahead[own][from];
      if (one >= 0 && !cells[one]) {
        if (!noisy || row[one] === last) each(one);
        const two = ahead[own][one];
        if (!noisy && row[from] === (own ? 6 : 1) && !cells[two]) each(two);
      }
    }
    return out;
  }

  // Play a turn; unplay() takes the last back.
  const stack = [];
  function play(turn) {
    const from = turn & 63, to = turn >> 6 & 63, fig = turn >> 12;
    const x = cells[from], y = cells[to];
    let epAt = -1, epPiece = 0;
    const isPawn = (x & 3) === PAWN;
    if (isPawn && to === ep && !y) {   // the Pawn passed stands behind ep
      epAt = ahead[side ^ 1][to];
      epPiece = cells[epAt];
    }
    stack.push(from, to, x, y, epAt, epPiece, ep, bag, clock, kings[y >> 2]);
    if (epAt >= 0) set(epAt, 0);
    set(from, 0);
    set(to, isPawn && row[to] === (side ? 0 : 7) ? HYBRID | side << 2 : x);
    ep = isPawn && Math.abs(row[to] - row[from]) === 2 ? ahead[side][from] : -1;
    clock = y || isPawn ? 0 : clock + 1;
    bag = after(bag, fig);
    side ^= 1;
  }
  function unplay() {
    side ^= 1;
    stack.pop();
    clock = stack.pop(); bag = stack.pop(); ep = stack.pop();
    const epPiece = stack.pop(), epAt = stack.pop(), y = stack.pop(), x = stack.pop(), to = stack.pop(), from = stack.pop();
    set(to, y);
    set(from, x);
    if (epAt >= 0) set(epAt, epPiece);
  }

  // Could the side to move capture the King now?
  const canWin = () => (attackers(kings[side ^ 1], side) & bag) !== 0;
  // Is the King of the side to move in danger whichever figurine it takes
  // (were it to change nothing else)?
  function pressed() {
    const bits = attackers(kings[side], side ^ 1);
    if (!bits) return false;
    for (let fig = 1; fig <= 4; fig <<= 1) if (bag & fig && !(bits & after(bag, fig))) return false;
    return true;
  }

  // Empty squares on the lines to a King: each is a way in for Hybrids.
  function exposure(sq) {
    let n = 0;
    for (const line of ortho[sq]) for (let i = 0; i < line.length && !cells[line[i]]; i++) n++;
    for (const line of diag[sq]) for (let i = 0; i < line.length && !cells[line[i]]; i++) n++;
    return n;
  }
  function evaluate() {
    const v = score
      - EXPOSURE * (exposure(kings[0]) * hybrids[1] - exposure(kings[1]) * hybrids[0]) / 7;
    return Math.round(side ? -v : v) + TEMPO;
  }

  return {
    cells, generate, play, unplay, canWin, pressed, evaluate, held,
    // After play(): did that turn leave its own King to be captured?
    hanging: canWin,
    get side() { return side; }, get bag() { return bag; }, get clock() { return clock; },
    key1, key2,
  };
}

// All turns of the position `s` as [figurine, from, to], for tests.
export function turns(s) {
  const p = makeSearch(s);
  return p.generate([], false).filter((m) => !p.held || m >> 12 === p.held)
    .map((m) => [figurineOfBit(m >> 12), m & 63, m >> 6 & 63]);
}

// The two halves of the search's key for the position `s`, for tests.
export function positionKeys(s) {
  const p = makeSearch(s);
  return [p.key1(), p.key2()];
}

// The best turn found from `s`, { figurine, from, to, score, depth, nodes },
// or null without a legal one. Depth 1 is always finished; deeper ones stop
// at `timeMs` or `maxNodes`.
export function searchTurn(s, { timeMs = 1000, maxNodes = Infinity, rng = Math.random } = {}) {
  const p = makeSearch(s), t = T, { cells } = p;
  const root = p.generate([], false).filter((m) => !p.held || m >> 12 === p.held);
  if (!root.length) return null;
  const unpack = (m, more) => ({ figurine: figurineOfBit(m >> 12), from: m & 63, to: m >> 6 & 63, ...more });
  const kingSq = cells.indexOf(KING | (p.side ^ 1) << 2);
  const win = root.find((m) => (m >> 6 & 63) === kingSq);
  if (win !== undefined) return unpack(win, { score: MATE, depth: 0, nodes: 0 });

  const deadline = now() + Math.max(0, timeMs);
  let nodes = 0, limited = false, rootDepth = 1;
  const tick = () => {
    nodes++;
    if (limited && ((nodes & 1023) === 0 && now() > deadline || nodes > maxNodes)) throw new Timeout();
  };
  const killers = new Int32Array(2 * (MAX_PLY + 1));
  const history = new Int32Array(2 * 8 * 64);   // by side, figurine and target
  const slot = (m) => (p.side << 9) | (m >> 12) << 6 | (m >> 6 & 63);
  // Positions on the way here, for repetition: those of the game since the
  // last capture or Pawn move, then the search's own.
  const path = new Set(pastKeys(s));
  const pathKey = () => p.key1() * 4294967296 + (p.key2() >>> 0);

  const VALUES = [0, 1, 5, 9];
  function order(list, best, ply) {
    const k1 = killers[2 * ply], k2 = killers[2 * ply + 1];
    const scored = list.map((m) => {
      const x = cells[m & 63] & 3, y = cells[m >> 6 & 63] & 3;
      return { m, v: m === best ? 2e9 : y ? 1.5e9 + 100 * VALUES[y] - VALUES[x] : m === k1 ? 1.2e9 : m === k2 ? 1.1e9 : history[slot(m)] };
    });
    return scored.sort((a, b) => b.v - a.v);
  }

  function quiesce(alpha, beta, ply, qply) {
    tick();
    if (p.canWin()) return MATE - ply - 1;
    const must = qply < 6 && ply < MAX_PLY && p.pressed();
    let best = -(MATE - ply - 2);
    if (!must) {
      best = p.evaluate();
      if (best >= beta || ply >= MAX_PLY) return best;
      if (best > alpha) alpha = best;
    }
    const stand = best;
    for (const { m } of order(p.generate([], !must), 0, ply)) {
      const y = cells[m >> 6 & 63] & 3;
      if (!must && stand + (y === HYBRID ? HYBRID_VALUE : 2 * PAWN_VALUE) + 150 < alpha && (cells[m & 63] & 3) !== PAWN) continue;
      p.play(m);
      if (p.hanging()) { p.unplay(); continue; }
      const v = -quiesce(-beta, -alpha, ply + 1, qply + 1);
      p.unplay();
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  const toTT = (v, ply) => (v > MATED ? v + ply : v < -MATED ? v - ply : v);
  const fromTT = (v, ply) => (v > MATED ? v - ply : v < -MATED ? v + ply : v);

  function search(depth, alpha, beta, ply) {
    if (p.canWin()) return MATE - ply - 1;
    if (p.clock >= FIFTY) return 0;
    const key = pathKey();
    if (path.has(key)) return 0;
    const must = p.pressed();
    if (must && ply < 2 * rootDepth + 4) depth++;
    if (depth <= 0 || ply >= MAX_PLY) return quiesce(alpha, beta, ply, 0);
    tick();
    const at = p.key1() & TT_MASK, check = p.key2();
    let best0 = 0;
    if (t.tt1[at] === check && t.ttInfo[at]) {
      best0 = t.ttMove[at];
      if (t.ttInfo[at] >> 2 >= depth) {
        const v = fromTT(t.ttScore[at], ply), flag = t.ttInfo[at] & 3;
        if (flag === EXACT || (flag === LOWER && v >= beta) || (flag === UPPER && v <= alpha)) return v;
      }
    }
    const alpha0 = alpha;
    let best = -(MATE - ply - 2), bestMove = 0, tried = 0;
    path.add(key);
    for (const { m } of order(p.generate([], false), best0, ply)) {
      const quiet = !cells[m >> 6 & 63];
      const h = slot(m);
      p.play(m);
      if (p.hanging()) { p.unplay(); continue; }
      tried++;
      let v;
      if (tried === 1) {
        v = -search(depth - 1, -beta, -alpha, ply + 1);
      } else {
        const cut = quiet && !must && depth >= 3 && tried > 6 ? (tried > 24 ? 2 : 1) : 0;
        v = -search(depth - 1 - cut, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && cut) v = -search(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && v < beta) v = -search(depth - 1, -beta, -alpha, ply + 1);
      }
      p.unplay();
      if (v > best) { best = v; bestMove = m; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (quiet) {
          if (killers[2 * ply] !== m) { killers[2 * ply + 1] = killers[2 * ply]; killers[2 * ply] = m; }
          history[h] = Math.min(1e9, history[h] + depth * depth);
        }
        break;
      }
    }
    path.delete(key);
    t.tt1[at] = check;
    t.ttMove[at] = bestMove;
    t.ttScore[at] = toTT(best, ply);
    t.ttInfo[at] = Math.min(depth, 200) << 2 | (best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT);
    return best;
  }

  // The root: turns that leave the King to be captured come last, played
  // only when there is nothing else.
  for (let i = root.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [root[i], root[j]] = [root[j], root[i]];
  }
  const safe = root.filter((m) => {
    p.play(m);
    const ok = !p.hanging();
    p.unplay();
    return ok;
  });
  if (!safe.length) return unpack(root[0], { score: -MATE, depth: 0, nodes: 0 });
  const at = p.key1() & TT_MASK;
  let list = order(safe, t.tt1[at] === p.key2() ? t.ttMove[at] : 0, 0).map(({ m }) => m);
  let best = list[0], score = 0, done = 0;
  path.add(pathKey());
  for (let depth = 1; depth < MAX_PLY; depth++) {
    limited = depth > 1;
    rootDepth = depth;
    let alpha = -Infinity, top = 0;
    try {
      for (const m of list) {
        p.play(m);
        let v;
        if (alpha === -Infinity) v = -search(depth - 1, -MATE, MATE, 1);
        else {
          v = -search(depth - 1, -alpha - 1, -alpha, 1);
          if (v > alpha) v = -search(depth - 1, -MATE, -alpha, 1);
        }
        p.unplay();
        if (v > alpha) { alpha = v; top = m; }
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // The previous best was searched first, so anything better is real.
      if (top) { best = top; score = alpha; }
      break;
    }
    best = top;
    score = alpha;
    done = depth;
    list = [top, ...list.filter((m) => m !== top)];
    if (!p.held) {   // for the search that follows, once the figurine is taken
      t.tt1[at] = p.key2();
      t.ttMove[at] = top;
      t.ttScore[at] = score;
      t.ttInfo[at] = depth << 2 | EXACT;
    }
    if (Math.abs(score) > MATED || list.length === 1 || now() > deadline || nodes > maxNodes) break;
  }
  return unpack(best, { score, depth: done, nodes });

  // The search's keys of the game's positions, read back from s.seen.
  function pastKeys(state) {
    return state.seen.slice(0, -1).map((text) => {
      const [, turn, , epText, figurines] = text.slice(64).split("|");
      const past = {
        ...state, phase: "draw", turn: Number(turn), ep: Number(epText.split(",")[0]),
        cells: Uint8Array.from(text.slice(0, 64), (c) => c.charCodeAt(0)),
        bag: { counts: Object.fromEntries(FIGURINES.map((f) => [f, figurines.includes(f) ? 1 : 0])) },
      };
      const q = makeSearch(past);
      return q.key1() * 4294967296 + (q.key2() >>> 0);
    });
  }
}
