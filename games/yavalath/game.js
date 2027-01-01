// Yavalath (Cameron Browne, 2007, designed by his program Ludi): make four in
// a row without making three. Pure: no DOM.
//
// Board: a hexagon of hexagons, 5 on a side (61 cells). Players place a
// stone of their colour on an empty cell in turn, Black first. The mover's
// longest line through the new stone (along any of the three axes) decides:
// four or more wins at once, even if the same stone also makes a three;
// exactly three is not allowed. A player with no legal move on their turn,
// on a full board too, loses, so there are no draws. (In the original,
// making three is allowed but loses, and a full board is a draw.)
// Swap (pie rule, common/swap.js): White may take over Black's opening
// stone, and Black moves next. The goals are the same for both colours, so
// the stones are only recoloured.
//
// The rules are in common/four-not-three.js, shared with Squava; the AI is in ai.js.

import { hexHexBoard } from "../../common/board/hex.js";
import { cachedBoards } from "../../common/engine.js";
import { withSwap } from "../../common/swap.js";
import { fourNotThreeGame, lineTable, decidingLines } from "../../common/four-not-three.js";
import { chooseMove } from "./ai.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const BLACK = 1, WHITE = 2;
const PLAYERS = {
  [BLACK]: BLACK_PLAYER,
  [WHITE]: WHITE_PLAYER,
};
const SIDE = 5;

const buildBoard = () => lineTable(hexHexBoard(SIDE));

export default withSwap(fourNotThreeGame({
  id: "yavalath",
  title: "Yavalath",
  url: import.meta.url,
  players: PLAYERS,
  options: {},

  createBoard: cachedBoards(() => "", buildBoard),

  // A ring on the last stone, outlines on the line of four that won, if one did.
  markers(s) {
    if (s.last < 0) return [];
    const out = [];
    for (const { ids } of decidingLines(s)) for (const id of ids) out.push({ id, kind: "square" });
    out.push({ id: s.last, kind: "ring" });
    return out;
  },
  piece: "stone",
  banThree: true,

  aiMove(s, { timeMs, iterations, rng }) {
    if (s.over) return null;
    const move = chooseMove(s, { timeMs, maxNodes: iterations * 100, rng, canSwap: this.swapOffered(s) });
    return typeof move === "number" ? s.board.moves[move] : move;
  },
}));
