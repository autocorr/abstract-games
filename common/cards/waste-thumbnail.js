// Waste-pile solitaires (Golf, TriPeaks): the landing-page thumbnail, the
// layout of deal `deal` after `plays` cards have gone to the waste, with the
// waste under it. `maxX` crops a wide layout to its slots no further right.

import { CARD_H, CARD_W, cardBack, cardFace } from "./faces.js";
import { canDraw, draw, last, newGame, play, playable } from "./waste.js";

export function wasteThumbnail(spec, svg, { deal = 1, plays = 4, maxX = Infinity } = {}) {
  const s = newGame(spec, deal);
  for (let n = 0; n < plays;) {
    const [i] = playable(spec, s);
    if (i !== undefined) { play(spec, s, i); n++; }
    else if (canDraw(spec, s)) draw(spec, s);
    else break;
  }
  const gap = 8;
  const shown = spec.slots.map((_, i) => i).filter((i) => spec.slots[i].x <= maxX);
  const cols = Math.max(...shown.map((i) => spec.slots[i].x)) + 1;
  const rows = Math.max(...shown.map((i) => spec.slots[i].y)) + 1;
  const w = (cols - 1) * (CARD_W + gap) + CARD_W;
  const layoutH = rows * CARD_H;
  const h = layoutH + gap * 2 + CARD_H;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  const order = shown.sort((a, b) => spec.slots[a].y - spec.slots[b].y || spec.slots[a].x - spec.slots[b].x);
  for (const i of order) {
    const card = s.layout[i];
    if (!card) continue;
    const p = spec.slots[i];
    place(s.up[i] ? cardFace(card) : cardBack(), p.x * (CARD_W + gap), p.y * CARD_H);
  }
  const barY = layoutH + gap * 2;
  if (s.stock.length) place(cardBack(), w / 2 - CARD_W - gap, barY);
  place(cardFace(last(s.waste)), w / 2 + gap, barY);
}
