// Hawalis: the Omani sowing game of the mancala family, on
// common/mancala.js. Pure: no DOM.
//
// Four rows of seven houses, two seeds in each; each player owns the two
// rows on their side, and South (the bottom two) moves first. South's
// houses are A-G along their outer row, left to right, then H-N back
// along their inner row; North's a-g along their outer row, right to
// left, then h-n back along their inner row (counter-clockwise round each
// side, as igGameCenter names them, with the cases swapped). The rules,
// after igGameCenter:
//   - Sow counter-clockwise round your own two rows, from a house with
//     two or more seeds.
//   - Relay: if the last seed lands in an occupied house, pick up its
//     seeds and sow on from there.
//   - If it lands in an empty house of your inner row and the opponent's
//     inner house across has seeds, capture them, and those in the
//     opponent's outer house behind it.
//   - Only when none of your houses has two or more seeds may you sow a
//     single seed, and only into an empty house.
//   - You win by capturing all your opponent's seeds.
// Not in igGameCenter's rules, so chosen here: a move whose relay would
// never end is not allowed; a player with seeds but no move loses; and
// when the same position comes up a third time since the last capture
// the game is a draw.

import { mancalaGame, captureAcross } from "../../common/mancala.js";

// A single seed may be sown only when no house holds more, and only into
// an empty house.
function restrict(houses, { g, pits, p }) {
  const many = houses.filter((id) => pits[id] > 1);
  return many.length ? many : houses.filter((id) => !pits[g.next[p][id]]);
}

export default mancalaGame({
  id: "hawalis",
  title: "Hawalis",
  url: import.meta.url,
  houses: 7,
  rows: 4,
  seeds: 2,
  relay: true,
  capture: captureAcross,
  restrict,
  endless: "illegal",
  goal: 28,
  stuck: "lose",
  cycle: "draw",
});
