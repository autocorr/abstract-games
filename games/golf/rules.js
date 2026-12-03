// Golf: the rules spec for common/cards/waste.js. Seven columns of five
// cards, all face up, each card covered by the one below it. By default
// nothing may be played on a King; the Kings option allows a Queen, or
// wraps King and Ace.

import { INDEX_STRIP } from "../../common/cards/faces.js";

export const COLUMNS = 7;
export const ROWS = 5;

export const SPEC = {
  slots: Array.from({ length: COLUMNS * ROWS }, (_, k) => {
    const c = Math.floor(k / ROWS);
    const r = k % ROWS;
    return { x: c, y: r * INDEX_STRIP, coveredBy: r < ROWS - 1 ? [k + 1] : [] };
  }),
  kings: "block",
  hidden: false,
};

export const OPTIONS = [{
  key: "kings",
  label: "Kings",
  choices: [{ value: "block", label: "Block" }, { value: "queen", label: "Queen" }, { value: "wrap", label: "Wrap" }],
  value: "block",
}];
