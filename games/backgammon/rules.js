// Backgammon checker play over raw positions. Pure: no DOM.
//
// A player's position is an Int8Array of 26 in their own numbering: [0]
// borne off, [1..24] points (they move from 24 towards 1), [25] the bar.
// The opponent's point i is the player's 25 - i.

export const BAR = 25, OFF = 0, CHECKERS = 15;

// The starting position in the mover's numbering (the same for both).
export const START = { 24: 2, 13: 5, 8: 3, 6: 5 };

export function startPosition() {
  const a = new Int8Array(26);
  for (const [i, n] of Object.entries(START)) a[i] = n;
  return a;
}

// Where a checker of `me` on `from` lands with die d, or -1 if it can't move.
export function target(me, opp, from, d) {
  if (!me[from] || (me[BAR] && from !== BAR)) return -1;
  const to = from - d;
  if (to >= 1) return opp[25 - to] >= 2 ? -1 : to;
  // Bearing off: every checker home, and a die larger than needed only
  // from the highest occupied point.
  for (let i = 7; i <= BAR; i++) if (me[i]) return -1;
  if (to < 0) for (let i = from + 1; i <= 6; i++) if (me[i]) return -1;
  return OFF;
}

// Move a checker; returns whether it hit a blot.
export function step(me, opp, from, to) {
  me[from]--;
  me[to]++;
  if (to !== OFF && opp[25 - to] === 1) {
    opp[25 - to] = 0;
    opp[BAR]++;
    return true;
  }
  return false;
}

export function unstep(me, opp, from, to, hit) {
  me[to]--;
  me[from]++;
  if (hit) { opp[BAR]--; opp[25 - to] = 1; }
}

// The most of `dice` that can be played, stopping early once all can. Equal
// dice are played from non-increasing points (any order of equal steps can
// be rearranged so), at most `maxFrom`.
export function maxPlayable(me, opp, dice, maxFrom = BAR) {
  if (!dice.length) return 0;
  let best = 0;
  const doubles = dice.every((d) => d === dice[0]);
  for (let k = 0; k < dice.length; k++) {
    const d = dice[k];
    if (dice.indexOf(d) !== k) continue;
    const rest = dice.slice(0, k).concat(dice.slice(k + 1));
    for (let from = doubles ? maxFrom : BAR; from >= 1; from--) {
      const to = target(me, opp, from, d);
      if (to < 0) continue;
      const hit = step(me, opp, from, to);
      const n = 1 + maxPlayable(me, opp, rest, doubles ? from : BAR);
      unstep(me, opp, from, to, hit);
      if (n > best) {
        best = n;
        if (best === dice.length) return best;
      }
    }
  }
  return best;
}

// The legal steps with `dice` left: [{ from, to, die }], one per (from, to),
// each starting a sequence that plays the most dice. If only one of two
// different dice can be played, it must be the larger when possible. A
// bearing-off step two dice could make uses the smaller.
export function legalSteps(me, opp, dice) {
  const most = maxPlayable(me, opp, dice);
  if (!most) return [];
  let out = [];
  for (let k = 0; k < dice.length; k++) {
    const d = dice[k];
    if (dice.indexOf(d) !== k) continue;
    const rest = dice.slice(0, k).concat(dice.slice(k + 1));
    for (let from = BAR; from >= 1; from--) {
      const to = target(me, opp, from, d);
      if (to < 0) continue;
      const hit = step(me, opp, from, to);
      const n = 1 + maxPlayable(me, opp, rest);
      unstep(me, opp, from, to, hit);
      if (n === most) out.push({ from, to, die: d });
    }
  }
  if (most === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const high = Math.max(...dice);
    if (out.some((m) => m.die === high)) out = out.filter((m) => m.die === high);
  }
  const seen = new Map();
  for (const m of out) {
    const key = m.from * 32 + m.to;
    const was = seen.get(key);
    if (!was || m.die < was.die) seen.set(key, m);
  }
  return [...seen.values()];
}

// The dice a roll plays: doubles four times.
export const diceOf = (a, b) => (a === b ? [a, a, a, a] : [a, b]);

const keyOf = (me, opp) => me.join(",") + "|" + opp.join(",");

// Every distinct result of playing `dice` in full (as far as the rules
// allow): [{ steps: [{ from, to, die }], me, opp }], `me` and `opp` new
// arrays. With no legal step, one result with no steps.
export function plays(me, opp, dice) {
  const out = new Map();
  const seen = new Set();
  const walk = (m, o, left, steps) => {
    const legal = left.length ? legalSteps(m, o, left) : [];
    if (!legal.length) {
      const key = keyOf(m, o);
      if (!out.has(key)) out.set(key, { steps, me: m.slice(), opp: o.slice() });
      return;
    }
    for (const s of legal) {
      const m2 = m.slice(), o2 = o.slice();
      step(m2, o2, s.from, s.to);
      const rest = left.slice();
      rest.splice(rest.indexOf(s.die), 1);
      const key = keyOf(m2, o2) + "|" + rest.join("");
      if (seen.has(key)) continue;
      seen.add(key);
      walk(m2, o2, rest, [...steps, s]);
    }
  };
  walk(me, opp, dice, []);
  return [...out.values()];
}

export function pips(me) {
  let n = 0;
  for (let i = 1; i <= BAR; i++) n += i * me[i];
  return n;
}

// "single", "gammon" or "backgammon" for a win over `loser`.
export function winKind(loser) {
  if (loser[OFF]) return "single";
  for (let i = 19; i <= BAR; i++) if (loser[i]) return "backgammon";
  return "gammon";
}

export const KIND_POINTS = { single: 1, gammon: 2, backgammon: 3 };
