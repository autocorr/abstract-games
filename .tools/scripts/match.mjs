// Play the alpha-beta AI against MCTS in a game that has alphaBeta hooks,
// alternating colors, at a fixed time per move, and report the score.
//
//   node .tools/scripts/match.mjs <game id> [games=10] [ms per move=500] [max plies=300]

import { mcts } from "../../common/ai/mcts.js";
import { replay, sampleChance, isChance } from "../../common/engine.js";
import { seededRng } from "../../common/rng.js";

const [id, nGames = "10", ms = "500", maxPlies = "300"] = process.argv.slice(2);
if (!id) {
  console.error("usage: node .tools/scripts/match.mjs <game id> [games] [ms] [max plies]");
  process.exit(1);
}
const game = (await import(new URL(`../../games/${id}/game.js`, import.meta.url))).default;
if (!game.alphaBeta) throw new Error(`${id} has no alphaBeta hooks`);
const engines = {
  alphabeta: game,
  mcts: { ...game, alphaBeta: undefined },
};

const score = { alphabeta: 0, mcts: 0 };
for (let g = 0; g < Number(nGames); g++) {
  const rng = seededRng(g + 1);
  const white = g % 2 ? "mcts" : "alphabeta", black = white === "mcts" ? "alphabeta" : "mcts";
  const side = { 1: white, 2: black };
  let { state } = replay(game, {}, []);
  const log = [];
  let plies = 0;
  while (!game.outcome(state) && plies < Number(maxPlies)) {
    const move = isChance(game, state)
      ? sampleChance(game, state, rng)
      : mcts(engines[side[game.toMove(state)]], state, { timeMs: Number(ms), rng });
    log.push(game.moveText ? game.moveText(state, move) : String(move));
    state = game.clone(state);
    game.applyMove(state, move);
    plies++;
  }
  const out = game.outcome(state);
  const winner = out ? out.winner : 0;
  if (winner) score[side[winner]] += 1;
  else { score.alphabeta += 0.5; score.mcts += 0.5; }
  const result = winner ? `${side[winner]} wins` : "draw";
  console.log(`game ${g + 1}: White ${white}, ${result} (${state.reason || "ply limit"}, ${plies} plies)`);
  console.log("  " + log.join(" "));
}
console.log(`alpha-beta ${score.alphabeta} - MCTS ${score.mcts}`);
