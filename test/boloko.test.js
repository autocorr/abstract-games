import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/boloko/game.js";
import { WHITE, BLUE, SPACES, TRACK, JUMPS, pips, steps, plays, hasWon, isDead, step, canLand } from "../games/boloko/rules.js";
import { evaluate, chooseStep } from "../games/boloko/ai.js";
import { newGame, replay, moveKey, CHANCE, sampleChance } from "../common/engine.js";
import { playAndDescribe } from "../common/log.js";
import { seededRng } from "../common/rng.js";

// A position from stacks listed bottom to top by space number (1 to 25):
// { 3: "BWW" } is a blue piece pinned under two white ones.
function position(cells) {
  const pos = { n: [null, new Int8Array(SPACES), new Int8Array(SPACES)], pin: new Int8Array(SPACES) };
  for (const [k, stack] of Object.entries(cells)) {
    for (const c of stack) pos.n[c === "W" ? WHITE : BLUE][k - 1]++;
    if (stack.includes("W") && stack.includes("B")) pos.pin[k - 1] = stack[0] === "W" ? WHITE : BLUE;
  }
  return pos;
}

// A game at that position, `turn` to play the dice.
function playing(cells, turn, a, b) {
  const s = newGame(game);
  s.pos = position(cells);
  s.turn = turn;
  s.phase = "roll";
  game.applyMove(s, `roll:${a}`);
  game.applyMove(s, `roll:${b}`);
  return s;
}

const move = (a, b) => [a - 1, b - 1];
const keys = (s) => game.legalMoves(s).map((m) => (typeof m === "string" ? m : m.map((i) => i + 1).join("-"))).sort();
const jumps = (p, i) => JUMPS[p][i - 1].map((j) => j + 1);

test("boloko: one corridor of 25 spaces, two pieces on each of the five end ones", () => {
  assert.equal(new Set(TRACK.map(String)).size, 25);
  for (let i = 1; i < SPACES; i++) {
    assert.equal(Math.abs(TRACK[i][0] - TRACK[i - 1][0]) + Math.abs(TRACK[i][1] - TRACK[i - 1][1]), 1);
  }
  const s = newGame(game);
  assert.deepEqual([...s.pos.n[BLUE]].slice(0, 6), [2, 2, 2, 2, 2, 0]);
  assert.deepEqual([...s.pos.n[WHITE]].slice(19), [0, 2, 2, 2, 2, 2]);
  assert.equal(pips(s.pos, WHITE), 220);
  assert.equal(pips(s.pos, BLUE), 220);
});

test("boloko: jumps go forward over the walls beside a space", () => {
  assert.deepEqual(jumps(BLUE, 1), [18]);
  assert.deepEqual(jumps(BLUE, 5), [], "a corner with no wall leading forward");
  assert.deepEqual(jumps(BLUE, 8), [25]);
  assert.deepEqual(jumps(BLUE, 11), [20, 22], "two walls");
  assert.deepEqual(jumps(BLUE, 18), [], "only back");
  assert.deepEqual(jumps(WHITE, 18), [1]);
  // The track is the same turned end for end.
  for (let i = 1; i <= 25; i++) assert.deepEqual(jumps(WHITE, 26 - i).sort(), jumps(BLUE, i).map((j) => 26 - j).sort());
});

test("boloko: the higher opening roll goes first and rolls again", () => {
  const { state: s } = replay(game, {}, ["roll:4", "roll:4", "roll:3", "roll:5"]);
  assert.equal(game.currentPlayer(s), BLUE);
  assert.equal(game.toMove(s), CHANCE);
  assert.deepEqual(s.dice, []);
  assert.equal(game.currentPlayer(replay(game, {}, ["roll:5", "roll:3"]).state), WHITE);
});

test("boloko: a 1 steps or jumps, other dice only move along the corridor", () => {
  assert.deepEqual(keys(playing({ 1: "B", 25: "W" }, BLUE, 1, 4)), ["1-18", "1-2", "1-5"]);
  assert.deepEqual(keys(playing({ 1: "B", 25: "W" }, BLUE, 2, 4)), ["1-3", "1-5"]);
});

test("boloko: landing on a single enemy piece pins it until every attacker leaves", () => {
  const s = playing({ 1: "B", 4: "W", 3: "BB", 20: "W" }, BLUE, 3, 1);
  assert.equal(game.applyMove(s, move(1, 4)).pin, true);
  assert.equal(s.pos.pin[3], WHITE);
  game.applyMove(s, move(3, 4));
  assert.deepEqual([s.pos.n[WHITE][3], s.pos.n[BLUE][3]], [1, 2]);
  assert.ok(steps(s.pos, WHITE, [1, 2, 3]).every((m) => m.from === 19), "the pinned piece cannot move");
  step(s.pos, BLUE, 3, 5);
  assert.equal(s.pos.pin[3], WHITE);
  step(s.pos, BLUE, 3, 5);
  assert.equal(s.pos.pin[3], 0);
  assert.ok(steps(s.pos, WHITE, [1, 2, 3]).some((m) => m.from === 3));
});

test("boloko: no landing on two enemies, or on one that pins a piece of yours", () => {
  const pos = position({ 5: "WW", 6: "BW", 7: "W", 8: "WB", 9: "BB" });
  const can = [5, 6, 7, 8, 9, 10].filter((i) => canLand(pos, BLUE, i - 1));
  assert.deepEqual(can, [7, 8, 9, 10]);
});

test("boloko: one die must be played, the rest may be left", () => {
  const s = playing({ 1: "BB", 25: "WW" }, BLUE, 2, 3);
  assert.ok(!keys(s).includes("done"));
  game.applyMove(s, move(1, 3));
  assert.deepEqual(keys(s), ["1-4", "3-6", "done"]);
  game.applyMove(s, "done");
  assert.equal(game.currentPlayer(s), WHITE);
});

test("boloko: with no move the turn is passed", () => {
  const s = playing({ 1: "B", 4: "WW", 6: "WW", 20: "W" }, BLUE, 3, 5);
  assert.deepEqual(keys(s), ["pass"]);
  game.applyMove(s, "pass");
  assert.equal(game.currentPlayer(s), WHITE);
});

test("boloko: doubles play four times", () => {
  const s = playing({ 1: "BBBB", 25: "WW" }, BLUE, 2, 2);
  for (let k = 0; k < 4; k++) {
    assert.equal(game.toMove(s), BLUE);
    game.applyMove(s, move(1, 3));
  }
  assert.equal(game.currentPlayer(s), WHITE);
});

test("boloko: a jump that equals the other die leaves either die to play", () => {
  // From 13 a jump reaches 16, three on.
  const s = playing({ 13: "B", 2: "B", 25: "WW" }, BLUE, 3, 1);
  assert.equal(keys(s).filter((k) => k === "13-16").length, 1);
  game.applyMove(s, move(13, 16));
  assert.deepEqual(keys(s), ["16-17", "16-19", "2-17", "2-3", "2-5", "done"].sort());
  game.applyMove(s, move(2, 5));
  assert.equal(game.currentPlayer(s), WHITE, "one die was left, not two");
});

test("boloko: the printed examples of a won game and one in progress", () => {
  const blue = { 21: "B", 22: "BB", 23: "BB", 24: "BB", 25: "BB" };
  const won = position({ 1: "WW", 2: "W", 3: "BW", 4: "WW", 5: "WW", 6: "W", 7: "W", ...blue });
  assert.equal(hasWon(won, WHITE), true);
  assert.equal(hasWon(won, BLUE), false);
  const on = position({ 1: "WW", 2: "W", 4: "WW", 5: "WW", 6: "W", 7: "W", 8: "W", 11: "B", ...blue });
  assert.equal(hasWon(on, WHITE), false, "a gap");
  assert.equal(hasWon(on, BLUE), false, "a wall between");
});

test("boloko: the winning step ends the game at once", () => {
  const s = playing({ 1: "WWWWWWWWW", 4: "W", 20: "BB" }, WHITE, 2, 5);
  const { entry } = playAndDescribe(game, s, move(4, 2));
  assert.equal(entry.text, "4–2");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("boloko: a pinned piece counts in its owner's group", () => {
  assert.equal(hasWon(position({ 1: "WWWWWWWW", 2: "WB", 3: "W" }), WHITE), true);
});

test("boloko: drawn when both sides have a piece pinned for good", () => {
  assert.equal(isDead(position({ 1: "BW", 10: "BB", 20: "WW", 25: "WB" })), true);
  assert.equal(isDead(position({ 1: "BW", 10: "BB", 20: "WW", 25: "W" })), false);
  const s = playing({ 1: "BW", 10: "BB", 12: "WW", 24: "B", 25: "W" }, BLUE, 1, 3);
  game.applyMove(s, move(24, 25));
  assert.deepEqual(game.outcome(s), { winner: 0 });
});

// The slow reference: every position reachable by one or more steps.
function reachable(pos, p, dice, out = new Set()) {
  if (hasWon(pos, p)) return out;
  for (const m of steps(pos, p, dice)) {
    const next = { n: [null, pos.n[1].slice(), pos.n[2].slice()], pin: pos.pin.slice() };
    step(next, p, m.from, m.to);
    out.add(JSON.stringify([[...next.n[1]], [...next.n[2]], [...next.pin]]));
    const rest = dice.slice();
    rest.splice(rest.indexOf(m.die), 1);
    reachable(next, p, rest, out);
  }
  return out;
}

test("boloko: plays() finds every way to use a roll, and pins stay consistent", () => {
  const rng = seededRng(3);
  for (let g = 0; g < 4; g++) {
    const s = newGame(game);
    while (!game.outcome(s)) {
      if (s.phase === "move" && !s.moved && s.rolled[0] !== s.rolled[1]) {
        const all = plays(s.pos, s.turn, s.dice).map(({ pos }) => JSON.stringify([[...pos.n[1]], [...pos.n[2]], [...pos.pin]]));
        assert.deepEqual(all.sort(), [...reachable(s.pos, s.turn, s.dice)].sort());
      }
      const legal = game.legalMoves(s);
      game.applyMove(s, game.toMove(s) === CHANCE ? sampleChance(game, s, rng) : legal[Math.floor(rng() * legal.length)]);
      for (const p of [WHITE, BLUE]) assert.equal(s.pos.n[p].reduce((a, b) => a + b), 10);
      for (let i = 0; i < SPACES; i++) {
        const both = s.pos.n[WHITE][i] > 0 && s.pos.n[BLUE][i] > 0;
        assert.equal(s.pos.pin[i] > 0, both);
        if (both) assert.equal(s.pos.n[s.pos.pin[i]][i], 1);
      }
    }
  }
});

test("boloko: the AI plays legal games out, wins when it can and sees both sides alike", () => {
  const s = newGame(game);
  const rng = seededRng(5);
  for (let ply = 0; !game.outcome(s); ply++) {
    assert.ok(ply < 3000, "the game did not end");
    const legal = game.legalMoves(s);
    const m = game.toMove(s) === CHANCE ? sampleChance(game, s, rng) : game.aiMove(s) ?? legal[0];
    assert.ok(legal.some((l) => moveKey(l) === moveKey(m)), `illegal AI move ${m}`);
    game.applyMove(s, m);
  }
  assert.deepEqual(chooseStep(position({ 1: "WWWWWWWWW", 4: "W", 20: "BB" }), WHITE, [[2, 5]], false), { from: 3, to: 1, die: 2 });
  const a = position({ 2: "WWW", 5: "BW", 9: "W", 12: "BB", 20: "WB", 24: "W" });
  const b = position({ 24: "BBB", 21: "WB", 17: "B", 14: "WW", 6: "BW", 2: "B" });
  assert.ok(Math.abs(evaluate(a, WHITE) - evaluate(b, BLUE)) < 1e-9);
});
