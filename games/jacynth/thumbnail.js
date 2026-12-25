// Jacynth's landing-page thumbnail: a corner of the city, with a district of
// Waves under one token and a district of Knots under another.

import { CROWN, cardById, isAce } from "../../common/decktet/deck.js";
import { suitEmblem } from "../../common/decktet/emblems.js";
import { svgEl } from "../../common/ui/dom.js";

const ROWS = [
  ["cave", "discovery", "painter"],
  ["origin", "sea", "castle"],
  ["ace-of-leaves", "market", "windfall"],
];
const TOKENS = [[1, 1, "#7440c8"], [2, 2, "#d9303e"]];
// The gaps crossed by each district: [x, y, "right" or "down", color].
const LINKS = [
  [0, 0, "right", 0], [0, 0, "down", 0], [0, 1, "right", 0], [1, 0, "down", 0],
  [2, 0, "down", 1], [2, 1, "down", 1], [1, 2, "right", 1],
];
const SIDE = 100;
const STEP = 112;

function square(card) {
  const g = svgEl("g");
  g.append(svgEl("rect", { width: SIDE, height: SIDE, rx: 9, fill: "#ffffff", stroke: "rgba(0, 0, 0, 0.25)", "stroke-width": 1.5 }));
  if (isAce(card)) {
    g.append(suitEmblem(card.suits[0], 50, 50, 62));
    return g;
  }
  if (card.rank === CROWN) {
    g.append(svgEl("path", { transform: "translate(32 12) scale(1.5)", d: "M0 5L6 14L12 0L18 14L24 5L21 24H3Z", fill: "#26262b" }));
  } else {
    const t = svgEl("text", {
      x: 50, y: 46, "text-anchor": "middle", "font-family": "Inter, system-ui, sans-serif", "font-weight": 800, "font-size": 42, fill: "#26262b",
    });
    t.textContent = String(card.rank);
    g.append(t);
  }
  card.suits.forEach((s, i) => g.append(suitEmblem(s, card.suits.length === 1 ? 50 : i ? 72 : 28, 72, 38)));
  return g;
}

export function thumbnail(svg) {
  const side = 2 * STEP + SIDE + 10;
  svg.setAttribute("viewBox", `-5 -5 ${side} ${side}`);
  for (const [x, y, way, who] of LINKS) {
    const cx = x * STEP + SIDE / 2;
    const cy = y * STEP + SIDE / 2;
    svg.append(svgEl("path", { d: `M${cx} ${cy}${way === "right" ? "h" : "v"}${STEP}`, stroke: TOKENS[who][2], "stroke-width": 34 }));
  }
  ROWS.forEach((row, y) => row.forEach((id, x) => {
    const g = square(cardById(id));
    g.setAttribute("transform", `translate(${x * STEP} ${y * STEP})`);
    svg.append(g);
  }));
  for (const [x, y, fill] of TOKENS) {
    svg.append(svgEl("circle", { cx: x * STEP + 82, cy: y * STEP + 20, r: 15, fill, stroke: "#ffffff", "stroke-width": 3 }));
  }
}
