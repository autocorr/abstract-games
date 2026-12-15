// Stacks of checkers drawn as coins seen from a low angle (Murus Gallicus,
// Puluc, GIPF). Pure: no DOM.
//
// coinStack(colors, { height }) -> an image (a data: URL) a cell wide (100
// units) and `height` cells tall: the coins listed bottom to top by color
// ("white" or "black"), each a top face over a rim, all of one thickness,
// the pile centred on a soft shadow.

import { svgImage } from "./svg-image.js";

export const COIN_COLORS = {
  white: { face: "#f2f2f0", rim: "#d9d4c4" },
  black: { face: "#202329", rim: "#5c5a55" },
};

const RX = 38, RY = 21, H = 14;

export function coinStack(colors, { height = 1 } = {}) {
  const n = colors.length;
  const base = 50 * height + (n * H) / 2;
  let coins = "";
  for (let i = 0; i < n; i++) {
    const y = base - i * H;
    const { face, rim } = COIN_COLORS[colors[i]];
    coins += `<path d="M${50 - RX} ${y - H}V${y}A${RX} ${RY} 0 0 0 ${50 + RX} ${y}V${y - H}" fill="${rim}"/>` +
      `<ellipse cx="50" cy="${y - H}" rx="${RX}" ry="${RY}" fill="${face}"/>`;
  }
  return svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${100 * height}">` +
    `<filter id="b" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.5"/></filter>` +
    `<ellipse cx="53" cy="${base + 4}" rx="${RX}" ry="${RY}" fill="#000" opacity="0.3" filter="url(#b)"/>` +
    `<g stroke="#0e0f13" stroke-width="3" stroke-linejoin="round">${coins}</g></svg>`);
}
