// Simplified Decktet cards for landing-page thumbnails: a card's rank over
// its suits, as plain geometric shapes. They load no pictures, unlike
// faces.js. The suit designs follow P.D. Magnus's (see README.md).

import { svgEl } from "../ui/dom.js";
import { CARD_H, CARD_W } from "./faces.js";
import { CROWN, isAce, isPersonality } from "./deck.js";

const INK = "#26262b";
const BAND = "#5b3a78";

const fill = (d, color) => ["path", { d, fill: color }];
const disc = (color) => ["circle", { r: 48, fill: color }];
const stroke = (d, color, width) => ["path", {
  d, fill: "none", stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round",
}];

// Twelve rays around the sun's disc.
function rays() {
  const at = (a, r) => `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
  let d = "";
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    d += `M${at(a - 0.17, 33)}L${at(a, 50)}L${at(a + 0.17, 33)}Z`;
  }
  return d;
}

// One of the two rings of the knot, an ellipse on a diagonal.
const ring = (angle) => ["ellipse", {
  rx: 44, ry: 19, fill: "none", stroke: "#d9b92b", "stroke-width": 10, transform: `rotate(${angle})`,
}];

// Each suit's shapes in a 100 x 100 box centered on the origin.
const EMBLEMS = {
  moons: [disc("#dde1e7"), fill("M0-48A48 48 0 0 1 0 48A62 62 0 0 0 0-48Z", "#8d96a5")],
  suns: [fill(rays(), "#ee8a1d"), ["circle", { r: 28, fill: "#ee8a1d" }]],
  waves: [
    disc("#cfe4f5"),
    fill("M-45-16Q-30-36-15-16T15-16T45-16A48 48 0 1 1-45-16Z", "#3b86c6"),
    fill("M-46 14Q-31-6-15 14T15 14T46 14A48 48 0 0 1-46 14Z", "#1c4e80"),
  ],
  leaves: [
    fill("M0-50C44-20 40 24 0 44C-40 24-44-20 0-50Z", "#a8693a"),
    stroke("M0-24V50M0 2L17-13M0 2L-17-13M0 24L17 9M0 24L-17 9", "#ecd6c4", 6),
  ],
  wyrms: [
    disc("#cfead2"),
    stroke("M30 8A30 30 0 1 0 0 32A19 19 0 0 0 2-6A9 9 0 0 0-8 5", "#3f9b4b", 13),
    ["circle", { cx: 30, cy: 8, r: 10, fill: "#1f5e2b" }],
  ],
  knots: [disc("#f7edb8"), ring(45), ring(135)],
};

// The emblem of `suit` as a <g>, centered at (x, y) and `size` across.
export function suitEmblem(suit, x, y, size) {
  const g = svgEl("g", { transform: `translate(${x} ${y}) scale(${size / 100})` });
  g.append(...EMBLEMS[suit].map(([tag, attrs]) => svgEl(tag, attrs)));
  return g;
}

// `card` simplified, as a <g> in a CARD_W x CARD_H box at the origin: an Ace
// shows its suit alone, and any other card its rank over its suits side by
// side. With `band`, a personality has a colored band at the bottom, as in
// cardFace().
export function emblemCard(card, { band = false } = {}) {
  const banded = band && isPersonality(card);
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 9, fill: "#ffffff", stroke: "rgba(0, 0, 0, 0.25)", "stroke-width": 1.5,
  }));
  if (banded) {
    g.append(svgEl("path", { d: "M1.8 112H98.2V130A8.2 8.2 0 0 1 90 138.2H10A8.2 8.2 0 0 1 1.8 130Z", fill: BAND }));
    for (const x of [38, 50, 62]) g.append(svgEl("circle", { cx: x, cy: 125, r: 2.8, fill: "#ffffff" }));
  }
  if (isAce(card)) {
    g.append(suitEmblem(card.suits[0], 50, 70, 72));
    return g;
  }
  const rankY = banded ? 44 : 50;     // the rank's baseline
  const suitY = banded ? 79 : 90;     // the middle of the suits
  if (card.rank === CROWN) {
    g.append(svgEl("path", { transform: `translate(32 ${rankY - 34}) scale(1.5)`, d: "M0 5L6 14L12 0L18 14L24 5L21 24H3Z", fill: INK }));
  } else {
    const t = svgEl("text", {
      x: 50, y: rankY, "text-anchor": "middle", "font-family": "Inter, system-ui, sans-serif", "font-weight": 800,
      "font-size": 42, fill: INK,
    });
    t.textContent = String(card.rank);
    g.append(t);
  }
  if (card.suits.length === 1) g.append(suitEmblem(card.suits[0], 50, suitY, 48));
  else card.suits.forEach((s, i) => g.append(suitEmblem(s, i ? 72 : 28, suitY, 38)));
  return g;
}
