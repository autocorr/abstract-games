// A sandbox's landing-page thumbnail: its default board with a few cells
// filled, seeded so it is the same on every visit.

import { svgEl } from "../ui/dom.js";
import { seededRng, shuffle } from "../rng.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../players.js";

const CELL_STROKE = "#3a3f4a";

// thumbnail(svg) for a sandbox spec (see page.js); filled: the share of
// cells filled, alternately black and white.
export function sandboxThumbnail(spec, { filled = 0.2 } = {}) {
  return function thumbnail(svg) {
    const values = {};
    for (const [key, opt] of Object.entries(spec.options)) values[key] = opt.default;
    const board = spec.createBoard(values);
    const ids = shuffle(board.cells.map((c) => c.id), seededRng(3)).slice(0, Math.round(filled * board.size));
    const color = new Map(ids.map((id, i) => [id, i % 2 ? WHITE_PLAYER.fill : BLACK_PLAYER.fill]));
    svg.setAttribute("viewBox", board.viewBox);
    for (const c of board.cells) {
      svg.append(svgEl("polygon", {
        points: c.poly.map((p) => p.join(",")).join(" "),
        fill: color.get(c.id) ?? spec.cellFill(c, false),
        stroke: CELL_STROKE, "stroke-width": 0.04 * board.unit, "stroke-linejoin": "round",
      }));
    }
  };
}
