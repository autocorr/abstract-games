// Check that the AI's search of a game stays within a 50 MB heap: from a
// mid-game position (16 random plies), search as the page's AI does (MCTS
// and its playouts, or alpha-beta where the game has hooks) for the given
// time, in a Node process whose heap is limited to 50 MB. A search that
// needs more runs out of memory and fails. Typed arrays are outside the heap
// and not limited, so their size is reported too (with any not yet freed).
//
//   node .tools/scripts/ai_memory.mjs <game id | all> [seconds=30]

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HEAP_MB = Number(process.env.AI_MEMORY_MB) || 50;
const [id, seconds = "30"] = process.argv.slice(2);
if (!id) {
  console.error("usage: node .tools/scripts/ai_memory.mjs <game id | all> [seconds]");
  process.exit(1);
}

if (!process.env.AI_MEMORY_CHILD) {
  // The parent: run each game in its own heap-limited process.
  const { games, ownPage } = await import(new URL("../../games.js", import.meta.url));
  const ids = id === "all" ? games.filter((g) => !ownPage(g)).map((g) => g.id) : [id];
  let failed = 0;
  for (const g of ids) {
    const run = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, fileURLToPath(import.meta.url), g, seconds], {
      env: { ...process.env, AI_MEMORY_CHILD: "1" },
      encoding: "utf8",
    });
    const ok = run.status === 0;
    if (!ok) failed++;
    console.log(ok ? run.stdout.trim() : `${g}: FAILED, out of memory or an error (exit ${run.status ?? run.signal})\n${(run.stderr || "").split("\n").slice(0, 3).join("\n")}`);
  }
  console.log(failed ? `${failed} of ${ids.length} failed` : `all within a ${HEAP_MB} MB heap`);
  process.exit(failed ? 1 : 0);
}

// The child: one search.
const { mcts } = await import("../../common/ai/mcts.js");
const { newGame, isChance, sampleChance } = await import("../../common/engine.js");
const { seededRng } = await import("../../common/rng.js");
const { games } = await import(new URL("../../games.js", import.meta.url));
const entry = games.find((g) => g.id === id);
if (!entry) throw new Error(`no game ${id}`);
const game = (await import(new URL(`../../${entry.module}`, import.meta.url))).default;
const rng = seededRng(3);
const s = newGame(game, {});
for (let i = 0; (i < 16 || isChance(game, s)) && !game.outcome(s); i++) {
  const moves = game.legalMoves(s);
  game.applyMove(s, isChance(game, s) ? sampleChance(game, s, rng) : moves[Math.floor(rng() * moves.length)]);
}
const t0 = performance.now();
mcts(game, s, { timeMs: Number(seconds) * 1000, rng });
console.log(`${id}: ok, ${((performance.now() - t0) / 1000).toFixed(0)} s search, ${Math.round(process.memoryUsage().arrayBuffers / 1e6)} MB of typed arrays`);
