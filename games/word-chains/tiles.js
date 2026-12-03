// Word Chains: drawing the tiles as SVG, and the landing-page thumbnail.
// Tiles are flat-topped hexagons with the letter in the middle and its value
// as 0-3 dots below it. Each special tile has its own color (from the
// Okabe-Ito palette, chosen to stay apart under the common color-vision
// deficiencies) and its own badge shape above the letter, so either tells it
// apart: green a circle, gold a square, sapphire a diamond, diamond a
// hexagon, and a burning tile an upward triangle on a vermilion face.

import { svgEl } from "../../common/ui/dom.js";
import { COLS, ROWS, at, colOf, rowOf, tierOf, newGame, letterText } from "./rules.js";

export const R = 50;                       // a hexagon's circumradius
export const HEX_H = Math.sqrt(3) * R;     // its height (flat top)
export const BOARD_W = (COLS - 1) * 1.5 * R + 2 * R;
export const BOARD_H = ROWS * HEX_H + HEX_H / 2;
const INNER = R * 0.94;                    // the tile, inside its cell

const f = (n) => Number(n.toFixed(2));

// The centre of a cell.
export function cellCenter(i) {
  const c = colOf(i);
  return [R + c * 1.5 * R, HEX_H / 2 + rowOf(i) * HEX_H + (c % 2 ? HEX_H / 2 : 0)];
}

export const hexPoints = (cx, cy, r) =>
  Array.from({ length: 6 }, (_, k) => `${f(cx + r * Math.cos((k * Math.PI) / 3))},${f(cy + r * Math.sin((k * Math.PI) / 3))}`).join(" ");

// Light colors, the defaults. The page redefines each as a CSS custom
// property (--wc-<name>) for the dark theme; the landing-page thumbnail,
// outside the page, keeps these.
export const COLORS = {
  face: "#fbf7ee", edge: "#d6cfbf", ink: "#23262d", dot: "#8c8474",
  green: "#009e73", gold: "#e69f00", sapphire: "#0072b2", diamond: "#6f7a87",
  "green-tint": "#d6efe6", "gold-tint": "#fbe9c6", "sapphire-tint": "#d0e3f1", "diamond-tint": "#e6e9ee",
  fire: "#d55e00", "fire-edge": "#a94600", "fire-ink": "#ffffff",
};
const paint = (name) => `var(--wc-${name}, ${COLORS[name]})`;
const style = (props) => Object.entries(props).map(([k, v]) => `${k}:${v}`).join(";");

const KIND_NAMES = { green: "green", gold: "gold", sapphire: "sapphire", diamond: "diamond", fire: "burning" };

// The tile's name for its accessible label.
export function tileName(t) {
  if (!t) return "empty";
  const letter = letterText(t.letter).toUpperCase();
  const spoken = letter === "QU" ? "Q U" : letter;
  return t.kind === "plain" ? spoken : `${spoken}, ${KIND_NAMES[t.kind]}`;
}

// The badge above the letter: a small shape for each special kind.
function badge(kind) {
  const y = -R * 0.56;
  const s = R * 0.12;
  const fill = style({ fill: paint(kind === "fire" ? "fire-ink" : kind) });
  if (kind === "green") return svgEl("circle", { cx: 0, cy: y, r: s, style: fill });
  if (kind === "gold") return svgEl("rect", { x: -s, y: y - s, width: 2 * s, height: 2 * s, style: fill });
  if (kind === "sapphire") return svgEl("polygon", { points: `0,${f(y - s * 1.35)} ${f(s * 1.1)},${y} 0,${f(y + s * 1.35)} ${f(-s * 1.1)},${y}`, style: fill });
  if (kind === "diamond") return svgEl("polygon", { points: hexPoints(0, y, s * 1.25), style: fill });
  if (kind === "fire") return svgEl("polygon", { points: `0,${f(y - s * 1.3)} ${f(s * 1.15)},${f(y + s * 0.8)} ${f(-s * 1.15)},${f(y + s * 0.8)}`, style: fill });
  return null;
}

// A tile as a <g> centred on the origin.
export function tileFace(t) {
  const g = svgEl("g", { class: `wc-face wc-${t.kind}` });
  const fire = t.kind === "fire";
  const special = t.kind !== "plain" && !fire;
  g.append(svgEl("polygon", {
    class: "wc-hex", points: hexPoints(0, 0, INNER),
    style: style({
      fill: paint(fire ? "fire" : special ? `${t.kind}-tint` : "face"),
      stroke: paint(fire ? "fire-edge" : special ? t.kind : "edge"),
    }),
    "stroke-width": special ? 4 : 2, "stroke-linejoin": "round",
  }));
  const b = badge(t.kind);
  if (b) g.append(b);
  const text = t.letter === "q" ? "Qu" : t.letter.toUpperCase();
  const label = svgEl("text", {
    x: 0, y: R * 0.08, "text-anchor": "middle", "dominant-baseline": "middle",
    "font-family": "Inter, system-ui, sans-serif", "font-weight": 700,
    "font-size": t.letter === "q" ? R * 0.68 : R * 0.82, style: style({ fill: paint(fire ? "fire-ink" : "ink") }),
  });
  label.textContent = text;
  g.append(label);
  const dots = tierOf(t.letter);
  for (let k = 0; k < dots; k++) {
    g.append(svgEl("circle", { cx: f((k - (dots - 1) / 2) * R * 0.16), cy: f(R * 0.6), r: R * 0.05, style: style({ fill: paint(fire ? "fire-ink" : "dot") }) }));
  }
  return g;
}

// The landing-page thumbnail: a seeded board with a few special tiles and a word picked out.
export function thumbnail(svg) {
  const s = newGame({ seed: 21 });
  s.board[at(1, 2)].kind = "green";
  s.board[at(4, 5)].kind = "gold";
  s.board[at(5, 1)].kind = "sapphire";
  s.board[at(2, 6)].kind = "fire";
  const pad = 8;
  const side = Math.max(BOARD_W, BOARD_H) + 2 * pad;
  svg.setAttribute("viewBox", `${f((BOARD_W - side) / 2)} ${f((BOARD_H - side) / 2)} ${f(side)} ${f(side)}`);
  s.board.forEach((t, i) => {
    const [x, y] = cellCenter(i);
    const g = tileFace(t);
    g.setAttribute("transform", `translate(${f(x)} ${f(y)})`);
    svg.append(g);
  });
}
