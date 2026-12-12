import { test } from "node:test";
import assert from "node:assert/strict";
import { mancalaGame, geometry, captureCounts, captureOpposite, captureAcross, lastInOwnStore, SOUTH, NORTH, MAX_LAPS } from "../common/mancala.js";
import { newGame, moveKey } from "../common/engine.js";
import { seededRng } from "../common/rng.js";
import { mcts } from "../common/ai/mcts.js";

// Fixtures: an Oware-like game, a Kalah-like one (sowing into your own
// store, another turn there, captures opposite), and relay sowing.
const abapa = mancalaGame({
  id: "abapa", title: "Abapa", url: import.meta.url,
  skipOrigin: "start", capture: captureCounts([2, 3]), grandSlam: "no-capture", mustFeed: true,
});
const kalah = mancalaGame({
  id: "kalah", title: "Kalah", url: import.meta.url,
  sowStores: true, capture: captureOpposite(), again: lastInOwnStore,
});
const relay = mancalaGame({
  id: "relay", title: "Relay", url: import.meta.url, relay: true, capture: captureOpposite(),
});
// Four rows of seven, each player sowing round their own two rows.
const four = mancalaGame({
  id: "four", title: "Four", url: import.meta.url, houses: 7, rows: 4, seeds: 2, relay: true, capture: captureAcross, goal: 28,
});
const FIXTURES = { abapa, kalah, relay, four };

// A position: South's houses, North's, stores [South, North], to move.
function position(game, south, north, turn = SOUTH, stores = [0, 0]) {
  const s = newGame(game, {});
  s.pits.set([...south, ...north, ...stores]);
  s.turn = turn;
  s.seen = { key: game.mancala.positionKey(s), prev: null };
  return s;
}
const pits = (s) => [...s.pits];

test("the geometry: counter-clockwise circuits, stores only with sowStores", () => {
  const { g } = abapa.mancala;
  assert.equal(g.next[SOUTH][5], 6);
  assert.equal(g.next[SOUTH][11], 0);
  assert.equal(g.next[SOUTH][12], -1);
  const k = kalah.mancala.g;
  assert.equal(k.next[SOUTH][5], 12);
  assert.equal(k.next[SOUTH][12], 6);
  assert.equal(k.next[SOUTH][11], 0);   // past North's store
  assert.equal(k.next[NORTH][11], 13);
  assert.equal(k.next[NORTH][13], 0);
  assert.equal(k.next[NORTH][5], 6);
  assert.equal(g.opposite(0), 11);
  assert.equal(g.opposite(5), 6);
  const cw = mancalaGame({ id: "cw", title: "Cw", url: import.meta.url, direction: "cw" }).mancala.g;
  assert.equal(cw.next[SOUTH][1], 0);
  assert.equal(cw.next[SOUTH][0], 11);
});

test("four rows: each side numbered counter-clockwise round its two rows, sown round them only", () => {
  const g = geometry({ houses: 7, rows: 4 });
  assert.equal(g.n, 14);
  assert.deepEqual([0, 6, 7, 13, 14, 20, 21, 27].map((id) => g.pos[id]), [
    { col: 0, row: 3 }, { col: 6, row: 3 }, { col: 6, row: 2 }, { col: 0, row: 2 },
    { col: 6, row: 0 }, { col: 0, row: 0 }, { col: 0, row: 1 }, { col: 6, row: 1 },
  ]);
  assert.equal(g.next[SOUTH][6], 7);
  assert.equal(g.next[SOUTH][13], 0);
  assert.equal(g.next[SOUTH][14], -1);
  assert.equal(g.next[NORTH][27], 14);
  assert.equal(g.next[NORTH][13], -1);
  assert.deepEqual(g.across(7), [27, 14]);
  assert.deepEqual(g.across(24), [10, 3]);
  assert.deepEqual([0, 7, 14, 21].map(g.isInner), [false, true, false, true]);
  // Two rows: across is the house opposite.
  const two = geometry({ houses: 6 });
  assert.deepEqual(two.across(0), [11]);
  assert.ok(two.isInner(0) && two.isInner(11));
});

// Hawalis's examples (igGameCenter), South's houses: outer row A-G left
// to right (ids 0-6), inner row H-N right to left (7-13); North's outer
// row a-g right to left (14-20), inner row h-n left to right (21-27).
test("four rows: relay sowing round your own side", () => {
  // H (3) sows I, J, K; K held 2: its 3 go to L, M, N; N held 1: its 2 go
  // to A, B; B held 1: its 2 go to C, D, which was empty.
  const s = position(four, [0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0, 1], [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 0, 0, 1, 0]);
  const info = four.applyMove(s, [7]);
  assert.deepEqual(info.laps, [7, 10, 13, 1]);
  assert.equal(info.last, 3);
  assert.deepEqual(pits(s).slice(0, 14), [1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0]);
  assert.equal(info.taken, 0);
});

test("four rows: an empty inner house captures across, both rows, when the inner one has seeds", () => {
  // H (3) sows I, J, K; K was empty, and North's k (1) and d (2) are across.
  const south = [0, 3, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 2, 0];
  const s = position(four, south, [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 1, 0, 1, 0]);
  const info = four.applyMove(s, [7]);
  assert.deepEqual(info.caught, [24, 17]);
  assert.equal(info.taken, 3);
  assert.deepEqual(pits(s).slice(14, 28), [1, 0, 0, 0, 0, 1, 3, 0, 0, 0, 0, 0, 1, 0]);
  // The inner house across empty: nothing, even with seeds behind it.
  const t = position(four, south, [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 0, 0, 1, 0]);
  assert.equal(four.applyMove(t, [7]).taken, 0);
  // Ending in the outer row: nothing.
  const u = position(four, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(four.applyMove(u, [0]).taken, 0);
});

test("sowing into your own store, and another turn when the last seed lands there", () => {
  const s = newGame(kalah, {});
  const info = kalah.applyMove(s, [2]);
  assert.deepEqual(pits(s), [4, 4, 0, 5, 5, 5, 4, 4, 4, 4, 4, 4, 1, 0]);
  assert.ok(info.again);
  assert.equal(s.turn, SOUTH);
  kalah.applyMove(s, [5]);
  assert.equal(s.turn, NORTH);
  assert.deepEqual(pits(s), [4, 4, 0, 5, 5, 0, 5, 5, 5, 5, 4, 4, 2, 0]);
});

test("capturing opposite: the last seed in an empty house of yours", () => {
  const s = position(kalah, [1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 3, 2]);
  // A's seed lands in B (empty); opposite B is North's e (id 10).
  const info = kalah.applyMove(s, [0]);
  assert.deepEqual(info.caught, [10, 1]);
  assert.deepEqual(pits(s), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 4, 0]);
  // Nothing opposite: no capture.
  const t = position(kalah, [1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 2]);
  assert.deepEqual(kalah.applyMove(t, [0]).caught, []);
});

test("relay sowing: an occupied house's seeds are sown on, until one lands in an empty one", () => {
  // A (2) sows B, C; C held 1, so its 2 go on to D, E; E held 3, so its 4
  // go on to F, a, b, c; c was empty.
  const s = position(relay, [2, 0, 1, 0, 3, 0], [0, 0, 0, 0, 0, 1]);
  const info = relay.applyMove(s, [0]);
  assert.deepEqual(info.laps, [0, 2, 4]);
  assert.equal(info.last, 8);
  assert.deepEqual(pits(s), [0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 0]);
  assert.equal(relay.moveText(s, [0], info), "A (3 laps)");
  const markers = relay.markers(s);
  assert.deepEqual(markers.filter((m) => m.kind === "square").map((m) => m.id), [2, 4]);
});

test("the sowing animates a pickup or a seed per frame, before any capture", () => {
  // The relay example: pick up A, sow B, C, pick up C, sow D, E, pick up E,
  // sow F, a, b, c.
  const s = position(relay, [2, 0, 1, 0, 3, 0], [0, 0, 0, 0, 0, 1]);
  const before = relay.clone(s);
  const info = relay.applyMove(s, [0]);
  const frames = relay.animate(before, [0], info);
  const changed = frames.map((f) => f.markers.find((m) => m.kind === "square")?.id ?? 0);
  assert.deepEqual(changed, [0, 1, 2, 2, 3, 4, 4, 5, 6, 7, 8]);
  assert.deepEqual(frames.map((f) => f.state.pits[2]), [1, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(frames.every((f) => f.markers[0].kind === "tint" && f.markers[0].id === 0));
  // A capture shows only with the position after the move: the last frame
  // still holds the seeds taken.
  // F (2) sows a, b, which come to 2 and 3.
  const k = position(abapa, [0, 0, 0, 0, 0, 2], [1, 2, 0, 0, 0, 1]);
  const kb = abapa.clone(k);
  const ki = abapa.applyMove(k, [5]);
  assert.equal(ki.taken, 5);
  const kf = abapa.animate(kb, [5], ki);
  assert.deepEqual(kf.map((f) => [...f.state.pits.slice(5, 8)]), [[0, 1, 2], [0, 2, 2], [0, 2, 3]]);
  assert.deepEqual([...k.pits.slice(5, 8)], [0, 0, 0]);
});

test("relay sowing that would never end stops after MAX_LAPS", () => {
  // A hook that always relays: the move still ends, with every seed kept.
  const endless = mancalaGame({ id: "endless", title: "Endless", url: import.meta.url, relay: () => true });
  const s = newGame(endless, {});
  const info = endless.applyMove(s, [0]);
  assert.equal(info.laps.length, MAX_LAPS);
  assert.equal(s.pits.reduce((a, b) => a + b, 0), 48);
});

test("endless: illegal rules out a move whose relay never ends", () => {
  const game = mancalaGame({ id: "endless", title: "Endless", url: import.meta.url, relay: () => true, endless: "illegal" });
  assert.deepEqual(game.legalMoves(newGame(game, {})), []);
});

test("skipping the origin: on each lap with skipOrigin start, never without", () => {
  const sk = position(abapa, [0, 0, 12, 0, 0, 1], [1, 1, 1, 1, 1, 1]);
  abapa.applyMove(sk, [2]);
  assert.equal(sk.pits[2], 0);
  assert.equal(sk.pits[3], 2);
  const plain = mancalaGame({ id: "plain", title: "Plain", url: import.meta.url });
  const s = position(plain, [0, 0, 12, 0, 0, 1], [1, 1, 1, 1, 1, 1]);
  plain.applyMove(s, [2]);
  assert.equal(s.pits[2], 1);
  assert.equal(s.pits[3], 1);
});

test("captureCounts chains back along the opponent's houses only", () => {
  const s = position(abapa, [3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2]);
  const info = abapa.applyMove(s, [4]);
  assert.deepEqual(info.caught, [10, 9, 8]);
  assert.equal(s.pits[12], 9);
  const single = mancalaGame({ id: "one", title: "One", url: import.meta.url, capture: captureCounts([2, 3], { chain: false }) });
  const t = position(single, [3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2]);
  assert.deepEqual(single.applyMove(t, [4]).caught, [10]);
});

test("grand slam: allowed takes everything, no-capture takes nothing", () => {
  const take = mancalaGame({ id: "take", title: "Take", url: import.meta.url, capture: captureCounts([2, 3]) });
  const s = position(take, [1, 0, 0, 0, 0, 2], [1, 2, 0, 0, 0, 0]);
  assert.equal(take.applyMove(s, [5]).taken, 5);
  const t = position(abapa, [1, 0, 0, 0, 0, 2], [1, 2, 0, 0, 0, 0]);
  const info = abapa.applyMove(t, [5]);
  assert.ok(info.slam);
  assert.equal(info.taken, 0);
});

test("must feed: only moves that give the opponent seeds; none ends the game", () => {
  const s = position(abapa, [3, 0, 2, 0, 2, 0], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(abapa.legalMoves(s).map(moveKey), ["4"]);
  const t = position(abapa, [0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0], SOUTH, [22, 24]);
  abapa.applyMove(t, [5]);
  assert.equal(t.reason, "stuck");
  assert.deepEqual(t.swept, [0, 0, 1]);
  assert.deepEqual(abapa.outcome(t), { winner: NORTH });
});

test("no seeds to sow ends the game, each side taking its own", () => {
  // Kalah: South's last seed goes into the store, but South then has no
  // seeds; with another turn due, South is stuck.
  const s = position(kalah, [0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1], SOUTH, [20, 20]);
  kalah.applyMove(s, [5]);
  assert.equal(s.reason, "stuck");
  assert.deepEqual(pits(s).slice(12), [21, 26]);
  assert.deepEqual(kalah.outcome(s), { winner: NORTH });
});

test("random games end, keep every seed, and never repeat a position thrice", () => {
  for (const [label, game] of Object.entries(FIXTURES)) {
    const rng = seededRng(5);
    const reasons = new Set();
    for (let k = 0; k < 150; k++) {
      const s = newGame(game, {});
      const counts = new Map();
      let plies = 0;
      while (!game.outcome(s)) {
        const ms = game.legalMoves(s);
        game.applyMove(s, ms[Math.floor(rng() * ms.length)]);
        assert.ok(++plies < 5000, `${label}: game did not end`);
        assert.equal(s.pits.reduce((a, b) => a + b, 0), game.mancala.total, `${label}: seeds lost`);
        if (!game.outcome(s)) {
          const key = game.mancala.positionKey(s);
          counts.set(key, (counts.get(key) || 0) + 1);
          assert.ok(counts.get(key) < 3, `${label}: a position came up a third time`);
        }
      }
      reasons.add(s.reason);
      if (s.reason !== "score") assert.ok(s.pits.slice(0, 12).every((x) => x === 0), `${label}: houses swept`);
    }
    assert.ok(reasons.has("score"), `${label}: some games end on the goal`);
  }
});

test("the AI takes a winning capture", () => {
  const s = position(abapa, [3, 1, 4, 0, 6, 2], [1, 3, 2, 2, 2, 2], SOUTH, [16, 8]);
  assert.deepEqual(mcts(abapa, s, { timeMs: 200, rng: seededRng(1) }), [4]);
});
