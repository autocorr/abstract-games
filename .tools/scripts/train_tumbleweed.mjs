// Learn the Tumbleweed AI's pattern weights by self-play, as Anton Tobi's
// atariBot learned its own: in each position the search (games/tumbleweed/
// ai.js, using the weights learned so far) picks a move; every candidate's
// pattern gains 1/k "expected" (k candidates) and the chosen one's 1
// "observed". A pattern's weight is (observed + 1) / (expected + 1).
// Games start from a random opening (two random stacks, then a few random
// placements) on boards of 5-7 cells a side, and end when the side to move
// has no candidate or its winrate falls below 5%. Every 500 games the
// counts of well-seen patterns decay by 10%, so later play counts more.
//
//   node .tools/scripts/train_tumbleweed.mjs train <games> [stats.json] [workers] [iterations=500]
//       plays games in parallel workers, saving the counts to stats.json
//       (resumed if it exists) and games/tumbleweed/weights.js
//   node .tools/scripts/train_tumbleweed.mjs match <games> [stats.json] [workers] [iterations=500] [size=6]
//       the weights in stats.json (Learned) against every pattern weighing
//       1 (Uniform), alternating who moves first from random openings

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cpus } from "node:os";

const ROOT = new URL("../../", import.meta.url);
const pos = await import(new URL("games/tumbleweed/position.js", ROOT));
const ai = await import(new URL("games/tumbleweed/ai.js", ROOT));
const { RED, EMPTY, Position, geometry } = pos;

const DECAY_EVERY = 500, DECAY = 0.9;
const POLICY_EXPONENT = 0.7;
const RESIGN = 0.05;

function tables(trained) {
  const base = ai.baseWeights(trained);
  return { policy: ai.policyWeights(base, POLICY_EXPONENT), playout: ai.playoutWeights(base) };
}

// A random opening: two stacks of one, then placements while a coin with
// 80% heads keeps coming up heads. -> { p, me, last }
function randomStart(size, rng) {
  const geo = geometry(size);
  const p = new Position(geo).reset();
  const empties = () => [...Array(geo.size).keys()].filter((id) => p.color[id] === EMPTY);
  let e = empties();
  const a = e[Math.floor(rng() * e.length)];
  p.set(a, 1, 1);
  e = empties();
  const b = e[Math.floor(rng() * e.length)];
  p.set(b, 2, 1);
  let me = RED, last = b;
  while (rng() < 0.8) {
    const legal = [...Array(geo.size).keys()].filter((id) => p.legal(id, me, true));
    if (!legal.length) break;
    last = legal[Math.floor(rng() * legal.length)];
    p.place(last, me);
    me = 3 - me;
  }
  return { p, me, last };
}

// ---- worker -------------------------------------------------------------------

if (!isMainThread) {
  const { iterations } = workerData;
  let current = null;
  parentPort.on("message", (msg) => {
    if (msg.type === "weights") current = tables(msg.trained);
    else if (msg.type === "play") parentPort.postMessage({ type: "game", ...selfPlay(msg.size, current, iterations) });
    else if (msg.type === "match") parentPort.postMessage({ type: "result", ...matchGame(msg, iterations) });
  });

  function selfPlay(size, t, iterations) {
    const { p, me: first, last: l0 } = randomStart(size, Math.random);
    const F = ai.makeFlags(p.geo);
    const obs = new Map(), exp = new Map();
    const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    let me = first, last = l0;
    for (;;) {
      const r = ai.search(p, me, last, { iterations, timeMs: 1e9, tables: t });
      if (r.move < 0 || r.winrate < RESIGN) break;
      ai.computeFlags(p, me, last, F);
      const cands = [];
      for (let h = 0; h < p.geo.size; h++) {
        if (!p.legal(h, me, true)) continue;
        const idx = ai.patternOf(p, me, h, F);
        if (t.policy[idx] > 0) cands.push([h, idx]);
      }
      for (const [h, idx] of cands) {
        add(exp, idx, 1 / cands.length);
        if (h === r.move) add(obs, idx, 1);
      }
      p.place(r.move, me);
      last = r.move;
      me = 3 - me;
    }
    return { obs: [...obs], exp: [...exp] };
  }

  // Learned (msg.trained) against Uniform; msg.learnedFirst: who moves
  // first. Both pass once out of candidates; two passes end the game.
  function matchGame({ size, trained, learnedFirst, seed }, iterations) {
    const learned = tables(trained), uniform = tables([]);
    let s = seed >>> 0;
    const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const { p, me: first, last: l0 } = randomStart(size, rng);
    const side = { [first]: learnedFirst ? learned : uniform, [3 - first]: learnedFirst ? uniform : learned };
    let me = first, last = l0, passes = 0;
    while (passes < 2) {
      const r = ai.search(p, me, last, { iterations, timeMs: 1e9, tables: side[me] });
      if (r.move < 0) { passes++; last = -1; }
      else { passes = 0; p.place(r.move, me); last = r.move; }
      me = 3 - me;
    }
    const [red, white] = p.counts();
    const firstMargin = first === RED ? red - white : white - red;
    return { learnedMargin: learnedFirst ? firstMargin : -firstMargin };
  }
}

// ---- main ---------------------------------------------------------------------

if (isMainThread) {
  const [mode, nGames = "1000", statsPath = "tumbleweed-stats.json", nWorkers = String(Math.max(1, cpus().length - 1)), iters = "500", size = "6"] = process.argv.slice(2);
  const total = Number(nGames), iterations = Number(iters);
  const stats = existsSync(statsPath) ? JSON.parse(readFileSync(statsPath, "utf8")) : { games: 0, obs: {}, exp: {} };
  const trained = () => {
    const out = [];
    for (const [k, e] of Object.entries(stats.exp)) {
      if (e < 2) continue;
      out.push(Number(k), +(stats.obs[k] || 0).toFixed(2), +e.toFixed(2));
    }
    return out;
  };
  const save = () => {
    writeFileSync(statsPath, JSON.stringify(stats));
    const t = trained();
    const rows = [];
    for (let i = 0; i < t.length; i += 30) rows.push("  " + t.slice(i, i + 30).join(", ") + ",");
    writeFileSync(new URL("games/tumbleweed/weights.js", ROOT),
      "// Learned pattern weights for the Tumbleweed AI, written by\n" +
      "// .tools/scripts/train_tumbleweed.mjs from " + stats.games + " games of self-play: flat\n" +
      "// [pattern index, observed, expected, ...] (see ai.js).\n" +
      "export const TRAINED = [\n" + rows.join("\n") + "\n];\n");
  };

  const workers = Array.from({ length: Number(nWorkers) }, () =>
    new Worker(fileURLToPath(import.meta.url), { workerData: { iterations } }));
  let started = 0, done = 0;
  const t0 = Date.now();

  if (mode === "train") {
    const sizes = [5, 6, 7];
    await new Promise((resolve) => {
      const next = (w) => {
        if (started >= total) { w.terminate(); return; }
        started++;
        w.postMessage({ type: "weights", trained: trained() });
        w.postMessage({ type: "play", size: sizes[Math.floor(Math.random() * sizes.length)] });
      };
      for (const w of workers) {
        w.on("message", ({ obs, exp }) => {
          for (const [k, v] of obs) stats.obs[k] = (stats.obs[k] || 0) + v;
          for (const [k, v] of exp) stats.exp[k] = (stats.exp[k] || 0) + v;
          stats.games++;
          done++;
          if (stats.games % DECAY_EVERY === 0) {
            for (const k of Object.keys(stats.exp)) {
              if (stats.exp[k] > 10) { stats.exp[k] *= DECAY; stats.obs[k] = (stats.obs[k] || 0) * DECAY; }
            }
          }
          if (done % 50 === 0 || done === total) {
            save();
            console.log(`${done}/${total} games (${stats.games} in all), ${((Date.now() - t0) / 1000).toFixed(0)} s, ${Object.keys(stats.exp).length} patterns`);
          }
          if (done === total) resolve();
          next(w);
        });
        next(w);
      }
    });
  } else if (mode === "match") {
    const t = trained();
    let wins = 0, losses = 0, draws = 0, margin = 0;
    await new Promise((resolve) => {
      const next = (w) => {
        if (started >= total) { w.terminate(); return; }
        // Each opening twice, once with each engine moving first.
        const g = started++;
        w.postMessage({ type: "match", size: Number(size), trained: t, learnedFirst: g % 2 === 0, seed: Math.floor(g / 2) * 7919 + 1 });
      };
      for (const w of workers) {
        w.on("message", ({ learnedMargin }) => {
          done++;
          margin += learnedMargin;
          if (learnedMargin > 0) wins++; else if (learnedMargin < 0) losses++; else draws++;
          if (done % 20 === 0 || done === total) console.log(`${done}/${total}: Learned ${wins}-${losses}-${draws} against Uniform, mean margin ${(margin / done).toFixed(2)}`);
          if (done === total) resolve();
          next(w);
        });
        next(w);
      }
    });
  } else {
    console.error("usage: train_tumbleweed.mjs train|match <games> [stats.json] [workers] [iterations] [size]");
    process.exit(1);
  }
  for (const w of workers) w.terminate();
}
