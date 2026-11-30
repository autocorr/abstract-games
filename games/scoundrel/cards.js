// Scoundrel: drawing the cards as SVG. Suits are drawn as paths rather than
// text, since some fonts and phones show the suit characters as emoji.
//
// Cards are colored by role (monster, weapon, potion) and show their game
// value as a number (a Queen is 12). They come in two layouts: "center",
// the value huge in the middle, for the room; and "corner", the value and
// suit small in the top-left, for the weapon's fan, where only a strip of
// each lower card shows.

import { svgEl } from "../../common/ui/dom.js";
import { kind } from "./rules.js";

export const CARD_W = 100;
export const CARD_H = 140;

const BACK = "#7a2f2f";
const BACK_EDGE = "#4f1c1c";
const BACK_LINE = "#a65555";

const ROLE_COLOR = { monster: "#3b3f48", weapon: "#1f6fb2", potion: "#c4202f" };
const ROLE_TINT = { monster: "#e3e4e8", weapon: "#d9e8f6", potion: "#f8dcdf" };

// Card styles, the first the default: the card's fill and edge, the ink for
// its number and suit, and the faint ink of the large suit in a corner card.
export const CARD_STYLES = {
  classic: {
    name: "Classic",
    fill: (role) => ROLE_TINT[role],
    edge: "rgba(0, 0, 0, 0.18)",
    ink: (role) => ROLE_COLOR[role],
    faint: (role) => `${ROLE_COLOR[role]}33`,
  },
  dark: {
    name: "Dark",
    fill: (role) => ROLE_COLOR[role],
    edge: "rgba(0, 0, 0, 0.25)",
    ink: () => "#ffffff",
    faint: () => "rgba(255, 255, 255, 0.22)",
  },
};
export const DEFAULT_CARD_STYLE = "classic";

const LETTERS = { 11: "J", 12: "Q", 13: "K", 14: "A" };

// Each suit in a 100 x 100 box.
const SUIT_PATHS = {
  H: "M50 92C22 68 2 50 2 29C2 13 14 2 28 2C38 2 46 8 50 17C54 8 62 2 72 2C86 2 98 13 98 29C98 50 78 68 50 92Z",
  D: "M50 0L86 50L50 100L14 50Z",
  S: "M50 2C38 20 2 38 2 62C2 76 13 86 27 86C36 86 43 82 47 75C46 86 41 94 31 100H69C59 94 54 86 53 75C57 82 64 86 73 86C87 86 98 76 98 62C98 38 62 20 50 2Z",
  C: "M50 2A22 22 0 0 0 33 38A22 22 0 1 0 47 76C46 86 41 94 31 100H69C59 94 54 86 53 76A22 22 0 1 0 67 38A22 22 0 0 0 50 2Z",
};

// A suit symbol of size `size` with its top-left corner at (x, y).
function suit(s, x, y, size, color) {
  return svgEl("path", { d: SUIT_PATHS[s], fill: color, transform: `translate(${x} ${y}) scale(${size / 100})` });
}

// Bold text; `width` squeezes a two-digit number into the room of one.
function text(x, y, str, size, fill, { anchor = "middle", width = null, opacity = null } = {}) {
  const t = svgEl("text", {
    x, y, "text-anchor": anchor, "font-family": "Inter, system-ui, sans-serif", "font-weight": 800,
    "font-size": size, fill,
  });
  if (width && str.length > 1) {
    t.setAttribute("textLength", width);
    t.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  if (opacity !== null) t.setAttribute("opacity", opacity);
  t.textContent = str;
  return t;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin, in
// the given style and layout ("center" or "corner"). A face card or Ace
// shows its letter small beside its value.
export function cardFace(card, styleKey = DEFAULT_CARD_STYLE, layout = "center") {
  const style = CARD_STYLES[styleKey] ?? CARD_STYLES[DEFAULT_CARD_STYLE];
  const role = kind(card);
  const ink = style.ink(role);
  const value = String(card.rank);
  const letter = LETTERS[card.rank];
  const g = svgEl("g");
  g.append(svgEl("rect", {
    x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: style.fill(role), stroke: style.edge, "stroke-width": 2,
  }));
  if (layout === "corner") {
    g.append(text(17, 36, value, 32, ink, { width: 26 }));
    g.append(suit(card.suit, 8, 42, 18, ink));
    g.append(suit(card.suit, 42, 64, 48, style.faint(role)));
    if (letter) g.append(text(88, 128, letter, 16, ink, { anchor: "end", opacity: 0.65 }));
  } else {
    g.append(text(50, 82, value, 70, ink, { width: 78 }));
    g.append(suit(card.suit, 36, 96, 28, ink));
    if (letter) g.append(text(87, 22, letter, 16, ink, { opacity: 0.65 }));
  }
  return g;
}

// A face-down card.
export function cardBack() {
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: BACK, stroke: BACK_EDGE, "stroke-width": 2 }));
  let d = "";
  for (let k = -CARD_H; k < CARD_W + CARD_H; k += 12) d += `M${k} 0L${k - CARD_H} ${CARD_H}M${k - CARD_H} 0L${k} ${CARD_H}`;
  const clipId = `sc-back-${Math.random().toString(36).slice(2, 8)}`;
  const clip = svgEl("clipPath", { id: clipId });
  clip.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4 }));
  g.append(clip);
  g.append(svgEl("path", { d, stroke: BACK_LINE, "stroke-width": 1.5, "clip-path": `url(#${clipId})` }));
  g.append(svgEl("rect", { x: 8, y: 8, width: CARD_W - 16, height: CARD_H - 16, rx: 4, fill: "none", stroke: BACK_LINE, "stroke-width": 1.5 }));
  return g;
}

// A whole <svg> for one card, face up (or face down for null).
export function cardSvg(card, styleKey = DEFAULT_CARD_STYLE, layout = "center") {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: "sc-face", "aria-hidden": "true" });
  svg.append(card ? cardFace(card, styleKey, layout) : cardBack());
  return svg;
}

// The landing-page thumbnail: a room of four over the weapon, with two
// monsters on it, and the dungeon.
export function thumbnail(svg) {
  const card = (rank, suit) => ({ rank, suit });
  const room = [card(12, "S"), card(7, "H"), card(4, "D"), card(9, "C")];
  const stack = [card(8, "D"), card(11, "S"), card(5, "C")];
  const gap = 10;
  const w = 4 * CARD_W + 3 * gap;
  const h = 2 * CARD_H + gap * 3;
  const side = Math.max(w, h) + 10;
  svg.setAttribute("viewBox", `${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`);
  const place = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); svg.append(node); };
  const y2 = CARD_H + gap * 3;
  room.forEach((c, i) => place(cardFace(c), i * (CARD_W + gap), 0));
  stack.forEach((c, i) => place(cardFace(c, DEFAULT_CARD_STYLE, "corner"), i * 34, y2));
  place(cardBack(), 3 * (CARD_W + gap), y2);
}
