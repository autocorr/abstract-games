import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/paco-sako/game.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";
import {
  WHITE, BLACK, K, LETTERS, other, pieceOf, asCell, kingSquare, clonePosition, plies, playPly, plyKey, describePly, inSako, threatens,
  startPosition,
} from "../games/paco-sako/rules.js";
import { search, turnsFrom } from "../games/paco-sako/ai.js";
import { newSums, setSums, updateSums, networkScore, evaluate } from "../games/paco-sako/evaluate.js";
import { MATE } from "../common/ai/board-search.js";

const sq = (name) => name.charCodeAt(0) - 97 + 8 * (name[1] - 1);
const nameOf = (id) => String.fromCharCode(97 + (id & 7)) + (1 + (id >> 3));
const text = (m) => (Array.isArray(m) ? m.map(nameOf).join("-") : m);
const named = (s) => game.legalMoves(s).map(text).sort();
const has = (s, m) => named(s).includes(m);
const play = (s, ...ms) => {
  for (const m of ms) {
    const move = game.legalMoves(s).find((x) => text(x) === m);
    assert.ok(move, `${m} is legal among ${named(s)}`);
    game.applyMove(s, move);
  }
  return s;
};
// White's piece and Black's on a square: "N.", ".P", "NP" or "..".
const at = (s, name) => [WHITE, BLACK].map((p) => LETTERS[pieceOf(s.cells[sq(name)], p)] || ".").join("");

// A position from { e1: "K.", d5: "NP", ... }.
function position(pieces, { turn = WHITE, castling = 0 } = {}) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [name, [w, b]] of Object.entries(pieces)) {
    s.cells[sq(name)] = asCell(Math.max(0, LETTERS.indexOf(w)), WHITE) | asCell(Math.max(0, LETTERS.indexOf(b)), BLACK);
  }
  Object.assign(s, { turn, castling, last: [] });
  return game.refresh(s);
}
const KINGS = { a1: "K.", h8: ".K" };

test("a new game has chess's twenty first moves", () => {
  assert.equal(game.legalMoves(newGame(game, {})).length, 20);
});

test("a piece unites with an enemy piece, and either player moves the union", () => {
  const s = play(newGame(game, {}), "e2-e4", "d7-d5", "e4-d5");
  assert.equal(at(s, "d5"), "PP");
  assert.equal(at(s, "e4"), "..");
  // Black's Pawn moves the union its own way, to empty squares only.
  play(s, "d5-d4");
  assert.equal(at(s, "d4"), "PP");
  assert.equal(at(s, "d5"), "..");
  assert.deepEqual(named(s).filter((m) => m.startsWith("d4")), ["d4-d5"]);
});

test("a union moves only to empty squares", () => {
  const s = position({ ...KINGS, d4: "RP", d6: ".P", f4: "PN", b4: "P." });
  assert.deepEqual(named(s).filter((m) => m.startsWith("d4")), ["d4-c4", "d4-d1", "d4-d2", "d4-d3", "d4-d5", "d4-e4"]);
});

test("a piece entering a union releases the friendly piece, which moves on", () => {
  const s = position({ ...KINGS, b1: "N.", c3: "BP", e5: "RP", e7: ".P" });
  play(s, "b1-c3");
  assert.equal(game.toMove(s), WHITE);
  assert.equal(at(s, "c3"), "NP");
  assert.equal(game.forcedCell(s), sq("c3"));
  assert.ok(game.legalMoves(s).every((m) => m[0] === sq("c3")));
  play(s, "c3-e5");   // the Bishop releases the Rook
  assert.equal(at(s, "e5"), "BP");
  play(s, "e5-e7");   // which unites with the Pawn
  assert.equal(at(s, "e7"), "RP");
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.forcedCell(s), null);
});

test("a chain that cannot be finished is not allowed", () => {
  // The Pawn a Rook would release on d4 is blocked.
  const blocked = position({ ...KINGS, d1: "R.", d4: "PN", d5: "P.", e8: "R." });
  assert.ok(!has(blocked, "d1-d4"));
  const open = position({ ...KINGS, d1: "R.", d4: "PN", e8: "R." });
  assert.ok(has(open, "d1-d4"));
});

test("a chain does not go round in circles", () => {
  const s = position({ ...KINGS, h1: "R.", h5: "NP", f4: "NP" });
  play(s, "h1-h5");                    // releases a Knight at h5
  play(s, "h5-f4");                    // releases a Knight at f4
  play(s, "f4-h5");                    // releases the Rook at h5
  assert.ok(has(s, "h5-h1"), "the Rook may go home");
  const rng = seededRng(5);
  for (let n = 0; game.toMove(s) === WHITE; n++) {
    assert.ok(n < 50, "the turn ends");
    const back = game.legalMoves(s).filter((m) => describePly(s, m).releases);
    const from = back.length ? back : game.legalMoves(s);
    game.applyMove(s, from[Math.floor(rng() * from.length)]);
  }
});

test("uniting with the King wins, by a chain too", () => {
  const s = position({ a1: "K.", c4: "B.", f7: "RP", f5: ".K" });
  assert.ok(inSako(s, BLACK));
  play(s, "c4-f7", "f7-f5");
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "paco");
  assert.deepEqual(game.legalMoves(s), []);
});

test("Kings move only to empty squares, and may stay in Ŝako", () => {
  const s = position({ d4: "K.", d5: ".P", e4: "PN", h8: ".K", a4: ".R", b7: "P." });
  assert.ok(!has(s, "d4-d5") && !has(s, "d4-e4"));
  assert.ok(inSako(s, WHITE));
  assert.ok(has(s, "b7-b8"), "Ŝako need not be answered");
  assert.ok(has(s, "d4-c4"), "a King may move into it");
  assert.match(game.turnHint(s, null), /Ŝako!/);
  assert.ok(game.markers(s).some((m) => m.kind === "check" && m.id === sq("d4")));
});

test("en passant moves the Pawn, and its partner, back to be met", () => {
  const alone = play(position({ ...KINGS, d2: "P.", e4: ".P" }), "d2-d4", "e4-d3");
  assert.equal(at(alone, "d3"), "PP");
  assert.equal(at(alone, "d4"), "..");
  assert.equal(game.toMove(alone), WHITE);

  // The Knight met on d3 is released there: the library's test
  // en_passant_chain_sako.
  const pair = position({ e1: "K.", d2: "PN", c4: ".P", h8: ".K" });
  play(pair, "d2-d4");
  assert.ok(inSako(pair, WHITE));
  play(pair, "c4-d3", "d3-e1");
  assert.deepEqual(game.outcome(pair), { winner: BLACK });
});

test("en passant is open for one turn only", () => {
  const s = play(position({ ...KINGS, d2: "P.", e4: ".P", a7: ".P" }), "d2-d4", "a7-a6", "a1-a2");
  assert.ok(!has(s, "e4-d3"));
});

test("a chain may meet the same Pawn twice en passant (the library's puzzle)", () => {
  const cells = {};
  // Unions in the library's FEN: lower case for Black's cheaper piece, with
  // the letters below as [Black's, White's]; upper case the other way about.
  const UNIONS = { a: "PP", c: "PR", d: "PN", e: "PB", f: "PQ", h: "RR", l: "RQ", s: "NB", t: "NQ" };
  "1lb1k3/8/1tApS3/2p2p2/1A2P1A1/1p1Ps1P1/2C1T2p/R1B1K2R".split("/").forEach((line, i) => {
    let c = 0;
    for (const ch of line) {
      if (/\d/.test(ch)) { c += Number(ch); continue; }
      const u = UNIONS[ch.toLowerCase()], lower = ch === ch.toLowerCase();
      const single = "pnbrqk".includes(ch.toLowerCase());
      cells["abcdefgh"[c++] + (8 - i)] = single ? (lower ? "." + ch.toUpperCase() : ch + ".") : lower ? u[1] + u[0] : u;
    }
  });
  const s = position(cells, { castling: 3 });
  assert.ok(!inSako(s, BLACK));
  play(s, "c2-c4");
  assert.ok(inSako(s, WHITE));
});

test("a Pawn promotes at the end of a turn, in a chain, and when the opponent moves it", () => {
  const end = play(position({ ...KINGS, c7: "P." }), "c7-c8");
  assert.equal(game.toMove(end), WHITE);
  assert.deepEqual(named(end), ["promote:B", "promote:N", "promote:Q", "promote:R"]);
  play(end, "promote:N");
  assert.equal(at(end, "c8"), "N.");
  assert.equal(game.toMove(end), BLACK);

  // The library's test promotion_chain_sako.
  const chain = position({ a1: "K.", d6: ".K", d7: "P.", e8: "BP", f7: "BP" });
  play(chain, "d7-e8", "promote:N", "e8-f7", "f7-e8", "e8-d6");
  assert.deepEqual(game.outcome(chain), { winner: WHITE });

  const gift = play(position({ ...KINGS, c2: "R.", c5: ".P", d1: "NP" }), "d1-e3", "c5-c4", "e3-f1");
  assert.equal(game.toMove(gift), BLACK);
  assert.ok(game.legalMoves(gift).every((m) => typeof m === "string"));
  play(gift, "promote:Q");
  assert.equal(at(gift, "f1"), "NQ");
  assert.equal(game.toMove(gift), BLACK, "Black still has a move");
});

test("a Pawn on its first or second rank may move two squares", () => {
  const s = position({ ...KINGS, c1: "P.", d2: "P.", e3: "P." });
  assert.ok(has(s, "c1-c3") && has(s, "d2-d4") && !has(s, "e3-e5"));
  play(s, "c1-c3");
  assert.equal(s.ep, -1, "en passant only from the second rank");
});

test("castling takes the Rook's partner along", () => {
  const s = play(position({ e1: "K.", h1: "RN", e8: ".K" }, { castling: 1 }), "e1-g1");
  assert.equal(at(s, "g1"), "K.");
  assert.equal(at(s, "f1"), "RN");
  assert.equal(at(s, "h1"), "..");
});

test("castling needs the King's path free of threats, chains included", () => {
  const free = { e1: "K.", h1: "R.", a1: "R.", e8: ".K" };
  assert.ok(has(position(free, { castling: 3 }), "e1-g1"));
  // Only the King's squares count: b1 and h1 may be threatened.
  const rooks = position({ ...free, b8: ".R", h8: ".R" }, { castling: 3 });
  assert.ok(has(rooks, "e1-g1") && has(rooks, "e1-c1"));
  // The Rook on a5 enters f5 and releases a Rook onto the f file.
  const chained = position({ ...free, a5: ".R", f5: "PR" }, { castling: 3 });
  assert.ok(!has(chained, "e1-g1") && has(chained, "e1-c1"));
  // A union threatens nothing.
  assert.ok(has(position({ ...free, f5: "PR" }, { castling: 3 }), "e1-g1"));
});

test("a Rook that has left its square may not castle, however it left", () => {
  // Moved off and back in a union by the enemy.
  const s = position({ e8: ".K", a8: "NR", c7: ".P", h1: "K." }, { castling: 8 });
  play(s, "a8-b6", "c7-c6", "b6-a8");
  assert.ok(!has(s, "e8-c8"));
  // Released by another piece, which may not castle in its place.
  const released = position({ e1: "K.", h1: "RN", g3: "N.", e8: ".K" }, { castling: 1 });
  play(released, "g3-h1", "h1-h2", "e8-e7");
  assert.equal(at(released, "h1"), "NN");
  assert.ok(!has(released, "e1-g1"));
});

test("fifty moves each without progress, and threefold repetition, draw", () => {
  const s = position({ ...KINGS, b1: "R." });
  s.clock = 98;
  play(s, "b1-b2", "h8-h7");
  assert.equal(s.reason, "progress");
  assert.deepEqual(game.outcome(s), { winner: 0 });

  const united = position({ ...KINGS, b1: "R.", b5: ".N" });
  united.clock = 99;
  play(united, "b1-b5");
  assert.equal(united.clock, 0);

  const r = position(KINGS);
  for (let i = 0; i < 2; i++) play(r, "a1-b1", "h8-g8", "b1-a1", "g8-h8");
  assert.equal(r.reason, "repetition");
});

test("a player with no legal move draws", () => {
  const s = position({ a1: "K.", a2: "PP", b2: "PP", b1: "PP", a3: "NP", b3: "PP", h8: ".K" });
  // (White's Knight can still move: not yet stuck.)
  assert.equal(game.outcome(s), null);
  const stuck = position({ a1: "K.", a2: "PP", b2: "PP", b1: "PP", a3: "PP", a4: ".P", b3: "PP", b4: ".P", h8: ".K" });
  assert.equal(stuck.reason, "stuck");
  assert.deepEqual(game.outcome(stuck), { winner: 0 });
});

test("the log uses the library's notation", () => {
  const s = newGame(game, {});
  const log = (...ms) => ms.map((m) => {
    const move = game.legalMoves(s).find((x) => text(x) === m);
    const out = game.moveText(s, move);
    game.applyMove(s, move);
    return out;
  });
  assert.deepEqual(log("e2-e4", "d7-d5", "e4-d5", "d8-d5", "d5-d4", "g1-f3", "g8-f6", "f3-d4", "d4-d3"),
    ["e2>e4", "d7>d5", "e4xd5", "Qd8>Pd5", ">d4", "Ng1>f3", "Ng8>f6", "Nf3xd4", "PNd4>d3"]);
});

// Every threat found by following each turn in full.
function reachable(s) {
  const out = new Set(), seen = new Set(), stack = [s];
  while (stack.length) {
    const p = stack.pop();
    for (const move of plies(p)) {
      if (Array.isArray(move)) {
        const x = p.cells[move[1]];
        if (pieceOf(x, other(s.turn)) === K) out.add(move[1]);
      }
      const next = clonePosition(p);
      playPly(next, move);
      if (next.won || next.turn !== s.turn || next.phase === "move") continue;
      const key = plyKey(next);
      if (!seen.has(key)) { seen.add(key); stack.push(next); }
    }
  }
  return out;
}

test("the threat test agrees with playing every chain out", () => {
  let threats = 0, checked = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const rng = seededRng(seed), s = newGame(game, {});
    for (let ply = 0; ply < 160 && !game.outcome(s); ply++) {
      // Prefer unions, and leave the King alone, to reach tangled positions.
      const moves = game.legalMoves(s);
      const calm = moves.filter((m) => typeof m === "string" || describePly(s, m).unites !== K);
      const unite = calm.filter((m) => Array.isArray(m) && describePly(s, m).unites);
      const from = unite.length && rng() < 0.3 ? unite : calm.length ? calm : moves;
      game.applyMove(s, from[Math.floor(rng() * from.length)]);
      if (game.outcome(s) || s.phase !== "move") continue;
      const king = kingSquare(s.cells, other(s.turn));
      const found = threatens(s.cells, s.turn, [king], s.ep);
      assert.equal(found, reachable(s).has(king), `seed ${seed}, ply ${ply}`);
      threats += found;
      checked++;
    }
  }
  assert.ok(threats > 20 && checked - threats > 200, `${threats} threats of ${checked}`);
});

test("the AI takes a King by a chain, and does not leave its own to be taken", () => {
  const win = position({ a1: "K.", c4: "B.", f7: "RP", f5: ".K", h2: "P." });
  for (let n = 0; !game.outcome(win); n++) {
    assert.ok(n < 2);
    game.applyMove(win, mcts(game, win, { timeMs: 20, rng: seededRng(1) }));
  }
  assert.equal(win.winner, WHITE);

  const save = position({ a1: "K.", b2: "P.", h1: ".R", d4: "N.", g8: ".K", g7: ".P" });
  assert.ok(inSako(save, WHITE));
  do game.applyMove(save, mcts(game, save, { timeMs: 20, rng: seededRng(1) })); while (game.toMove(save) === WHITE);
  assert.ok(!inSako(save, WHITE));
});

const kingsOf = (s) => [kingSquare(s.cells, WHITE), kingSquare(s.cells, BLACK)];
function scoreOf(s) {
  const sums = newSums();
  setSums(s, kingsOf(s), sums);
  return evaluate(s, kingsOf(s), networkScore(s.turn, sums));
}

// Positions between turns of random games in which no King is left to be taken.
function* wander(seeds, turns) {
  for (let seed = 1; seed <= seeds; seed++) {
    const rng = seededRng(seed), s = newGame(game, {});
    for (let n = 0; n < turns; n++) {
      yield s;
      const ends = turnsFrom(s, 400).filter((t) => !t.s.won && !threatens(t.s.cells, t.s.turn, [kingSquare(t.s.cells, other(t.s.turn))], t.s.ep));
      if (!ends.length) break;
      const unions = ends.filter((t) => t.s.clock === 0), from = unions.length && rng() < 0.3 ? unions : ends;
      for (const move of from[Math.floor(rng() * from.length)].plies) game.applyMove(s, game.legalMoves(s).find((m) => String(m) === String(move)));
      if (game.outcome(s)) break;
    }
  }
}

test("the AI lists every position a turn can end in, once", () => {
  let chains = 0;
  for (const s of wander(4, 50)) {
    const ends = new Set(), seen = new Set([plyKey(s)]), queue = [s];
    for (const at of queue) {
      for (const move of plies(at)) {
        if (typeof move === "string" && !/[QN]$/.test(move)) continue;
        const next = clonePosition(at);
        playPly(next, move);
        const key = plyKey(next);
        if (next.won || next.turn !== s.turn) ends.add(key);
        else if (!seen.has(key)) { seen.add(key); queue.push(next); }
      }
    }
    const turns = turnsFrom(s, Infinity);
    assert.deepEqual(turns.map((t) => plyKey(t.s)).sort(), [...ends].sort());
    for (const t of turns) {
      const at = clonePosition(s);
      for (const move of t.plies) playPly(at, move);
      assert.equal(plyKey(at), plyKey(t.s));
      if (t.plies.length > 1) chains++;
    }
  }
  assert.ok(chains > 100, `${chains} chains`);
});

test("the network's sums kept up from turn to turn are those of the position", () => {
  for (const s of wander(3, 40)) {
    const sums = newSums(), fresh = newSums(), after = newSums();
    setSums(s, kingsOf(s), sums);
    for (const { s: next } of turnsFrom(s, 400)) {
      if (next.won) continue;
      const changed = [...next.cells.keys()].filter((sq) => next.cells[sq] !== s.cells[sq]);
      updateSums(s, kingsOf(s), sums, next, kingsOf(next), after, changed, changed.length);
      setSums(next, kingsOf(next), fresh);
      assert.deepEqual(after, fresh);
    }
  }
});

test("the evaluation sees both colors alike", () => {
  for (const s of wander(3, 40)) {
    const flipped = { ...s, turn: other(s.turn), castling: s.castling >> 2 | (s.castling & 3) << 2 };
    flipped.cells = s.cells.map((_, sq) => asCell(pieceOf(s.cells[sq ^ 56], BLACK), WHITE) | asCell(pieceOf(s.cells[sq ^ 56], WHITE), BLACK));
    assert.ok(Math.abs(scoreOf(s) - scoreOf(flipped)) <= 1);
  }
});

test("the search finds the value that trying every turn does", () => {
  // A position met on the way is a draw: a union can be moved straight back.
  const plain = (s, depth, ply, past = []) => {
    if (s.won) return ply - MATE;
    if (past.includes(plyKey(s))) return 0;
    if (threatens(s.cells, s.turn, [kingSquare(s.cells, other(s.turn))], s.ep)) return MATE - ply - 1;
    if (!depth) return scoreOf(s);
    const turns = turnsFrom(s, 400);
    return turns.length ? Math.max(...turns.map((t) => -plain(t.s, depth - 1, ply + 1, [...past, plyKey(s)]))) : 0;
  };
  let n = 0;
  for (const s of wander(3, 40)) {
    if (n++ % 9) continue;
    const at = { ...s, history: s.history.slice(-1) };   // no repeats of the game's earlier positions
    for (const depth of [1, 2]) {
      const stats = {};
      search(at, { timeMs: 1e9, maxDepth: depth, luck: 0, reduce: false, rng: seededRng(1), stats });
      assert.ok(Math.abs(stats.score - plain(at, depth, 0)) <= 1, `depth ${depth}: ${stats.score}`);
    }
  }
});

test("the evaluation agrees with the engine that trained it", () => {
  // Cells in hex from a1 on, the side to move (0 White), castling rights, turns
  // without a new union, and the score in logits.
  for (const line of [
    "0004000500000000000000002c010001020100060100000b01080101010000020800080000000000180000080800080b00000010100000000000302000180020 0 0 13 -0.6304",
    "04000300060302040100050101010101000102000000000000000100000000000000000000000800100000000000001008080808080800082000182830180020 1 15 7 0.1053",
    "000003000014000000040000010003000100000600000000000101010001091a00080008000001080800000a1810000000000d00300008002000000000282000 1 0 9 -0.4141",
    "00000305060304000004010200010000010100000102000000000001000009010800080000000000000000000800000000080008281008082010180030180020 1 12 9 -0.1575",
    "0004032d0006000000000100000000000000110019040001000002000900000000090818000021000800000030000b290000000800000000201000000a000000 0 0 12 0.2751",
    "04000305060302040000010001010001010002010000010008000000000000000001000000000000200000000000000000080808080808080010182830181020 1 7 11 -0.1008",
  ]) {
    const [cells, side, castling, clock, logits] = line.split(" ");
    const s = { ...startPosition(), cells: Uint8Array.from(cells.match(/../g), (x) => parseInt(x, 16)), turn: +side + 1, castling: +castling, clock: +clock };
    assert.ok(Math.abs(scoreOf(s) / 1000 - logits) < 0.002, `${scoreOf(s) / 1000}, not ${logits}`);
  }
});
