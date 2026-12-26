// The Hybrid before its side has taken a figurine: a plain circle in the
// side's color. After that it is drawn as the piece it moves as. Pure: no DOM.

import { svgImage } from "../../common/pieces/svg-image.js";

const circle = (fill) => svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45">` +
  `<circle cx="22.500" cy="22.500" r="10.500" fill="${fill}" stroke="#000000" stroke-width="1.500"/></svg>`);

// By player.
export const BLANK = { 1: circle("#ffffff"), 2: circle("#000000") };
