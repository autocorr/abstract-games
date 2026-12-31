// Boloko: Cameron Browne's race game (2009) on Backgammon's track, folded
// into a square so that a 1 can jump a wall. Pure: no DOM.
//
// White (player 1) and Blue have ten pieces each, two on each of the five
// spaces at the end of the track that the other side runs to. The track, the
// steps and the winning groups are in rules.js, the board and the pieces'
// looks in board.js, the AI in ai.js.
//
// Plies:
//   - The opening roll: one die each ("roll:N" chance plies, White's first;
//     these belong to no player), rolled again on a tie. The higher roll goes
//     first, rolling two new dice.
//   - Every turn: two die rolls (chance plies), then a ply for each die
//     played, [from, to], doubles playing four times. After the first the
//     player may stop with "done"; with no move at all the turn is "pass".
//     The turn ends by itself when no die is left or none can be played.
//
// Now and then a jump with a 1 lands where the other die would have led (12
// to 15 with 3-1). Which die it used is then left open (`either`): the next
// step may use one of the two, and ends the turn.
//
// The printed rules leave some points open. Here a pinned piece still counts
// in its owner's group, a player who cannot move passes, and the game is
// drawn once neither side can ever win.

import { CHANCE, cachedBoards } from "../../common/engine.js";
import { rollOutcomes, rolledValue, dicePanel } from "../../common/dice.js";
import { WHITE, BLUE, SPACES, other, startPosition, clonePosition, pips, step, steps, hasWon, isDead, diceOf } from "./rules.js";
import { PLAYERS, colorSchemes, buildBoard, boardDecor, pile } from "./board.js";
import { chooseStep } from "./ai.js";

const PASS = "pass", DONE = "done";
const name = (p) => PLAYERS[p].name;

// The mover's steps, cached on the state until the next move.
function legalSteps(s) {
  if (!s.steps) s.steps = steps(s.pos, s.turn, s.dice);
  return s.steps;
}

const diceFor = (list, [from, to]) => list.filter((m) => m.from === from && m.to === to).map((m) => m.die);

function endTurn(s) {
  s.turn = other(s.turn);
  s.rolled = [];
  s.dice = [];
  s.either = false;
  s.steps = null;
  s.phase = "roll";
}

function legalMoves(s) {
  switch (s.phase) {
    case "over": return [];
    case "opening": case "roll": return rollOutcomes(6).map((o) => o.move);
  }
  const moves = new Map(legalSteps(s).map((m) => [m.from * SPACES + m.to, [m.from, m.to]]));
  if (!moves.size) return [PASS];
  return s.moved ? [...moves.values(), DONE] : [...moves.values()];
}

function applyMove(s, move) {
  if (s.phase === "opening") {
    s.opening.push(rolledValue(move));
    if (s.opening.length < 2) return {};
    const [w, b] = s.opening;
    if (w === b) { s.opening = []; return {}; }
    s.turn = w > b ? WHITE : BLUE;
    s.phase = "roll";
    return {};
  }
  if (s.phase === "roll") {
    s.rolled.push(rolledValue(move));
    if (s.rolled.length === 2) {
      s.dice = diceOf(s.rolled[0], s.rolled[1]);
      s.phase = "move";
      s.moved = false;
      s.steps = null;
    }
    return {};
  }
  if (move === PASS || move === DONE) {
    endTurn(s);
    return {};
  }
  const p = s.turn;
  const used = diceFor(legalSteps(s), move);
  if (!used.length) throw new Error(`illegal move ${move}`);
  const pin = step(s.pos, p, move[0], move[1]);
  // A new turn's first step replaces the last turn's markers.
  s.played = s.moved ? [...s.played, move] : [move];
  s.moved = true;
  s.steps = null;
  if (s.either) s.dice = [];
  else if (used.length > 1) s.either = true;
  else s.dice.splice(s.dice.indexOf(used[0]), 1);
  if (hasWon(s.pos, p) || isDead(s.pos)) {
    s.winner = hasWon(s.pos, p) ? p : 0;
    s.phase = "over";
    s.dice = [];
  } else if (!legalSteps(s).length) endTurn(s);
  return { pin };
}

const game = {
  id: "boloko",
  title: "Boloko",
  url: import.meta.url,
  players: PLAYERS,
  colorSchemes,
  schemesInText: false,
  moveLabels: { [PASS]: "Pass", [DONE]: "End turn" },
  optionalDecor: "Space numbers",

  createBoard: cachedBoards(() => "", buildBoard),
  initialState(board) {
    return {
      board,
      pos: startPosition(),
      turn: WHITE,
      phase: "opening",   // "opening", "roll", "move" or "over"
      opening: [],        // the opening roll: White's die, Blue's
      rolled: [],         // this turn's dice
      dice: [],           // the dice still to play
      either: false,      // only one of `dice` is left, not settled which
      moved: false,       // has the mover played a die this turn?
      steps: null,
      played: [],         // the last steps, to mark
      winner: 0,
    };
  },
  clone(s) {
    return { ...s, pos: clonePosition(s.pos), opening: s.opening.slice(), rolled: s.rolled.slice(), dice: s.dice.slice() };
  },
  toMove(s) {
    return s.phase === "opening" || s.phase === "roll" ? CHANCE : s.turn;
  },
  currentPlayer(s) {
    return s.phase === "opening" || s.phase === "over" ? null : s.turn;
  },
  chances: () => rollOutcomes(6),
  legalMoves,
  applyMove,
  outcome(s) {
    return s.phase === "over" ? { winner: s.winner } : null;
  },
  aiMove(s) {
    if (s.phase !== "move" || !legalSteps(s).length) return null;
    const best = chooseStep(s.pos, s.turn, s.either ? s.dice.map((d) => [d]) : [s.dice], s.moved);
    return best ? [best.from, best.to] : DONE;
  },

  chanceView(s) {
    if (s.phase === "over") return [];
    if (s.phase === "opening") {
      return [WHITE, BLUE].map((p, k) => dicePanel([s.opening[k] ?? null], {
        title: "Opening roll", owner: p, active: s.opening.length === k,
      }));
    }
    const left = s.phase === "move" ? `to play: ${s.dice.join(s.either ? " or " : " ")}` : null;
    return [dicePanel([s.rolled[0] ?? null, s.rolled[1] ?? null], { title: "Dice", owner: s.turn, active: s.phase === "roll", result: left })];
  },
  boardDecor,
  piecesOf(s) {
    return s.board.cells.flatMap(({ id }) => (s.pos.n[WHITE][id] || s.pos.n[BLUE][id] ? pile(s.pos, id) : []));
  },
  markers(s) {
    // Inside the walls, which a tint would cover.
    return [...new Set(s.played.flat())].map((id) => ({ id, kind: "square", scale: 0.84 }));
  },
  scoreSummary(s, p) {
    const n = pips(s.pos, p);
    return { main: n, sub: "pips", title: `${name(p)}'s pieces are ${n} spaces in all from the end of the track` };
  },
  outcomeLines(s, { winner }) {
    return [winner ? `All of ${name(winner)}'s pieces are in one group at the end of the track.` : "Neither player can ever win."];
  },
  moveText(before, move, info) {
    if (before.phase === "opening") {
      if (!before.opening.length) return "";
      const [w, b] = [before.opening[0], rolledValue(move)];
      return w === b ? `both rolled ${w}, roll again` : `White rolled ${w}, Blue rolled ${b}: ${w > b ? "White" : "Blue"} starts`;
    }
    if (before.phase === "roll") return before.rolled.length ? `rolled ${before.rolled[0]}-${rolledValue(move)}` : "";
    if (move === PASS) return "cannot move";
    if (move === DONE) return "";
    const [from, to] = move.map((id) => before.board.cells[id].tags.name);
    return `${from}–${to}${info.pin ? "×" : ""}`;
  },
  turnHint(s) {
    const n = name(s.turn);
    switch (s.phase) {
      case "over": return "";
      case "opening": return "Opening roll: the higher die goes first.";
      case "roll": return `${n} rolls…`;
    }
    if (!legalSteps(s).length) return `${n} rolled ${s.rolled.join("-")} and cannot move.`;
    return `${n} to play ${s.dice.join(s.either ? " or " : " ")}: pick a piece, then where it goes${s.moved ? ", or end your turn" : ""}.`;
  },
};

export default game;

export const internals = { legalSteps };
