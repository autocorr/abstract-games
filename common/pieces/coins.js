// Stacks of checkers drawn as coins seen from a low angle (Murus Gallicus,
// Puluc, GIPF, Tablero di Berona, Boloko). Pure: no DOM.
//
// coinStack(colors, { height, grounded, lift, halo, haloWidth, thick }) -> an image (a
// data: URL) a cell wide (100 units) and `height` cells tall: the coins
// listed bottom to top by color ("white", "black" or "blue"), each a top face over
// a rim, all of one thickness, on a soft shadow. The pile is centred in the
// image, or with `grounded` stands on the level a single coin would, so
// stacks of any height share one bottom, as on a table. `lift` raises the
// pile that many units, without its shadow, as when carried over a stack. `halo` (a color)
// outlines the whole pile behind it, `haloWidth` units wide (default 6),
// e.g. to mark a piece. `thick` is a coin's thickness in units (default 14),
// e.g. less for a tall pile that should fit its cell.

import { svgImage } from "./svg-image.js";

export const COIN_COLORS = {
  white: { face: "#f2f2f0", rim: "#d9d4c4" },
  black: { face: "#202329", rim: "#5c5a55" },
  blue: { face: "#0a7cf5", rim: "#0757ad" },
};

const RX = 38, RY = 21, THICK = 14;

// The outline of a pile from its top face at y `top` to its bottom rim at
// `base`, pushed out by `w`, filled.
function haloPath(base, top, w, color) {
  const rx = RX + w, ry = RY + w;
  return `<path d="M${50 - rx} ${top}A${rx} ${ry} 0 0 1 ${50 + rx} ${top}V${base}A${rx} ${ry} 0 0 1 ${50 - rx} ${base}Z" fill="${color}"/>`;
}

export function coinStack(colors, { height = 1, grounded = false, lift = 0, halo = null, haloWidth = 6, thick: H = THICK } = {}) {
  const n = colors.length;
  const base = 50 * height + ((grounded ? 1 : n) * H) / 2 - lift;
  let coins = "";
  for (let i = 0; i < n; i++) {
    const y = base - i * H;
    const { face, rim } = COIN_COLORS[colors[i]];
    coins += `<path d="M${50 - RX} ${y - H}V${y}A${RX} ${RY} 0 0 0 ${50 + RX} ${y}V${y - H}" fill="${rim}"/>` +
      `<ellipse cx="50" cy="${y - H}" rx="${RX}" ry="${RY}" fill="${face}"/>`;
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${100 * height}">` +
    `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.5"/></filter>` +
    (lift ? "" : `<ellipse cx="53" cy="${base + 4}" rx="${RX}" ry="${RY}" fill="#000" opacity="0.3" filter="url(#b)"/>`) +
    (halo ? haloPath(base, base - n * H, haloWidth, halo) : "") +
    `<g stroke="#0e0f13" stroke-width="3" stroke-linejoin="round">${coins}</g></svg>`);
}
