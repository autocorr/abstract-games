import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/sea-battle-tafl/game.js";
import { chooseMove, searchBoard } from "../games/sea-battle-tafl/ai.js";
import { BLACK, WHITE, SHIP, QUIET_LIMIT, enclosed, surrounded } from "../games/sea-battle-tafl/rules.js";
import { boardSearch, MATE, LIMIT, CAPTURES, fromOf, toOf } from "../common/ai/board-search.js";
import { newGame } from "../common/engine.js";
import { describeMove } from "../common/log.js";
import { seededRng, shuffle } from "../common/rng.js";

const sq = (s, name) => s.board.cells.find((c) => c.tags.name === name).id;
const path = (s, text) => text.split("-").map((n) => sq(s, n));

// A position with pieces on the named squares; "S" prefix marks the ship.
function position({ white = [], black = [], ship = "e5", turn = BLACK }) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const n of black) s.cells[sq(s, n)] = BLACK;
  for (const n of white) s.cells[sq(s, n)] = WHITE;
  s.cells[sq(s, ship)] = WHITE | SHIP;
  s.turn = turn;
  s.moves = null;
  s.seen = [];
  return s;
}

test("16 attackers, 8 defenders and the ship; Black moves first", () => {
  const s = newGame(game, {});
  const count = (v) => [...s.cells].filter((x) => x === v).length;
  assert.equal(count(BLACK), 16);
  assert.equal(count(WHITE), 8);
  assert.equal(s.cells[sq(s, "e5")], WHITE | SHIP);
  assert.equal(game.toMove(s), BLACK);
});

test("custodial captures by the moving piece only; moving in is safe", () => {
  const s = position({ black: ["a1", "c4", "c6"], white: ["c5", "h8"], ship: "g5" });
  game.applyMove(s, path(s, "a1-a5"));
  assert.equal(s.cells[sq(s, "c5")], WHITE, "a5 is not adjacent");
  const t = position({ black: ["b1", "c6", "a8"], white: ["c5", "h8"], ship: "g5" });
  const info = game.applyMove(t, path(t, "b1-b5"));
  assert.equal(info.captured.length, 0, "no partner on d5");
  const u = position({ black: ["d1", "b5"], white: ["c5", "h8"], ship: "g5" });
  assert.equal(describeMove(game, u, path(u, "d1-d5")), "d1–d5×c5");
  game.applyMove(u, path(u, "d1-d5"));
  assert.equal(u.cells[sq(u, "c5")], 0);
  // Moving into a sandwich is safe.
  const v = position({ black: ["b5", "d5", "a9"], white: ["c1", "h8"], ship: "g4", turn: WHITE });
  game.applyMove(v, path(v, "c1-c5"));
  assert.equal(v.cells[sq(v, "c5")], WHITE);
});

test("the treasure ship neither captures nor assists", () => {
  const s = position({ black: ["d5", "a9"], white: ["h8"], ship: "f1", turn: WHITE });
  game.applyMove(s, path(s, "f1-f5"));
  // f5 reached... it is not an edge; d5 not captured (ship unarmed, no partner).
  assert.equal(s.cells[sq(s, "d5")], BLACK);
  const t = position({ black: ["d5", "a9"], white: ["e1", "h8"], ship: "c5", turn: WHITE });
  game.applyMove(t, path(t, "e1-e5"));
  assert.equal(t.cells[sq(t, "d5")], BLACK, "ship does not assist");
});

test("the ship is captured only on all four sides; escape at the edge", () => {
  const s = position({ black: ["d5", "f5", "e6", "a9"], white: ["h8"], ship: "e5" });
  game.applyMove(s, path(s, "a9-a4"));
  assert.equal(s.winner, null);
  s.turn = BLACK; s.moves = null;
  game.applyMove(s, path(s, "a4-e4"));
  assert.equal(s.winner, BLACK);
  const t = position({ black: ["a1"], white: ["h8"], ship: "e5", turn: WHITE });
  game.applyMove(t, path(t, "e5-e9"));
  assert.equal(t.winner, WHITE);
});

test("enclosing every white piece wins for Black", () => {
  const ring = ["d4", "e3", "f4", "g5", "f6", "e7", "d6"];
  const s = position({ black: [...ring, "a1"], white: ["e4"], ship: "e5" });
  game.applyMove(s, path(s, "a1-a5"));
  assert.equal(s.winner, null);
  s.turn = BLACK; s.moves = null;
  game.applyMove(s, path(s, "a5-c5"));
  assert.equal(s.winner, BLACK);
});

test("a third repetition loses for White; quiet limit draws", () => {
  const s = position({ black: ["a1"], white: ["h8"], ship: "e5" });
  s.seen = [String.fromCharCode(s.turn, ...s.cells)];
  for (let i = 0; i < 2 && s.winner === null; i++) {
    for (const m of ["a1-a2", "h8-h7", "a2-a1", "h7-h8"]) game.applyMove(s, path(s, m));
  }
  assert.equal(s.winner, BLACK);
  const t = position({ black: ["a1"], white: ["h8"], ship: "e5" });
  t.quiet = QUIET_LIMIT - 1;
  game.applyMove(t, path(t, "a1-a2"));
  assert.equal(t.winner, 0);
});

// --- The AI ---------------------------------------------------------------

const played = (s, m) => { const t = game.clone(s); game.applyMove(t, m); return t; };
const movesOf = (b) => { const out = new Int32Array(768); return [...out.subarray(0, b.generate(out, 0))]; };
const pair = (m) => [fromOf(m), toOf(m)];
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// The unfinished positions of random games, in which a player hardly ever lets
// the other win at once.
function* randomPositions(rng, games) {
  for (let g = 0; g < games; g++) {
    const s = newGame(game, {});
    while (!game.outcome(s)) {
      yield s;
      let m;
      for (let i = 0; i < 6; i++) {
        m = pick(game.legalMoves(s), rng);
        const t = played(s, m);
        if (game.outcome(t) || !searchBoard(t).winningMove()) break;
      }
      game.applyMove(s, m);
    }
  }
}

// Attackers in a loose ring around the ship and some defenders, a few of them
// elsewhere: enclosures, captures and blocked pieces come up often.
const RING = ["c5", "d6", "e7", "f6", "g5", "f4", "e3", "d4"];
const isOver = (s) => enclosed(s.cells) || surrounded(s.cells, sq(s, "e5")) || !game.legalMoves(s).length;
function ringed(rng, turn = BLACK) {
  const names = newGame(game, {}).board.cells.map((c) => c.tags.name);
  const free = shuffle(names.filter((n) => n !== "e5" && !RING.includes(n)), rng), out = Math.floor(rng() * 3);
  const s = position({
    black: [...shuffle([...RING], rng).slice(out), ...free.splice(0, out + 1)],
    white: [...["d5", "e6", "e4", "f5"].filter((n) => rng() < 0.4 && free.includes(n)), ...free.filter((n) => !"d5 e6 e4 f5".includes(n)).slice(0, rng() < 0.4 ? 1 : 0)],
    turn,
  });
  return isOver(s) ? ringed(rng, turn) : s;
}

// The same with three attackers beside the ship.
function beset(rng) {
  const s = ringed(rng);
  for (const name of shuffle(["d5", "e6", "e4", "f5"], rng).slice(1)) s.cells[sq(s, name)] = BLACK;
  s.moves = null;
  return isOver(s) ? beset(rng) : s;
}

test("the AI's board plays by the rules, and takes moves back", () => {
  const rng = seededRng(1), reasons = {};
  let captures = 0;
  const check = (s) => {
    const b = searchBoard(s), before = [b.key1(), b.key2(), b.score(), ...b.cells].join(), moves = movesOf(b);
    assert.deepEqual(moves.map(pair).map(String).sort(), game.legalMoves(s).map(String).sort());
    for (const m of shuffle(moves, rng).slice(0, 12).concat(moves.filter((m) => m & CAPTURES || played(s, pair(m)).reason))) {
      const t = played(s, pair(m)), fresh = searchBoard(t), over = game.outcome(t);
      assert.equal((m & CAPTURES) !== 0, t.captured.some((id) => !(s.cells[id] & SHIP)));
      if (m & CAPTURES) captures++;
      b.play(m);
      if (over && t.reason !== "blocked" && t.reason !== "quiet" && t.reason !== "repeated") {
        assert.equal(b.verdict(1), 1 - MATE);
        reasons[t.reason] = (reasons[t.reason] || 0) + 1;
      } else {
        assert.notEqual(b.verdict(1), 1 - MATE);
        assert.deepEqual([b.key1(), b.key2(), ...b.cells], [fresh.key1(), fresh.key2(), ...t.cells]);
        assert.ok(Math.abs(b.score() - fresh.score()) <= 1);
      }
      b.unplay(m);
    }
    b.pass();
    b.unpass();
    assert.equal([b.key1(), b.key2(), b.score(), ...b.cells].join(), before);
  };
  let n = 0;
  for (const s of randomPositions(rng, 6)) if (n++ % 6 === 0) check(s);
  for (let i = 0; i < 250; i++) check(ringed(rng, i % 3 ? BLACK : WHITE));
  for (let i = 0; i < 20; i++) check(beset(rng));
  assert.ok(captures > 30 && reasons.enclosed > 15 && reasons.escaped > 20 && reasons.taken > 5, JSON.stringify({ captures, ...reasons }));
});

test("the AI sees the ship reach the edge and the fourth attacker close in", () => {
  const rng = seededRng(2), wins = { [BLACK]: 0, [WHITE]: 0 };
  const check = (s) => {
    const found = searchBoard(s).winningMove();
    const winning = game.legalMoves(s).filter((m) => ["escaped", "taken"].includes(played(s, m).reason)).map(String);
    assert.equal(found !== 0, winning.length > 0);
    if (!found) return;
    wins[s.turn]++;
    assert.ok(winning.includes(String(pair(found))) && movesOf(searchBoard(s)).includes(found));
    assert.deepEqual(game.aiMove(s, { timeMs: 0, iterations: 1, rng }), pair(found));
  };
  let n = 0;
  for (const s of randomPositions(rng, 6)) {
    if (n++ % 5) continue;
    check(s);
    check({ ...s, turn: 3 - s.turn, moves: null });
  }
  for (let i = 0; i < 40; i++) check(beset(rng));
  // The fourth attacker captures as it closes in.
  check(position({ black: ["d5", "f5", "e6", "a4", "g4"], white: ["f4"] }));
  assert.ok(wins[BLACK] > 5 && wins[WHITE] > 20, JSON.stringify(wins));
});

const fixedDepth = (s, maxDepth, seed = 1) => {
  const stats = {}, move = chooseMove(s, { timeMs: Infinity, maxDepth, reduce: false, rng: seededRng(seed), stats });
  return { move, score: stats.score + 0 };   // no -0
};

// The worth of a position to the side to move by the plainest search, with no
// table, order of moves or passing.
function plainScore(b, depth, alpha = -Infinity, beta = Infinity, ply = 0) {
  const known = ply ? b.verdict(ply) : null;
  if (known !== null) return known;
  if (b.winningMove()) return MATE - ply - 1;
  if (!depth) return b.score();
  let best = ply - MATE;
  for (const m of movesOf(b)) {
    b.play(m);
    best = Math.max(best, -plainScore(b, depth - 1, -beta, -Math.max(alpha, best), ply + 1));
    b.unplay(m);
    if (best >= beta) break;
  }
  return best;
}

test("the AI's search finds what trying every move does", () => {
  const rng = seededRng(3);
  let decided = 0, n = 0;
  const check = (s, depth) => {
    const { move, score } = fixedDepth(s, depth);
    // Sums kept up move by move may round differently.
    assert.ok(Math.abs(score - plainScore(searchBoard(s), depth)) <= 1);
    if (Math.abs(score) > MATE - 100) decided++;
    assert.ok(game.legalMoves(s).some((m) => String(m) === String(move)));
  };
  for (const s of randomPositions(rng, 4)) if (n++ % 25 === 0) check(s, 1 + n % 2);
  for (let i = 0; i < 24; i++) check(ringed(rng, i % 2 ? BLACK : WHITE), 1 + i % 3);
  assert.ok(decided > 5, String(decided));
});

// A few pieces anywhere, where wins and losses are near.
function sparse(rng, turn) {
  const s = newGame(game, {}), free = shuffle(s.board.cells.filter((c) => !c.tags.edges.length).map((c) => c.id), rng);
  s.cells.fill(0);
  s.cells[free.pop()] = WHITE | SHIP;
  for (let i = 4 + Math.floor(rng() * 5); i > 0; i--) s.cells[free.pop()] = BLACK;
  for (let i = Math.floor(rng() * 3); i > 0; i--) s.cells[free.pop()] = WHITE;
  Object.assign(s, { turn, moves: null, seen: [] });
  return enclosed(s.cells) || surrounded(s.cells, s.cells.indexOf(WHITE | SHIP)) || !game.legalMoves(s).length ? sparse(rng, turn) : s;
}

test("with its shortcuts too, the AI claims no win or loss that is not there", () => {
  const rng = seededRng(4), claims = { won: 0, lost: 0 };
  for (let i = 0; i < 4000; i++) {
    const s = sparse(rng, i % 4 ? BLACK : WHITE), stats = {};
    chooseMove(s, { timeMs: Infinity, maxDepth: 4, rng, stats });
    const plies = MATE - Math.abs(stats.score);
    if (plies < 3 || plies > 5) continue;
    // Within that many plies, the last of which is told without playing it.
    if (stats.score > 0) {
      claims.won++;
      assert.ok(plainScore(searchBoard(s), plies - 1, stats.score - 1, stats.score) >= stats.score);
    } else {
      claims.lost++;
      assert.ok(plainScore(searchBoard(s), plies - 1, stats.score, stats.score + 1) <= stats.score);
    }
  }
  assert.ok(claims.won > 5 && claims.lost > 50, JSON.stringify(claims));
});

test("the AI's search leaves the board as it was", () => {
  const rng = seededRng(5);
  for (let i = 0; i < 6; i++) {
    const s = newGame(game, {});
    for (let k = 0; k < 6; k++) { const quiet = game.legalMoves(s).filter((m) => !game.outcome(played(s, m))); game.applyMove(s, pick(quiet, rng)); }
    const b = searchBoard(s), state = () => [b.side(), b.key1(), b.key2(), ...b.cells].join(), before = state();
    boardSearch(b, { timeMs: Infinity, maxDepth: 4, lateMoves: 12, rng });
    assert.equal(state(), before);
  }
});

test("a capture or a pass starts the AI's count and its memory of positions again", () => {
  const s = position({ black: ["d1", "b5", "e8", "e2"], white: ["c5", "i9"], ship: "g5" });
  s.quiet = QUIET_LIMIT - 1;
  const b = searchBoard(s), take = movesOf(b).find((m) => m & CAPTURES), other = movesOf(b).find((m) => !(m & CAPTURES));
  b.play(take);
  assert.equal(b.verdict(1), null);
  b.unplay(take);
  b.play(other);
  assert.equal(b.verdict(1), 0);
  b.unplay(other);
  b.pass();
  b.play(movesOf(b).find((m) => !(m & CAPTURES)));
  assert.equal(b.verdict(2), null);
});

test("the AI encloses White when it can", () => {
  const s = position({ black: [...RING.slice(1), "c1"], white: ["d5"] });
  const { move, score } = fixedDepth(s, 1);
  assert.deepEqual([move, score], [path(s, "c1-c5"), MATE - 1]);
  assert.equal(played(s, move).reason, "enclosed");
});

// The ship's moves to the edge in `s`, were White to move.
function escapes(s) {
  const ship = s.cells.indexOf(WHITE | SHIP);
  return game.legalMoves({ ...s, turn: WHITE, moves: null }).filter(([a, b]) => a === ship && s.board.cells[b].tags.edges.length);
}

test("the AI, as Black, blocks the ship's lane and opens none", () => {
  const limits = { timeMs: Infinity, maxNodes: 2000 };
  const closed = position({ black: ["e8", "e2", "b5", "h5", "a1"], white: ["i9"] });
  const open = position({ black: ["e2", "b5", "h5", "a8"], white: ["i9"] });
  assert.deepEqual([escapes(closed).length, escapes(open).length], [0, 1]);
  for (const s of [closed, open]) for (let seed = 0; seed < 4; seed++) {
    assert.equal(escapes(played(s, chooseMove(s, { ...limits, rng: seededRng(seed) }))).length, 0);
  }
});

test("the AI knows that repeating the position a third time loses for White", () => {
  const start = position({ black: ["a1", "e8", "e2", "b5", "h5"], white: ["i9"] });
  const back = ["a1-a2", "i9-i8", "a2-a1", "i8-i9"];
  start.seen = [String.fromCharCode(start.turn, ...start.cells)];
  for (const m of [...back, ...back.slice(0, 3)]) game.applyMove(start, path(start, m));
  // White, to move, has come to where i8-i9 repeats the first position a third time.
  assert.equal(played(start, path(start, "i8-i9")).reason, "repeated");
  const worth = (s, name) => {
    const b = searchBoard(s), m = movesOf(b).find((x) => String(pair(x)) === String(path(s, name)));
    b.play(m);
    return b.verdict(1);
  };
  assert.ok(worth(start, "i8-i9") > LIMIT, "won for Black, to move");
  assert.ok(worth({ ...start, seen: start.seen.slice(4) }, "i8-i9") === null, "the second time is nothing yet");
  // In the search itself, coming back once is enough.
  const b = searchBoard({ ...start, seen: [], quiet: 0 }), names = ["i8-i9", "a1-a2", "i9-i8", "a2-a1"];
  names.forEach((name, i) => {
    b.play(movesOf(b).find((x) => String(pair(x)) === String(path(start, name))));
    assert.equal(b.verdict(i + 1) !== null, i === 3);
  });
  assert.ok(b.verdict(4) < -LIMIT, "lost for White, to move");
  const move = chooseMove(start, { timeMs: Infinity, maxNodes: 2000, rng: seededRng(1) });
  assert.notEqual(String(move), String(path(start, "i8-i9")));
});

test("the AI counts the plies without a capture", () => {
  const s = position({ black: ["a1", "e8", "e2", "b5", "h5"], white: ["i9"] });
  s.quiet = QUIET_LIMIT - 1;
  const b = searchBoard(s), m = movesOf(b)[0];
  b.play(m);
  assert.equal(b.verdict(1), 0);
  b.unplay(m);
  assert.equal(b.verdict(1), null);
  assert.equal(new Set([0, 5, QUIET_LIMIT - 2, QUIET_LIMIT - 1].map((quiet) => searchBoard({ ...s, quiet }).key1())).size, 3);
});

test("each position has a key of its own, in both halves", () => {
  const texts = new Map(), halves = [new Map(), new Map()];
  for (const s of randomPositions(seededRng(8), 8)) {
    if (s.quiet > 100) continue;   // from some number on, the keys tell it
    const text = [...s.cells, s.turn].join(), b = searchBoard(s), turned = searchBoard({ ...s, turn: 3 - s.turn });
    [b.key1(), b.key2()].forEach((key, i) => {
      assert.equal(halves[i].get(key) ?? text, text);
      halves[i].set(key, text);
      assert.equal(texts.get(text + i) ?? key, key);
      texts.set(text + i, key);
      assert.notEqual(key, [turned.key1(), turned.key2()][i]);
    });
  }
});

test("for either side to move the evaluation agrees with the engine that trained it", () => {
  // Cells by id, the player to move, and the score in logits.
  for (const [cells, turn, logits] of [
    ["000000100101021000016211100000000000000200010000000202000100011002010000001100200", 1, 0.707],
    ["101002100100200100001610200000000010000100000001000000000100001211002010002000020", 1, 1.203],
    ["000100010010000000001010020000200000000160000000101000200000101010020010001100210", 1, -0.168],
    ["001002000000000000010000000001120010100000001160102010000000201020000000010010002", 2, 1.722],
    ["101000000101000010000010061020000000000000110010000200001202000000010000120110000", 2, 0.304],
    ["000100000011000012000010200012022010020006010001010020000001200010101000000010000", 2, 2.826],
  ]) {
    const s = newGame(game, {});
    Object.assign(s, { cells: Uint8Array.from(cells, Number), turn, moves: null });
    assert.ok(Math.abs(searchBoard(s).score() / 1000 - logits) < 0.002);
  }
});

test("the AI keeps to its time and its number of positions", (t) => {
  let clock = 0;
  const { mock } = t.mock.method(performance, "now", () => clock++);
  const timed = {};
  chooseMove(newGame(game, {}), { timeMs: 20, rng: seededRng(1), stats: timed });
  mock.restore();
  assert.ok(timed.nodes < 10000);
  const counted = {};
  chooseMove(newGame(game, {}), { timeMs: Infinity, maxNodes: 3000, rng: seededRng(1), stats: counted });
  assert.ok(counted.depth > 1 && counted.nodes <= 3001);
});
