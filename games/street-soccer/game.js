// Street Soccer: Corné van Moorsel's soccer game (Cwali). Pure: no DOM.
//
// An 8x12 board: a 6x10 field inside the lines (files b-g, ranks 2-11)
// with one row of squares around it, where players may also go. Blue
// defends the goal below rank 1 (d1 and e1 are the goal mouth, cells no
// player enters) and attacks the one at d12/e12; Vermilion the reverse. Each
// team has a goalie and four outfielders.
//
// Setup: Blue places its five players one at a time ([cell]), goalie
// first, then Vermilion does. The goalie goes on one of the two squares in front
// of its goal (FRONT); no one else may. At least one outfielder goes on the
// team's half of the center circle (CIRCLE), at least one more in its own
// half and at least one in the other half, and none on the opponent's half
// of the circle.
//
// Kick-off: each team rolls a die (chance plies; ties roll again). The
// higher roll kicks the ball from one of its players on its half of the
// circle, as many squares as the difference ([kicker, dest]); it may not
// score. That is its first turn; the turns then alternate, a "minute" being
// one turn each.
//
// A turn: roll the die, then move one player exactly that many orthogonal
// steps, never onto a player or a goal cell and never entering a square
// twice ([from, to]). A player who reaches the ball stops there and kicks
// it ([from, ball, dest]): the ball flies straight in any of 8 directions
// for the unused steps + 1, may bend 45 degrees once, and may not enter an
// opponent's square. Reaching a teammate is a pass: the ball goes on from
// there in any direction (with a new bend) for its remaining squares + 1.
// It must use up its squares exactly and stop on an empty square, unless
// it scores: it enters the opponent's goal from one of the two squares in
// front of it. A move's result depends only on where the player and the
// ball end, so moves name those and not the routes. With no move, "pass".
//
// Anti kill-joy rules, checked on the position after a move:
//   - only a team's goalie may end on the squares in front of its goal; a
//     player who kicks from there then shifts one square away from that
//     goal, else one square toward the nearer sideline, else two toward
//     the other (if none is free, the kick is not allowed);
//   - at most one of a team's outfielders in its own penalty area (BOX,
//     the 2x2 squares in front of its goal);
//   - the mover's players may not shut the ball into a region touching
//     fewer than three edges of the board, and each team must keep an
//     orthogonal path of empty squares from one of its players to the ball.
//
// After a goal the conceding team's turn is a restart: it places its
// goalie on a square in front of its goal ([cell]), rolls (1s are rolled
// again, so 2-6), and kicks the ball from the goalie that many squares.
//
// The game lasts 25 minutes (50 turns). A tie goes to up to 10 more
// minutes in which the next goal wins; failing one, the team that scored
// last wins, and with no goals at all the game is a draw.

import { squareBoard } from "../../common/board/square.js";
import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel, ROLL_PREFIX } from "../../common/dice.js";

const BLUE = 1, VERMILION = 2;
const COLS = 8, ROWS = 12, SIZE = COLS * ROWS;
const REGULATION = 50, EXTRA = 20;   // coach turns: 25 minutes, then up to 10
const TEAM = 5;                      // pieces per team; piece 0 of each is the goalie
const PASS = "pass";

const BLUE_FILL = "#2f6bd6", VERMILION_FILL = "#e2492f";
const PLAYERS = {
  [BLUE]: { name: "Blue", fill: BLUE_FILL, mark: "#ffffff" },
  [VERMILION]: { name: "Vermilion", fill: VERMILION_FILL, mark: "#ffffff" },
};
const OUTLINE = "#0e0f13";
// The last move's trails: the runner's in its team's color and the ball's
// in white, both see-through so they stay lighter than the pieces.
const translucent = (hex, alpha) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${alpha})`;
const TRAIL = { [BLUE]: translucent(BLUE_FILL, 0.6), [VERMILION]: translucent(VERMILION_FILL, 0.6) };
const BALL_TRAIL = "rgba(255, 255, 255, 0.65)";

const colorSchemes = {
  // A checked pitch, floodlit at night (with the dark theme).
  pitch: {
    name: "Pitch",
    cellFill: (cell) => (cell.tags.dark ? "#5da540" : "#6cb64d"),
    line: "rgba(255, 255, 255, 0.85)", net: "rgba(255, 255, 255, 0.6)",
    dark: {
      cellFill: (cell) => (cell.tags.dark ? "#285d32" : "#2f6b3a"),
      line: "rgba(230, 245, 235, 0.75)", net: "rgba(230, 245, 235, 0.45)",
    },
  },
};

// ---- geometry --------------------------------------------------------------

const at = (col, row) => row * COLS + col;
const colOf = (id) => id % COLS;
const rowOf = (id) => (id - (id % COLS)) / COLS;
const other = (p) => 3 - p;
const teamOf = (piece) => (piece < TEAM ? BLUE : VERMILION);
const isGoalie = (piece) => piece % TEAM === 0;
const firstPiece = (team) => (team - 1) * TEAM;

// STEP[id * 8 + d]: the neighbor in king direction d (0 E, 1 NE, 2 N, ...,
// as squareBoard's dirs), or -1 off the board.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const ORTH = [0, 2, 4, 6];
const STEP = new Int8Array(SIZE * 8).fill(-1);
for (let id = 0; id < SIZE; id++) {
  DIRS.forEach(([dc, dr], d) => {
    const c = colOf(id) + dc, r = rowOf(id) + dr;
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) STEP[id * 8 + d] = at(c, r);
  });
}

// Per cell, the team the cell belongs to (0: none): its goal, the squares
// in front of the goal, its penalty area and its half of the center circle.
const GOAL_OF = new Uint8Array(SIZE), FRONT_OF = new Uint8Array(SIZE);
const BOX_OF = new Uint8Array(SIZE), CIRCLE_OF = new Uint8Array(SIZE);
const FRONT = { [BLUE]: [at(3, 1), at(4, 1)], [VERMILION]: [at(3, 10), at(4, 10)] };
for (const [team, goal, front, box, circle] of [[BLUE, 0, 1, 2, 5], [VERMILION, 11, 10, 9, 6]]) {
  for (const col of [3, 4]) {
    GOAL_OF[at(col, goal)] = team;
    FRONT_OF[at(col, front)] = BOX_OF[at(col, front)] = BOX_OF[at(col, box)] = team;
    CIRCLE_OF[at(col, circle)] = team;
  }
}
const halfOf = (id) => (rowOf(id) < ROWS / 2 ? BLUE : VERMILION);
// How far a cell is from the goal `team` attacks, in rows.
const toGoal = (id, team) => (team === BLUE ? ROWS - 1 - rowOf(id) : rowOf(id));

// ---- rule checks -----------------------------------------------------------

// Whether piece `i` may end a move on `cell`: the squares in front of a
// goal are its goalie's alone, and at most one outfielder of a team may
// stand in its own penalty area.
function mayStand(pos, i, cell) {
  const team = teamOf(i);
  if (FRONT_OF[cell] && !(isGoalie(i) && FRONT_OF[cell] === team)) return false;
  if (!isGoalie(i) && BOX_OF[cell] === team) {
    for (let j = firstPiece(team) + 1; j < firstPiece(team) + TEAM; j++) {
      if (j !== i && pos[j] >= 0 && BOX_OF[pos[j]] === team) return false;
    }
  }
  return true;
}

const seen = new Uint32Array(SIZE);
const queue = new Int16Array(SIZE);
let stamp = 0;

// The anti kill-joy rule about the ball, on the position after a move by
// `team`: the region round the ball that its players fence off (orthogonal
// steps, through anything but its players and the goals) touches at least
// three edges of the board, and each team has a player next to the empty
// squares (and the ball's) orthogonally connected to the ball.
function ballFree(occ, ball, team) {
  if (ball < 0 || occ[ball]) return true;
  let edges = 0, head = 0, tail = 0;
  seen[ball] = ++stamp;
  queue[tail++] = ball;
  while (head < tail) {
    const c = queue[head++], col = colOf(c), row = rowOf(c);
    if (row === 0) edges |= 1;
    if (row === ROWS - 1) edges |= 2;
    if (col === 0) edges |= 4;
    if (col === COLS - 1) edges |= 8;
    for (const d of ORTH) {
      const n = STEP[c * 8 + d];
      if (n < 0 || seen[n] === stamp || GOAL_OF[n]) continue;
      if (occ[n] && teamOf(occ[n] - 1) === team) continue;
      seen[n] = stamp;
      queue[tail++] = n;
    }
  }
  if ((edges & 1) + ((edges >> 1) & 1) + ((edges >> 2) & 1) + ((edges >> 3) & 1) < 3) return false;

  let teams = 0;
  head = tail = 0;
  seen[ball] = ++stamp;
  queue[tail++] = ball;
  while (head < tail && teams !== 3) {
    const c = queue[head++];
    for (const d of ORTH) {
      const n = STEP[c * 8 + d];
      if (n < 0 || seen[n] === stamp || GOAL_OF[n]) continue;
      if (occ[n]) { teams |= teamOf(occ[n] - 1); continue; }
      seen[n] = stamp;
      queue[tail++] = n;
    }
  }
  return teams === 3;
}

// Where a player who kicked from the squares in front of a goal not its
// own goalie's shifts to: one square away from that goal, else one toward
// the nearer sideline, else two toward the other; -1 if none is free.
function shiftFrom(pos, occ, i, from, ball) {
  const goal = FRONT_OF[from], col = colOf(from), row = rowOf(from);
  const side = col === 3 ? -1 : 1;
  for (const to of [at(col, row + (goal === BLUE ? 1 : -1)), at(col + side, row), at(col - 2 * side, row)]) {
    if (!occ[to] && to !== ball && mayStand(pos, i, to)) return to;
  }
  return -1;
}

// ---- the ball ----------------------------------------------------------------

// Kick search state, shared by its recursive helpers.
const kickSeen = new Uint32Array(SIZE * 8);       // (cell, power) kicks tried
const flySeen = new Uint32Array(SIZE * 8 * 8 * 2); // (cell, direction, squares left, bend left)
let kickStamp = 0;
let kOcc, kTeam, kNoGoal, kWant, kFound, kRoute;
const kTrail = [];
const destSeen = new Uint32Array(SIZE);
let destStamp = 0;
let kDests;

function reached(cell) {
  if (kWant < 0) {
    if (destSeen[cell] !== destStamp) { destSeen[cell] = destStamp; kDests.push(cell); }
  } else if (cell === kWant) {
    kFound = true;
    kRoute = kTrail.slice();
  }
}

// A kick from `cell` (where one of the kicking team's players stands, or
// the kicker) for `power` squares.
function kick(cell, power) {
  const key = cell * 8 + power;
  if (kickSeen[key] === kickStamp) return;
  kickSeen[key] = kickStamp;
  for (let d = 0; d < 8 && !kFound; d++) fly(cell, d, power, 1);
}

// The ball at `cell` heading in direction d with `left` squares to go and
// `bend` (1 or 0) bends left.
function fly(cell, d, left, bend) {
  const next = STEP[cell * 8 + d];
  if (next < 0) return;
  const goal = GOAL_OF[next];
  if (goal) {
    if (goal !== kTeam && FRONT_OF[cell] === goal && !kNoGoal) {
      kTrail.push(next);
      reached(next);
      kTrail.pop();
    }
    return;
  }
  const o = kOcc[next];
  if (o && teamOf(o - 1) !== kTeam) return;
  const rest = left - 1;
  kTrail.push(next);
  if (o) kick(next, rest + 1);   // a pass: on from the teammate, one square further
  else if (rest === 0) reached(next);
  else {
    const key = ((next * 8 + d) * 8 + rest) * 2 + bend;
    if (flySeen[key] !== kickStamp) {
      flySeen[key] = kickStamp;
      fly(next, d, rest, bend);
      if (bend && !kFound) fly(next, (d + 1) & 7, rest, 0);
      if (bend && !kFound) fly(next, (d + 7) & 7, rest, 0);
    }
  }
  kTrail.pop();
}

// Every cell the ball can end on (or goal cell it can enter) when `team`
// kicks it from `from` for `power` squares, given the occupancy `occ`
// (with the kicker on `from`), appended to `out` without repeats across
// calls that share a destStamp. With `want` >= 0, returns the ball's route
// there (from `from`), or null.
function ballSearch(occ, team, from, power, noGoal, out, want = -1) {
  kOcc = occ; kTeam = team; kNoGoal = noGoal; kWant = want; kFound = false; kRoute = null; kDests = out;
  kickStamp++;
  kTrail.length = 0;
  kTrail.push(from);
  kick(from, power);
  return kRoute;
}

// ---- players -------------------------------------------------------------------

// Walk search state: the squares on the current route.
const onRoute = new Uint8Array(SIZE);
const endSeen = new Uint32Array(SIZE);
let endStamp = 0;
let wOcc, wBall, wEnds, wKicks;

function walk(cell, left, steps) {
  for (const d of ORTH) {
    const n = STEP[cell * 8 + d];
    if (n < 0 || onRoute[n] || wOcc[n] || GOAL_OF[n]) continue;
    if (n === wBall) { wKicks |= 1 << (steps + 1); continue; }
    if (left === 1) {
      if (endSeen[n] !== endStamp) { endSeen[n] = endStamp; wEnds.push(n); }
      continue;
    }
    onRoute[n] = 1;
    walk(n, left - 1, steps + 1);
    onRoute[n] = 0;
  }
}

// The squares a player on `from` can walk to in exactly `n` steps, and a
// bit mask of the step counts at which it can reach the ball.
function walks(occ, ball, from, n) {
  wOcc = occ; wBall = ball; wEnds = []; wKicks = 0;
  endStamp++;
  onRoute[from] = 1;
  walk(from, n, 0);
  onRoute[from] = 0;
  return { ends: wEnds, kicks: wKicks };
}

// One route of exactly `n` steps from `from` to `to`, not through the ball
// (unless it is `to`), as a list of cells from `from`.
function walkRoute(occ, ball, from, to, n) {
  const route = [from];
  onRoute[from] = 1;
  const go = (cell, left) => {
    for (const d of ORTH) {
      const c = STEP[cell * 8 + d];
      if (c < 0 || onRoute[c] || occ[c] || GOAL_OF[c]) continue;
      if (left === 1) {
        if (c === to) { route.push(c); return true; }
        continue;
      }
      if (c === ball || c === to) continue;
      onRoute[c] = 1;
      route.push(c);
      if (go(c, left - 1)) { onRoute[c] = 0; return true; }
      route.pop();
      onRoute[c] = 0;
    }
    return false;
  };
  go(from, n);
  onRoute[from] = 0;
  return route;
}

// ---- moves -----------------------------------------------------------------------

// The moves of a normal turn for s.turn with die s.die.
function turnMoves(s) {
  const { pos, occ, ball, die } = s, team = s.turn, out = [];
  for (let i = firstPiece(team); i < firstPiece(team) + TEAM; i++) {
    const from = pos[i];
    const { ends, kicks } = walks(occ, ball, from, die);
    occ[from] = 0;
    for (const to of ends) {
      if (!mayStand(pos, i, to)) continue;
      occ[to] = i + 1; pos[i] = to;
      if (ballFree(occ, ball, team)) out.push([from, to]);
      occ[to] = 0; pos[i] = from;
    }
    if (kicks) {
      occ[ball] = i + 1; pos[i] = ball;
      const dests = [];
      destStamp++;
      for (let k = 1; k <= die; k++) if (kicks & (1 << k)) ballSearch(occ, team, ball, die - k + 1, false, dests);
      for (const dest of dests) {
        const goal = GOAL_OF[dest] !== 0;
        let stand = ball;
        if (FRONT_OF[ball] && !(isGoalie(i) && FRONT_OF[ball] === team)) {
          occ[ball] = 0;
          stand = shiftFrom(pos, occ, i, ball, goal ? -1 : dest);
          occ[ball] = i + 1;
          if (stand < 0) continue;
        } else if (!mayStand(pos, i, ball)) continue;
        if (goal) { out.push([from, ball, dest]); continue; }
        occ[ball] = 0; occ[stand] = i + 1;
        if (ballFree(occ, dest, team)) out.push([from, ball, dest]);
        occ[stand] = 0; occ[ball] = i + 1;
      }
      occ[ball] = 0; pos[i] = from;
    }
    occ[from] = i + 1;
  }
  return out;
}

// The kicks [kicker, dest] for a kick-off or restart from the player on
// `from` (where the ball is) for `power` squares.
function kickMoves(s, from, power, noGoal) {
  const dests = [];
  destStamp++;
  ballSearch(s.occ, s.turn, from, power, noGoal, dests);
  return dests.filter((d) => GOAL_OF[d] || ballFree(s.occ, d, s.turn)).map((d) => [from, d]);
}

// The squares where the next piece of the setup may go.
function setupMoves(s) {
  const team = s.turn, i = firstPiece(team) + (s.placed % TEAM);
  if (isGoalie(i)) return FRONT[team].map((c) => [c]);
  const placed = [];
  for (let j = firstPiece(team) + 1; j < i; j++) placed.push(s.pos[j]);
  const left = firstPiece(team) + TEAM - 1 - i;   // outfielders still to place after this one
  const out = [];
  for (let c = 0; c < SIZE; c++) {
    if (s.occ[c] || GOAL_OF[c] || CIRCLE_OF[c] === other(team) || !mayStand(s.pos, i, c)) continue;
    const cells = [...placed, c];
    const circle = cells.some((x) => CIRCLE_OF[x] === team);
    const own = cells.filter((x) => halfOf(x) === team).length;
    const away = cells.some((x) => halfOf(x) !== team);
    if (Math.max(circle ? 0 : 1, 2 - own) + (away ? 0 : 1) <= left) out.push([c]);
  }
  return out;
}

const RESTART_ROLLS = [2, 3, 4, 5, 6].map((v) => ({ move: ROLL_PREFIX + v, p: 1 / 5 }));

// ---- playing ---------------------------------------------------------------------

function put(s, i, cell) {
  if (s.pos[i] >= 0) s.occ[s.pos[i]] = 0;
  s.pos[i] = cell;
  s.occ[cell] = i + 1;
}

// After a coach's turn: the clock, the end of the game, or the next turn.
function endTurn(s, scored) {
  s.turns++;
  if (scored) {
    s.goals[s.turn]++;
    s.lastScorer = s.turn;
    s.ball = -1;
  }
  const t = s.turns, [, v, b] = s.goals;
  let over = false, winner = 0;
  if (scored && t > REGULATION) { over = true; winner = s.turn; }
  else if (t === REGULATION && v !== b) { over = true; winner = v > b ? BLUE : VERMILION; }
  else if (t === REGULATION + EXTRA) { over = true; winner = s.lastScorer; }
  if (over) {
    s.over = true;
    s.winner = winner;
    s.phase = "over";
    s.moves = [];
    return;
  }
  s.turn = other(s.turn);
  s.die = 0;
  if (scored) {
    s.phase = "keeper";
    s.moves = FRONT[s.turn].map((c) => [c]);
  } else {
    s.phase = "roll";
    s.moves = null;
  }
}

// Play a move. The info of a move on the board is also kept as s.shown, so
// its markers stay up through the next die roll.
function apply(s, move) {
  const info = play(s, move);
  if (Array.isArray(move) || move === PASS) s.shown = info;
  return info;
}

function play(s, move) {
  const team = s.turn;
  switch (s.phase) {
    case "setup": {
      const i = firstPiece(team) + (s.placed % TEAM), cell = move[0];
      put(s, i, cell);
      s.placed++;
      if (s.placed === 2 * TEAM) { s.phase = "toss"; s.moves = null; }
      else { s.turn = s.placed < TEAM ? BLUE : VERMILION; s.moves = setupMoves(s); }
      return { cell, goalie: isGoalie(i) };
    }
    case "toss": {
      s.rolls = [...(s.rolls.length === 2 ? [] : s.rolls), rolledValue(move)];
      if (s.rolls.length < 2) return null;
      const [v, b] = s.rolls;
      if (v === b) return { tie: true };
      s.turn = v > b ? BLUE : VERMILION;
      s.die = Math.abs(v - b);
      s.phase = "kickoff";
      const kickers = Array.from(s.pos.subarray(firstPiece(s.turn) + 1, firstPiece(s.turn) + TEAM)).filter((c) => CIRCLE_OF[c] === s.turn);
      s.moves = kickers.flatMap((c) => kickMoves(s, c, s.die, true));
      if (!s.moves.length) { s.ball = kickers[0]; s.moves = [PASS]; }
      return null;
    }
    case "roll":
    case "restartRoll":
      s.die = rolledValue(move);
      if (s.phase === "roll") {
        s.phase = "move";
        s.moves = turnMoves(s);
      } else {
        s.phase = "restart";
        s.moves = kickMoves(s, s.ball, s.die, false);
      }
      if (!s.moves.length) s.moves = [PASS];
      return null;
    case "keeper": {
      put(s, firstPiece(team), move[0]);
      s.ball = move[0];
      s.phase = "restartRoll";
      s.moves = null;
      return { cell: move[0] };
    }
    case "kickoff":
    case "restart": {
      if (move === PASS) { endTurn(s, false); return { pass: true }; }
      const [from, dest] = move;
      s.ball = from;   // the kick-off's kicker, or the goalie
      const route = ballSearch(s.occ, team, from, s.die, s.phase === "kickoff", [], dest);
      const goal = !!GOAL_OF[dest];
      s.ball = dest;
      endTurn(s, goal);
      return { mover: team, ballRoute: route, goal };
    }
    case "move": {
      if (move === PASS) { endTurn(s, false); return { pass: true }; }
      const from = move[0], i = s.occ[from] - 1, die = s.die;
      if (move.length === 2) {
        const route = walkRoute(s.occ, s.ball, from, move[1], die);
        put(s, i, move[1]);
        endTurn(s, false);
        return { mover: team, route };
      }
      const [, ball, dest] = move;
      const { kicks } = walks(s.occ, ball, from, die);
      put(s, i, ball);
      let k = 1, ballRoute = null;
      for (; k <= die && !ballRoute; k++) {
        if (kicks & (1 << k)) ballRoute = ballSearch(s.occ, team, ball, die - k + 1, false, [], dest);
      }
      s.occ[ball] = 0;
      const route = walkRoute(s.occ, ball, from, ball, k - 1);
      s.occ[ball] = i + 1;
      const goal = !!GOAL_OF[dest];
      let shift = -1;
      if (FRONT_OF[ball] && !(isGoalie(i) && FRONT_OF[ball] === team)) {
        s.occ[ball] = 0;
        shift = shiftFrom(s.pos, s.occ, i, ball, goal ? -1 : dest);
        s.occ[ball] = i + 1;
        put(s, i, shift);
      }
      s.ball = dest;
      endTurn(s, goal);
      return { mover: team, route, ballRoute, goal, shift };
    }
  }
  throw new Error(`no move in phase ${s.phase}`);
}

// ---- the AI's playouts -------------------------------------------------------------

// Mostly a goal when there is one, often the kick that carries the ball
// furthest toward the goal, otherwise a random move.
function playoutMove(s, rng) {
  const moves = s.moves;
  if (s.phase === "move" || s.phase === "restart" || s.phase === "kickoff") {
    const team = s.turn;
    let best = null, bestScore = Infinity;
    for (const m of moves) {
      if (m === PASS) continue;
      const dest = m[m.length - 1];
      if (GOAL_OF[dest]) { if (rng() < 0.9) return m; continue; }
      if (s.phase === "move" && m.length === 2) continue;
      const score = toGoal(dest, team) + rng();
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (best && rng() < 0.5) return best;
  }
  return moves[Math.floor(rng() * moves.length)];
}

// ---- the AI's decisions -----------------------------------------------------------

// For `team` about to roll on the position (occ, ball): on how many of the
// six rolls one of its players can reach the ball, and on how many it can
// score. A kick is judged as if from the ball's square with the kicker
// still also on its own square, which is close enough here.
function threats(occ, pos, ball, team) {
  if (ball < 0 || occ[ball]) return { reach: 0, score: 0 };
  let kicks = 0;
  for (let i = firstPiece(team); i < firstPiece(team) + TEAM; i++) kicks |= walks(occ, ball, pos[i], 6).kicks;
  if (!kicks) return { reach: 0, score: 0 };
  let minK = 1;
  while (!(kicks & (1 << minK))) minK++;
  occ[ball] = firstPiece(team) + 1;
  const scores = [];
  for (let power = 1; power <= 6; power++) {
    const dests = [];
    destStamp++;
    ballSearch(occ, team, ball, power, false, dests);
    scores[power] = dests.some((d) => GOAL_OF[d]);
  }
  occ[ball] = 0;
  let score = 0;
  for (let d = 1; d <= 6; d++) {
    for (let k = 1; k <= d; k++) if ((kicks & (1 << k)) && scores[d - k + 1]) { score++; break; }
  }
  return { reach: 7 - minK, score };
}

// How good the position after a move by `team` is for it, the opponent
// to roll next.
function evaluate(s, team) {
  const opp = other(team);
  const them = threats(s.occ, s.pos, s.ball, opp), us = threats(s.occ, s.pos, s.ball, team);
  const keeper = s.pos[firstPiece(team)];
  const keeperAway = Math.abs(toGoal(keeper, opp) - 1) + Math.max(0, Math.abs(colOf(keeper) - 3.5) - 0.5);
  return -6 * (them.score / 6) - 0.8 * (them.reach / 6)
    + 3 * (us.score / 6) * (1 - them.reach / 6) + 0.3 * (us.reach / 6)
    + 1.2 * ((ROWS - 1 - toGoal(s.ball, team)) / (ROWS - 1))
    - 0.08 * keeperAway;
}

// A formation for the setup, from the team's own end: rows are counted
// from its goal line, columns from its left (Vermilion's mirrored).
const FORMATION = [[[3, 5], [4, 5]], [[2, 3], [5, 3]], [[1, 5], [6, 5]], [[2, 7], [5, 7]]];

function aiMove(s, { rng }) {
  if (s.over || !s.moves) return null;
  const moves = s.moves, team = s.turn;
  if (moves.length === 1) return moves[0];
  if (s.phase === "setup") {
    const k = s.placed % TEAM;
    if (k > 0) {
      const options = FORMATION[k - 1].map(([c, r]) => (team === BLUE ? at(c, r) : at(COLS - 1 - c, ROWS - 1 - r)));
      const ok = moves.filter((m) => options.includes(m[0]));
      if (ok.length) return ok[Math.floor(rng() * ok.length)];
    }
    return moves[Math.floor(rng() * moves.length)];
  }
  if (s.phase === "keeper") return moves[Math.floor(rng() * moves.length)];
  let best = null, bestValue = -Infinity;
  for (const m of moves) {
    if (Array.isArray(m) && GOAL_OF[m[m.length - 1]]) return m;
    const next = { ...s, pos: s.pos.slice(), occ: s.occ.slice(), goals: s.goals.slice(), rolls: s.rolls };
    apply(next, m);
    if (next.over) continue;
    const value = evaluate(next, team) + 0.01 * rng();
    if (value > bestValue) { bestValue = value; best = m; }
  }
  return best ?? moves[0];
}

// ---- text ------------------------------------------------------------------------

const name = (p) => PLAYERS[p].name;
const cellName = (s, id) => s.board.cells[id].tags.name;
const minute = (s) => Math.floor(s.turns / 2) + 1;
const clock = (s) => (s.turns >= REGULATION ? `Extra time, minute ${minute(s)}` : `Minute ${minute(s)}`);
const scoreText = (s) => `${s.goals[BLUE]}–${s.goals[VERMILION]}`;
// The score after a goal by the side to move in `before`.
function goalScore(before) {
  const goals = before.goals.slice();
  goals[before.turn]++;
  return scoreText({ goals });
}

// ---- pieces ----------------------------------------------------------------------

// Slim meeples in the team's color; the goalie wears a bold number 1. Data URLs
// on a 45-unit square, as common/pieces/triangles.js.
const MEEPLE = "M22.5 3.5 C19 3.5 16.8 6 16.8 9.2 C16.8 11.4 17.8 13 19.2 14 L11 17.4 C8.6 18.4 8 20.6 9 22.2 " +
  "C10 23.6 11.8 23.6 13.6 23 L16.4 22 L13.4 38.6 C13 40.4 14 41.5 15.6 41.5 L20.4 41.5 L22.5 33 L24.6 41.5 " +
  "L29.4 41.5 C31 41.5 32 40.4 31.6 38.6 L28.6 22 L31.4 23 C33.2 23.6 35 23.6 36 22.2 C37 20.6 36.4 18.4 34 17.4 " +
  "L25.8 14 C27.2 13 28.2 11.4 28.2 9.2 C28.2 6 26 3.5 22.5 3.5 Z";
// A bold "1", drawn as a shape so it needs no font.
const ONE = "M18.6 20.6 L23.2 16.6 L26.6 16.6 L26.6 30.4 L29.2 30.4 L29.2 34 L18.8 34 L18.8 30.4 L22 30.4 L22 22.3 L18.6 24.6 Z";
// The 1 sits on the slim meeple's chest, a little smaller than drawn.
const ONE_ON_CHEST = "translate(22.5 22.8) scale(0.85) translate(-23.9 -25.3)";
const svgUrl = (body) => "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45">${body}</svg>`);
function meeple(fill, goalie) {
  return svgUrl(`<path d="${MEEPLE}" fill="${fill}" stroke="${OUTLINE}" stroke-width="1.5" stroke-linejoin="round"/>` +
    (goalie ? `<path d="${ONE}" fill="#fff" stroke="${OUTLINE}" stroke-width="1" stroke-linejoin="round" transform="${ONE_ON_CHEST}"/>` : ""));
}
const IMAGES = {
  [BLUE]: [meeple(BLUE_FILL, true), meeple(BLUE_FILL, false)],
  [VERMILION]: [meeple(VERMILION_FILL, true), meeple(VERMILION_FILL, false)],
};
// A black and white soccer ball with a soft shadow, at a cell's center or
// (beside a player at a restart) small in its lower right corner.
function soccerBall(x, y, r) {
  const at = (k, rr) => {
    const a = -Math.PI / 2 + (2 * Math.PI * k) / 5;
    return [x + rr * Math.cos(a), y + rr * Math.sin(a)].map((v) => v.toFixed(2));
  };
  let body = `<ellipse cx="${x}" cy="${(y + r * 0.9).toFixed(2)}" rx="${(r * 0.85).toFixed(2)}" ry="${(r * 0.28).toFixed(2)}" fill="rgba(0,0,0,0.25)"/>` +
    `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${OUTLINE}" stroke-width="1.2"/>` +
    `<polygon points="${[0, 1, 2, 3, 4].map((k) => at(k, r * 0.36).join(",")).join(" ")}" fill="${OUTLINE}"/>`;
  for (let k = 0; k < 5; k++) {
    const [x1, y1] = at(k, r * 0.36), [x2, y2] = at(k, r * 0.97);
    body += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${OUTLINE}" stroke-width="0.9"/>`;
    body += `<polygon points="${at(k, r * 0.78).join(",")} ${at(k - 0.22, r * 0.98).join(",")} ${at(k + 0.22, r * 0.98).join(",")}" fill="${OUTLINE}"/>`;
  }
  return svgUrl(body);
}
const BALL = soccerBall(22.5, 22.5, 10.4), BALL_BESIDE = soccerBall(35, 35, 7.4);

// ---- the pitch -------------------------------------------------------------------

// Board coordinates: x = col, y = 11 - row, cells a unit square round them.
function pitchDecor(board, scheme) {
  const { line: LINE, net: NET } = scheme || colorSchemes.pitch;
  const rect = (x1, y1, x2, y2) => [[[x1, y1], [x2, y1]], [[x2, y1], [x2, y2]], [[x2, y2], [x1, y2]], [[x1, y2], [x1, y1]]];
  const circle = [];
  const R = 1.05, cx = 3.5, cy = 5.5, n = 48;
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n, b = (2 * Math.PI * (k + 1)) / n;
    circle.push([[cx + R * Math.cos(a), cy + R * Math.sin(a)], [cx + R * Math.cos(b), cy + R * Math.sin(b)]]);
  }
  const spot = [];
  for (let k = 0; k < 12; k++) {
    const a = (2 * Math.PI * k) / 12;
    spot.push([cx + 0.07 * Math.cos(a), cy + 0.07 * Math.sin(a)]);
  }
  const net = (y1, y2) => [[2.5, y1], [4.5, y1], [4.5, y2], [2.5, y2]];
  return [
    { polygons: [net(10.5, 11.42), net(-0.42, 0.5)], hatch: NET, hatchAngle: 45, tiles: true },
    { polygons: [net(10.5, 11.42), net(-0.42, 0.5)], hatch: NET, hatchAngle: -45, tiles: true },
    { polygons: [spot], fill: LINE, tiles: true },
    {
      segments: [
        ...rect(0.5, 0.5, 6.5, 10.5),
        [[0.5, 5.5], [6.5, 5.5]],
        ...circle,
        ...rect(2.5, 0.5, 4.5, 2.5),
        ...rect(2.5, 8.5, 4.5, 10.5),
      ],
      stroke: LINE, width: 0.05,
    },
    {   // the goal frames
      segments: [
        [[2.5, 10.5], [2.5, 11.42]], [[2.5, 11.42], [4.5, 11.42]], [[4.5, 11.42], [4.5, 10.5]],
        [[2.5, 0.5], [2.5, -0.42]], [[2.5, -0.42], [4.5, -0.42]], [[4.5, -0.42], [4.5, 0.5]],
      ],
      stroke: "#ffffff", width: 0.09,
    },
  ];
}

// ---- the game --------------------------------------------------------------------

export default {
  id: "street-soccer",
  title: "Street Soccer",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,
  rotatable: true,
  moveLabels: { [PASS]: "Pass" },

  createBoard: cachedBoards(() => "pitch", () => squareBoard({ cols: COLS, rows: ROWS, grid: false })),
  initialState(board) {
    const s = {
      board,
      pos: new Int8Array(2 * TEAM).fill(-1),   // each piece's cell; pieces 0-4 Blue, 5-9 Vermilion
      occ: new Int8Array(SIZE),                // piece + 1 on each cell, or 0
      ball: -1,
      phase: "setup",   // setup, toss, kickoff, roll, move, keeper, restartRoll, restart, over
      turn: BLUE,
      placed: 0,
      rolls: [],        // the kick-off dice
      die: 0,
      turns: 0,         // coach turns played since the kick-off
      goals: [0, 0, 0],
      lastScorer: 0,
      over: false,
      winner: null,
      moves: null,      // the legal moves at a decision, else null
      shown: null,      // the info of the last move on the board, for its markers
    };
    s.moves = setupMoves(s);
    return s;
  },
  clone(s) {
    return { ...s, pos: s.pos.slice(), occ: s.occ.slice(), rolls: s.rolls.slice(), goals: s.goals.slice() };
  },
  toMove(s) {
    return s.phase === "toss" || s.phase === "roll" || s.phase === "restartRoll" ? CHANCE : s.turn;
  },
  currentPlayer(s) {
    if (s.phase === "toss") return s.rolls.length === 1 ? VERMILION : BLUE;
    return s.turn;
  },
  chances(s) {
    return s.phase === "restartRoll" ? RESTART_ROLLS : rollOutcomes(6);
  },
  legalMoves(s) {
    if (s.over) return [];
    if (s.moves) return s.moves;
    return (s.phase === "restartRoll" ? RESTART_ROLLS : rollOutcomes(6)).map((o) => o.move);
  },
  applyMove: apply,
  outcome(s) {
    return s.over ? { winner: s.winner } : null;
  },

  playout(s, rng) {
    while (!s.over) {
      if (!s.moves) {
        const outcomes = s.phase === "restartRoll" ? RESTART_ROLLS : rollOutcomes(6);
        apply(s, outcomes[Math.floor(rng() * outcomes.length)].move);
      } else {
        apply(s, playoutMove(s, rng));
      }
    }
    return s.winner;
  },
  aiMove,

  boardDecor: pitchDecor,
  piecesOf(s) {
    const out = [];
    s.pos.forEach((cell, i) => {
      if (cell >= 0) out.push({ id: cell, player: teamOf(i), image: IMAGES[teamOf(i)][isGoalie(i) ? 0 : 1] });
    });
    if (s.ball >= 0) {
      out.push({ id: s.ball, player: null, fill: "#ffffff", image: s.occ[s.ball] ? BALL_BESIDE : BALL });
    }
    return out;
  },
  markers(s) {
    const info = s.shown;
    if (!info) return [];
    const out = [];
    if (info.cell !== undefined) out.push({ id: info.cell, kind: "square" });
    const team = info.mover;
    if (info.route && info.route.length > 1) {
      out.push({ id: info.route[0], kind: "path", ids: info.route, width: 0.12, color: TRAIL[team] });
    }
    if (info.ballRoute && info.ballRoute.length > 1) {
      out.push({ id: info.ballRoute[0], kind: "path", ids: info.ballRoute, width: 0.08, color: BALL_TRAIL });
    }
    return out;
  },
  moveText(before, move, info) {
    if (typeof move === "string") return move === PASS ? "pass" : null;
    const n = (id) => cellName(before, id);
    switch (before.phase) {
      case "setup": return `${info.goalie ? "goalie " : ""}${n(move[0])}`;
      case "keeper": return `goalie ${n(move[0])}`;
      case "kickoff": return `kick-off ${n(move[0])}–${n(move[1])}`;
      case "restart": return info.goal ? `kick ${n(move[0])}, goal ${goalScore(before)}` : `kick ${n(move[0])}–${n(move[1])}`;
    }
    if (move.length === 2) return `${n(move[0])}–${n(move[1])}`;
    const shift = info.shift >= 0 ? ` (to ${n(info.shift)})` : "";
    const ball = info.goal ? `goal ${goalScore(before)}` : `ball ${n(move[1])}–${n(move[2])}`;
    return `${n(move[0])}–${n(move[1])}${shift}, ${ball}`;
  },
  turnHint(s) {
    if (s.over) return "";
    const who = name(s.turn);
    switch (s.phase) {
      case "setup": {
        const k = s.placed % TEAM;
        return k === 0 ? `${who}: place your goalie in front of your goal.` : `${who}: place outfielder ${k} of 4.`;
      }
      case "toss": return s.rolls.length === 2 ? "A tie: roll again for the kick-off…" : "Rolling for the kick-off…";
      case "kickoff": return s.moves[0] === PASS
        ? `${who} won the kick-off but cannot kick.`
        : `${who} won the kick-off: kick the ball ${s.die} ${s.die === 1 ? "square" : "squares"} from your half of the center circle.`;
      case "roll": return `${clock(s)}: ${who} rolls…`;
      case "move": return s.moves[0] === PASS ? `${clock(s)}: ${who} rolled ${s.die} and cannot move.` : `${clock(s)}: ${who} rolled ${s.die}: move a player.`;
      case "keeper": return `${clock(s)}: ${who} restarts: place your goalie in front of your goal.`;
      case "restartRoll": return `${clock(s)}: ${who} rolls for the restart…`;
      case "restart": return s.moves[0] === PASS ? `${who} rolled ${s.die} and cannot kick.` : `${clock(s)}: ${who} rolled ${s.die}: kick from your goalie.`;
    }
    return "";
  },
  chanceView(s) {
    if (s.phase === "setup" || s.over) return [];
    if (s.phase === "toss" || s.phase === "kickoff") {
      const fresh = s.phase === "toss" && s.rolls.length === 2;   // a tie, about to roll again
      return [BLUE, VERMILION].map((p, k) => dicePanel([fresh ? null : s.rolls[k] ?? null], {
        title: name(p), owner: p, active: s.phase === "toss" && (fresh ? k === 0 : s.rolls.length === k),
      }));
    }
    if (s.phase === "keeper") return [];
    return [dicePanel([s.die || null], { owner: s.turn, active: s.phase === "roll" || s.phase === "restartRoll" })];
  },
  scoreSummary(s, p) {
    return { main: s.goals[p], sub: "goals", title: `${name(p)}: ${s.goals[p]} goals` };
  },
  outcomeLines(s) {
    const score = scoreText(s);
    if (s.turns <= REGULATION) return [`Final score ${score}.`];
    if (s.winner && s.goals[BLUE] !== s.goals[VERMILION]) return [`Final score ${score}, with a golden goal in extra time.`];
    if (s.winner) return [`Final score ${score} after extra time: ${name(s.winner)} scored last.`];
    return ["No goals after extra time."];
  },
};

export const internals = {
  BLUE, VERMILION, TEAM, REGULATION, EXTRA, PASS, at, GOAL_OF, FRONT_OF, BOX_OF, CIRCLE_OF,
  setupMoves, turnMoves, kickMoves, ballFree, shiftFrom, walks, endTurn,
};
