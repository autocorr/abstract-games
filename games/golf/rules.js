// Golf: the rules spec for common/cards/waste.js. Seven columns of five
// cards, all face up, each card covered by the one below it. Ace and King do
// not wrap, and nothing may be played on a King.

import { INDEX_STRIP } from "../../common/cards/faces.js";

export const COLUMNS = 7;
export const ROWS = 5;

export const SPEC = {
  slots: Array.from({ length: COLUMNS * ROWS }, (_, k) => {
    const c = Math.floor(k / ROWS);
    const r = k % ROWS;
    return { x: c, y: r * INDEX_STRIP, coveredBy: r < ROWS - 1 ? [k + 1] : [] };
  }),
  wrap: false,
  kingBlocks: true,
  hidden: false,
};
