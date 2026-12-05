// Cribbage Solitaire, the module the registry names: a solitaire game with its
// own page (page.js), so this is its rules (rules.js) plus the landing-page
// thumbnail rather than a Game (see "Solitaire games" in ARCHITECTURE.md).

import { CARD_H, CARD_W, STRIP, cardFace } from "./cards.js";
import { go, isOver, mustGo, newGame, play, playable } from "./rules.js";

export * from "./rules.js";

// The landing-page thumbnail: the lower cards of the four columns after a few
// plays, with the stack beside them.
export function thumbnail(svg, { deal = 4, plays = 6, rows = 7 } = {}) {
  const s = newGame(deal);
  for (let n = 0; n < plays && !isOver(s); n++) {
    if (mustGo(s)) go(s);
    play(s, playable(s)[0]);
  }
  const gap = 10;
  const step = CARD_H * STRIP;
  const w = 5 * CARD_W + 4 * gap + gap;
  const h = (rows - 1) * step + CARD_H;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  s.columns.forEach((col, c) => {
    const shown = col.slice(-rows);
    shown.forEach((card, r) => place(cardFace(card, undefined, undefined, r < shown.length - 1), c * (CARD_W + gap), r * step));
  });
  s.stack.slice(-rows).forEach((card, r) => place(cardFace(card), 4 * (CARD_W + gap) + gap, r * step));
}
