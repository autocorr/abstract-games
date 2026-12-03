// TriPeaks: the rules spec for common/cards/waste.js. Three peaks of 28
// cards in four rows (3, 6, 9 and 10 cards), each card covered by the two
// cards below it, the covered ones dealt face down. Ace and King wrap.

export const ROWS = [3, 6, 9, 10];
const ROW_STEP = 0.5;   // in card heights

// The slots row by row from the peaks' tops, with each card's x in card
// widths (the bottom row's cards side by side) and the slots that cover it.
function slots() {
  const out = [];
  const start = [0, 3, 9, 18];   // the first slot of each row
  for (let p = 0; p < 3; p++) out.push({ x: 3 * p + 1.5, y: 0, coveredBy: [start[1] + 2 * p, start[1] + 2 * p + 1] });
  for (let p = 0; p < 3; p++) {
    for (let k = 0; k < 2; k++) {
      const below = start[2] + 3 * p + k;
      out.push({ x: 3 * p + k + 1, y: ROW_STEP, coveredBy: [below, below + 1] });
    }
  }
  for (let j = 0; j < 9; j++) out.push({ x: j + 0.5, y: 2 * ROW_STEP, coveredBy: [start[3] + j, start[3] + j + 1] });
  for (let j = 0; j < 10; j++) out.push({ x: j, y: 3 * ROW_STEP, coveredBy: [] });
  return out;
}

export const SPEC = {
  slots: slots(),
  wrap: true,
  kingBlocks: false,
  hidden: true,
};
