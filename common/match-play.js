// Match play with the doubling cube (Backgammon, Broadcast): the score, the
// cube, the Crawford rule and the AI's cube decisions. Pure: no DOM.
//
// Games score the cube's value (times two or three for a gammon, a
// backgammon or the like, in games that have them), and the first
// player to `target` points wins the match. The cube starts each game at 1 in the middle; either
// player may double then, and afterwards only its owner, the player who last
// took. A dropped double scores the cube's value before doubling. Crawford
// rule: no doubling in the one game after a player first comes within one
// point of the match.
//
// A game spreads newMatch(target) into its state, which then holds
//   target, score: { 1, 2 }, game (its number), crawford, crawfordDone,
//   cube, owner (0: in the middle) and lastGame (the latest game's result),
// and `turn`, the player whose turn it is. It must copy `score` in clone().
// With target 1 it is a single game: no cube, and every win is worth 1.

export const MAX_CUBE = 64;
export const DOUBLE = "double", TAKE = "take", DROP = "drop";

// The Setup option, whose value is newMatch's target.
export const matchOption = {
  label: "Play",
  choices: [{ value: 1, label: "Single game" }, { value: 7, label: "7-point match" }],
  default: 1,
};

const other = (p) => 3 - p;

export function newMatch(target) {
  return {
    target,
    score: { 1: 0, 2: 0 },
    game: 1,
    crawford: false,      // this is the Crawford game
    crawfordDone: false,
    cube: 1,
    owner: 0,
    lastGame: null,       // { winner, points, score, ...details }
  };
}

export const isMatch = (s) => s.target > 1;

// May the player whose turn it is double now?
export function canDouble(s) {
  return isMatch(s) && !s.crawford && (s.owner === 0 || s.owner === s.turn) && s.cube < MAX_CUBE;
}

// The opponent of the player whose turn it is takes the double.
export function takeDouble(s) {
  s.cube *= 2;
  s.owner = other(s.turn);
}

// Score a finished game, worth `times` the cube, and record it with any
// `details` in s.lastGame. Returns whether the match is over; if not, the
// score and cube are ready for the next game, whose position the caller sets up.
export function scoreGame(s, winner, times = 1, details = {}) {
  const points = isMatch(s) ? s.cube * times : 1;
  s.score[winner] += points;
  s.lastGame = { winner, points, ...details, score: { ...s.score } };
  if (s.score[winner] >= s.target) return true;
  s.crawford = !s.crawfordDone && s.score[winner] === s.target - 1;
  if (s.crawford) s.crawfordDone = true;
  s.game++;
  s.cube = 1;
  s.owner = 0;
  return false;
}

// ---- text ------------------------------------------------------------------

export const pointsText = (n) => `${n} point${n === 1 ? "" : "s"}`;
export const scoreText = (score) => `${score[1]}–${score[2]}`;

// Log text for the end of a game in a match, after the move that ended it.
export function gameText(g, name) {
  const kind = g.kind && g.kind !== "single" ? ` (${g.kind})` : "";
  return `: ${name(g.winner)} wins ${pointsText(g.points)}${kind}, ${scoreText(g.score)}`;
}

// "Game 2, 1–0 to 7", noting the Crawford game.
export function gameHeading(s) {
  const crawford = s.crawford ? " (the Crawford game: no doubling)" : "";
  return `Game ${s.game}, ${scoreText(s.score)} to ${s.target}${crawford}`;
}

// ---- cube decisions ----------------------------------------------------------
//
// A result is worth the match-winning chances after it. `results` lists how
// the game may end, as [{ winner, times, p }] with p summing to 1; later cube
// turns are ignored. `gammons` is the share of games won double.

const tables = new Map();

// The chance of winning a match needing `a` points against `b`, with even
// games (no cube, no Crawford rule).
export function matchWinChance(a, b, gammons = 0) {
  if (a <= 0) return 1;
  if (b <= 0) return 0;
  if (!tables.has(gammons)) tables.set(gammons, new Map());
  const table = tables.get(gammons);
  const key = a * 64 + b;
  if (!table.has(key)) {
    const g = gammons, chance = (x, y) => matchWinChance(x, y, g);
    table.set(key, 0.5 * ((1 - g) * chance(a - 1, b) + g * chance(a - 2, b)) +
      0.5 * ((1 - g) * chance(a, b - 1) + g * chance(a, b - 2)));
  }
  return table.get(key);
}

// What a game won by `winner` for `points` is worth to `p`.
function equity(s, p, winner, points, gammons) {
  const away = (q) => s.target - s.score[q] - (q === winner ? points : 0);
  return matchWinChance(away(p), away(other(p)), gammons);
}

const value = (s, p, results, cube, gammons) =>
  results.reduce((a, r) => a + r.p * equity(s, p, r.winner, cube * r.times, gammons), 0);

const DOUBLE_AT = 0.66;

// Doubles that need no estimate of the game: never a cube that already wins
// the match, and always when the opponent wins it with any win. Else null.
export function obviousDouble(s) {
  const away = (q) => s.target - s.score[q];
  if (away(s.turn) <= s.cube) return false;
  if (away(other(s.turn)) <= s.cube) return true;
  return null;
}

// Should the player whose turn it is double? When winning at least DOUBLE_AT
// of games, and both a take and a drop are worth more than playing on (so not
// when too good, playing for a gammon).
export function worthDoubling(s, results, gammons = 0) {
  const p = s.turn;
  const wins = results.reduce((a, r) => a + (r.winner === p ? r.p : 0), 0);
  if (wins < DOUBLE_AT) return false;
  const take = value(s, p, results, 2 * s.cube, gammons), drop = equity(s, p, p, s.cube, gammons);
  return Math.min(take, drop) > value(s, p, results, s.cube, gammons);
}

// Should their opponent take the double? When that is worth at least dropping.
export function worthTaking(s, results, gammons = 0) {
  const d = s.turn, r = other(d);
  return value(s, r, results, 2 * s.cube, gammons) >= equity(s, r, d, s.cube, gammons);
}
