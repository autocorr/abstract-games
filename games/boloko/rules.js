// Boloko's track and moves over raw positions. Pure: no DOM.
//
// The track is a 5x5 square folded into one corridor of 25 spaces, numbered
// here from 0, White's end (the whitest space), to 24, Blue's. White moves
// down the numbers and Blue up. The track is the same turned end for end.
//
// A position is { n: [null, white, blue], pin }: each player's pieces on each
// space, and per space the player with a pinned piece there (0: none). A
// space holds pieces of both sides only when the lowest is a single pinned
// piece, with all the others the enemy's on top of it.

export const WHITE = 1, BLUE = 2;
export const SPACES = 25, SIDE = 5;
export const other = (p) => 3 - p;
export const DIR = { [WHITE]: -1, [BLUE]: 1 };
export const HOME = { [WHITE]: 0, [BLUE]: SPACES - 1 };   // the end each side runs to

// The corridor, as [column, row] from the top left.
export const TRACK = [
  [0, 4], [0, 3], [0, 2], [0, 1], [0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [2, 2],
  [2, 1], [1, 1], [1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0],
];

// Pairs of spaces side by side with a wall between them.
export const WALLS = [];
for (let a = 0; a < SPACES; a++) {
  for (let b = a + 2; b < SPACES; b++) {
    if (Math.abs(TRACK[a][0] - TRACK[b][0]) + Math.abs(TRACK[a][1] - TRACK[b][1]) === 1) WALLS.push([a, b]);
  }
}

// JUMPS[p][i]: the spaces a piece of `p` on i may jump a wall to (forward).
export const JUMPS = { [WHITE]: [], [BLUE]: [] };
for (let i = 0; i < SPACES; i++) {
  JUMPS[WHITE][i] = WALLS.filter(([, b]) => b === i).map(([a]) => a);
  JUMPS[BLUE][i] = WALLS.filter(([a]) => a === i).map(([, b]) => b);
}

export function startPosition() {
  const n = [null, new Int8Array(SPACES), new Int8Array(SPACES)];
  for (let k = 0; k < SIDE; k++) {
    n[BLUE][k] = 2;
    n[WHITE][SPACES - 1 - k] = 2;
  }
  return { n, pin: new Int8Array(SPACES) };
}

export const clonePosition = ({ n, pin }) => ({ n: [null, n[1].slice(), n[2].slice()], pin: pin.slice() });

// How far a piece of `p` on i has to go to its end of the track.
export const distance = (p, i) => (p === WHITE ? i : SPACES - 1 - i);

export function pips(pos, p) {
  let sum = 0;
  for (let i = 0; i < SPACES; i++) sum += pos.n[p][i] * distance(p, i);
  return sum;
}

// May `p` land on space i? Not on two or more enemies, nor on one that is
// itself on top of a piece of yours.
export function canLand(pos, p, i) {
  const foes = pos.n[other(p)][i];
  return foes === 0 || (foes === 1 && pos.pin[i] !== p);
}

// Where the top piece of `p` on `from` can go with one die: [to, ...].
export function targets(pos, p, from, die) {
  if (!pos.n[p][from] || pos.pin[from] === p) return [];
  const out = [];
  const to = from + DIR[p] * die;
  if (to >= 0 && to < SPACES && canLand(pos, p, to)) out.push(to);
  if (die === 1) for (const j of JUMPS[p][from]) if (canLand(pos, p, j)) out.push(j);
  return out;
}

// Move the top piece of `p`; returns whether it pinned an enemy piece.
export function step(pos, p, from, to) {
  const foe = other(p), me = pos.n[p];
  me[from]--;
  if (!me[from] && pos.pin[from] === foe) pos.pin[from] = 0;
  me[to]++;
  if (!pos.n[foe][to] || pos.pin[to] === foe) return false;
  pos.pin[to] = foe;
  return true;
}

// Every step with one of `dice`: [{ from, to, die }].
export function steps(pos, p, dice) {
  const out = [];
  dice.forEach((die, k) => {
    if (dice.indexOf(die) !== k) return;
    for (let from = 0; from < SPACES; from++) for (const to of targets(pos, p, from, die)) out.push({ from, to, die });
  });
  return out;
}

// Are all of p's pieces, pinned ones too, in one group that touches p's end?
export function hasWon(pos, p) {
  const me = pos.n[p];
  let i = HOME[p], count = 0;
  while (me[i]) { count += me[i]; i -= DIR[p]; }
  return count === 2 * SIDE;
}

// Is a piece of `p` pinned on the space furthest from its end? The enemy piece
// on it is at the end of its own run, so neither ever moves again.
const lost = (pos, p) => pos.pin[HOME[other(p)]] === p;

const ALL_DICE = [1, 2, 3, 4, 5, 6];

// Can neither side ever win?
export function isDead(pos) {
  if (lost(pos, WHITE) && lost(pos, BLUE)) return true;
  return !steps(pos, WHITE, ALL_DICE).length && !steps(pos, BLUE, ALL_DICE).length;
}

// The dice a roll plays: doubles four times.
export const diceOf = (a, b) => (a === b ? [a, a, a, a] : [a, b]);

// Every distinct position `p` can stop at after one or more steps with `dice`:
// [{ first, pos, won }], `first` the step that starts on the way there.
export function plays(pos, p, dice) {
  const out = new Map(), seen = new Set();
  const walk = (at, left, first) => {
    left.forEach((die, k) => {
      if (left.indexOf(die) !== k) return;
      const rest = left.slice(0, k).concat(left.slice(k + 1));
      for (let from = 0; from < SPACES; from++) {
        for (const to of targets(at, p, from, die)) {
          const next = clonePosition(at);
          step(next, p, from, to);
          // The mover's pieces determine the position: the enemy's stay put.
          const key = String.fromCharCode(...next.n[p]);
          const walked = key + "|" + rest.join("");
          if (seen.has(walked)) continue;
          seen.add(walked);
          const start = first || { from, to, die };
          const won = hasWon(next, p);
          if (!out.has(key)) out.set(key, { first: start, pos: next, won });
          if (!won && rest.length) walk(next, rest, start);
        }
      }
    });
  };
  walk(pos, dice, null);
  return [...out.values()];
}
