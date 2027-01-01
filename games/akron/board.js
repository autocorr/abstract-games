// Akron's board: holes in wood, in a frame that shows each player's sides.
// Pure: no DOM.

import { holeDecor, edgeLabels } from "../../common/pieces/balls.js";

export const FRAME = 0.5;      // the frame's width, in cells
const FRAME_STROKE = "#0e0f13";

export function boardDecor(board) {
  const n = board.n, a = -0.5, b = n - 0.5, o = a - FRAME, e = b + FRAME;
  const quad = (...pts) => pts.map(([x, y]) => [x, -y]);
  return [
    { polygons: [quad([o, o], [a, a], [a, b], [o, e]), quad([e, o], [b, a], [b, b], [e, e])], fill: "#202329", stroke: FRAME_STROKE, width: 0.03 },
    { polygons: [quad([o, o], [a, a], [b, a], [e, o]), quad([o, e], [a, b], [b, b], [e, e])], fill: "#f2f2f0", stroke: FRAME_STROKE, width: 0.03 },
    ...holeDecor(board),
    ...edgeLabels(board, FRAME / 2 + 0.5, "#3a3f4a", "#d5d7dc"),
  ];
}
