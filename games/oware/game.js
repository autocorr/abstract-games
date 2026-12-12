// Oware (abapa): the West African sowing game of the mancala family, on
// common/mancala.js. Pure: no DOM.
//
// Two rows of six houses, four seeds in each; South (the bottom row) moves
// first. Houses are named as on Wikipedia: South's A-F left to right,
// North's a-f right to left. The abapa rules:
//   - Sow counter-clockwise, house to house, skipping the house you
//     emptied when you go all the way round (12 or more seeds).
//   - If the last seed brings an opponent's house to two or three, capture
//     it, and so on back along the opponent's houses before it.
//   - Grand slam: a move that would capture every seed on the opponent's
//     side is legal but captures nothing (the international tournament rule).
//   - If your opponent has no seeds, you must sow into their houses. If you
//     cannot, you capture the seeds on your side and the game ends.
//   - 25 seeds win; 24 each is a draw.
//   - Endless cycles: when the same position comes up a third time, the
//     game ends and each player captures the seeds on their own side.

import { mancalaGame, captureCounts } from "../../common/mancala.js";

export default mancalaGame({
  id: "oware",
  title: "Oware",
  url: import.meta.url,
  houses: 6,
  seeds: 4,
  skipOrigin: "start",
  capture: captureCounts([2, 3]),
  grandSlam: "no-capture",
  mustFeed: true,
  goal: 25,
});
