// The Hybrid: a marble in a cup on a Rook's foot, drawn in the manner of the
// Cburnett pieces (45x45, 1.5 px outlines). Pure: no DOM.

import { svgImage } from "../../common/pieces/svg-image.js";

const LOOKS = {
  1: { body: "#ffffff", ink: "#000000", line: "#000000", empty: "#ffffff" },
  2: { body: "#000000", ink: "#000000", line: "#ececec", empty: "#555555" },
};
const cache = new Map();

// `player`'s Hybrid holding a marble of color `fill` (null: none drawn yet).
export function hybridImage(player, fill) {
  const key = `${player}${fill}`;
  if (!cache.has(key)) {
    const { body, ink, line, empty } = LOOKS[player];
    cache.set(key, svgImage(
      `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45">` +
      `<g stroke="${ink}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="${body}">` +
      `<path d="M9 39h27v-3H9zM12 36v-4h21v4zM14 32l3-9h11l3 9z"/>` +
      `<path d="M11 14c0 6 4 9.500 11.500 9.500S34 20 34 14z"/>` +
      `<circle cx="22.500" cy="13" r="8" fill="${fill || empty}"/>` +
      `<path d="M13 32h19M12.500 36h20M17.500 23.200h10" fill="none" stroke="${line}"/></g></svg>`));
  }
  return cache.get(key);
}
