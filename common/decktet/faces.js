// Decktet cards drawn as SVG around the deck's own art (see README.md). The
// printed cards have small corner marks, which are lost on a phone, so a face
// here gives the rank and suits a wide column on the left, with the art
// beside it and the name below.

import { svgEl } from "../ui/dom.js";
import { CROWN, DECK, SUITS, isAce, isPersonality } from "./deck.js";

export const CARD_W = 100;
export const CARD_H = 140;

// The colors of a face in each UI theme: `paper` is what the art's white
// becomes (its colors are multiplied by it), and `line` frames the art.
const LIGHT = {
  face: "#ffffff", edge: "rgba(0, 0, 0, 0.3)", ink: "#231f20", band: "#5b3a78", line: "#231f20", paper: null, suitOpacity: 1,
};
const DARK = {
  face: "#262b34", edge: "#4a5160", ink: "#e9e6df", band: "#6a4691", line: "#0d0f12", paper: "#cfcbc1", suitOpacity: 0.92,
};
const BACK = "#3b3350";
const BACK_EDGE = "#241f33";
const BACK_LINE = "#8f82b3";

// The art is 1000 x 1550 on the printed card.
const ART = { x: 31, y: 5, w: 65, h: 65 * 1.55 };

const artUrl = (name) => new URL(`./art/${name}.webp`, import.meta.url).href;
export const suitUrl = (suit) => artUrl(`suit-${suit}`);
// A card's illustration, or null: Aces show their suit, and the Darkness is
// blank by design.
export const illustrationUrl = (card) => (isAce(card) || card.id === "darkness" ? null : artUrl(card.id));

// Fetch every picture, so that cards show at once when they are dealt.
// Returns the images, for the page to hold on to.
export function preloadArt() {
  return [...SUITS.map(suitUrl), ...DECK.map(illustrationUrl)].filter(Boolean).map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  });
}

const image = (href, x, y, width, height) =>
  svgEl("image", { href, x, y, width, height, preserveAspectRatio: "xMidYMid slice" });

function text(x, y, str, size, fill, extra = {}) {
  const t = svgEl("text", {
    x, y, "text-anchor": "middle", "font-family": "Inter, system-ui, sans-serif", "font-weight": 800,
    "font-size": size, fill, ...extra,
  });
  t.textContent = str;
  return t;
}

// The rank, centered at the top of the left column.
function rankMark(card, ink) {
  if (card.rank === CROWN) {
    return svgEl("path", {
      d: "M5 13L10.5 22L16 9L21.5 22L27 13L24.5 34H7.5Z", fill: "none", stroke: ink, "stroke-width": 3.2, "stroke-linejoin": "round",
    });
  }
  return text(16, 35, isAce(card) ? "A" : String(card.rank), 36, ink);
}

// The picture at `url` in `box` { x, y, width, height }, framed in `line`,
// its white softened to `paper` (null: left white).
function artPanel(url, box, line, paper) {
  const g = svgEl("g");
  const picture = image(url, box.x, box.y, box.width, box.height);
  if (paper) {
    picture.setAttribute("style", "mix-blend-mode: multiply");
    const panel = svgEl("g", { style: "isolation: isolate" });
    panel.append(svgEl("rect", { ...box, fill: paper }), picture);
    g.append(panel);
  } else {
    g.append(picture);
  }
  g.append(svgEl("rect", { ...box, fill: "none", stroke: line, "stroke-width": 1 }));
  return g;
}

// The face of `card` as a <g> in a CARD_W x CARD_H box at the origin. With
// `band`, a personality's name stands in a colored band, for games that
// treat personalities apart. `dark` draws it for the dark theme: a dark card
// with light marks, the art's white softened.
export function cardFace(card, { band = false, dark = false } = {}) {
  const { face, edge, ink, band: bandColor, line, paper, suitOpacity } = dark ? DARK : LIGHT;
  const suit = (s, x, y, size) => {
    const node = image(suitUrl(s), x, y, size, size);
    if (suitOpacity < 1) node.setAttribute("opacity", suitOpacity);
    return node;
  };
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: face, stroke: edge, "stroke-width": 2 }));
  g.append(rankMark(card, ink));
  card.suits.forEach((s, i) => g.append(suit(s, 3, 41 + i * 29, 26)));
  if (isAce(card)) {
    g.append(suit(card.suits[0], 34, 40, 60));
    return g;
  }
  const art = illustrationUrl(card);
  if (art) {
    g.append(artPanel(art, { x: ART.x, y: ART.y, width: ART.w, height: ART.h }, line, paper));
  }
  const banded = band && isPersonality(card);
  if (banded) g.append(svgEl("path", { d: "M2 112H98V130A8 8 0 0 1 90 138H10A8 8 0 0 1 2 130Z", fill: bandColor }));
  g.append(text(50, 129.5, card.name, card.name.length > 10 ? 11.5 : 14, banded ? "#ffffff" : ink, { "font-weight": 650 }));
  return g;
}

// How much of a stacked card's height shows its rank and suits: the least
// that a card lying on it may leave clear.
export const STACKED_STRIP = 0.27;

// The part of the art that shows on a stacked card: most of one half.
const STACKED_ART = { x: 5, y: 40, width: 90, height: 78 };

// The face of `card` for games that overlap cards in columns: its rank and
// suits in a row at the top, over half of the art and the name.
function stackedFace(card, { dark = false } = {}) {
  const { face, edge, ink, line, paper, suitOpacity } = dark ? DARK : LIGHT;
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: face, stroke: edge, "stroke-width": 2 }));
  const mark = rankMark(card, ink);
  mark.setAttribute("transform", "translate(3 -2.5)");
  const suit = (s, x, y, size) => {
    const node = image(suitUrl(s), x, y, size, size);
    node.setAttribute("opacity", suitOpacity);
    return node;
  };
  g.append(mark, ...card.suits.map((s, i) => suit(s, 36 + i * 30, 5, 28)));
  if (isAce(card)) {
    g.append(suit(card.suits[0], 18, 54, 64));
    return g;
  }
  const { x, y, width, height } = STACKED_ART;
  if (illustrationUrl(card)) {
    // An <svg> of its own crops the picture with no clip path, whose id would
    // be repeated in a copy of the card (e.g. one being dragged).
    const h = HALF.size;
    const w = (h * width) / height;
    const crop = svgEl("svg", { x, y, width, height, viewBox: `${(280 - w) / 2} ${BOTTOM_UP.has(card.id) ? HALF.bottom : HALF.top} ${w} ${h}` });
    crop.append(artPanel(illustrationUrl(card), { x: 0, y: 0, width: 280, height: 434 }, "none", paper));
    g.append(crop, svgEl("rect", { ...STACKED_ART, fill: "none", stroke: line, "stroke-width": 1 }));
  }
  g.append(text(50, 132, card.name, card.name.length > 10 ? 11.5 : 14, ink, { "font-weight": 650 }));
  return g;
}

// A stacked card as a whole <svg>, like cardSvg().
export function stackedSvg(card, { cls = "dk-face", ...options } = {}) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  svg.append(card ? stackedFace(card, options) : cardBack());
  return svg;
}

// A square card, for games that lay cards out in a tight grid: half of the
// art, softened, fills it, with the suits on white discs in the left corners
// and the rank in the top right one. A margin of 7 is left clear of marks,
// for a page to outline the card.
const SQUARE = 100;

// The art shows a scene each way up, 280 x 434 in all. A square
// card takes a square from the top one, or from the bottom one on these cards,
// whose top one is upside down.
const HALF = { x: 30, size: 213, top: 2, bottom: 219 };
const BOTTOM_UP = new Set([
  "battle", "betrayal", "calamity", "castle", "chance-meeting", "discovery", "end", "journey", "market", "mill",
  "mountain", "windfall",
]);
const VEIL = 0.55;   // how far the half art fades toward the paper

let clips = 0;       // for ids: each half-art card clips its picture
function halfArt(card, paper) {
  const id = `dk-clip-${++clips}`;
  const clip = svgEl("clipPath", { id });
  const box = { x: 1, y: 1, width: SQUARE - 2, height: SQUARE - 2, rx: 8 };
  clip.append(svgEl("rect", box));
  const scale = SQUARE / HALF.size;
  const top = BOTTOM_UP.has(card.id) ? HALF.bottom : HALF.top;
  const g = svgEl("g", { "clip-path": `url(#${id})` });
  g.append(
    image(illustrationUrl(card), -HALF.x * scale, -top * scale, 280 * scale, 434 * scale),
    svgEl("rect", { ...box, fill: paper || "#ffffff", opacity: VEIL }));
  const out = svgEl("g");
  out.append(clip, g);
  return out;
}

// The rank in white with a dark edge, to stand on the art.
function outlinedRank(card) {
  const edge = { stroke: "#16161a", "stroke-linejoin": "round", "paint-order": "stroke" };
  return card.rank === CROWN
    ? svgEl("path", { d: "M58 14L63.5 24L70 9L76.5 24L82 14L79.5 38H60.5Z", transform: "translate(3 2)", fill: "#ffffff", ...edge, "stroke-width": 5.5 })
    : text(73, 38.5, isAce(card) ? "A" : String(card.rank), 37, "#ffffff", { ...edge, "stroke-width": 6 });
}

// The square face of `card` as an <svg> with class `cls`; null is a card
// face down. A `minimal` card has the same marks, larger, and no art.
export function squareSvg(card, { cls = "dk-square", dark = false, minimal = false } = {}) {
  const svg = svgEl("svg", { viewBox: `0 0 ${SQUARE} ${SQUARE}`, class: cls, "aria-hidden": "true" });
  if (!card) {
    svg.append(svgEl("rect", { x: 1, y: 1, width: SQUARE - 2, height: SQUARE - 2, rx: 8, fill: BACK, stroke: BACK_EDGE, "stroke-width": 2 }));
    svg.append(svgEl("rect", { x: 9, y: 9, width: SQUARE - 18, height: SQUARE - 18, rx: 4, fill: "none", stroke: BACK_LINE, "stroke-width": 2 }));
    svg.append(rings(50, 13));
    return svg;
  }
  const { face, edge, ink, paper, suitOpacity } = dark ? DARK : LIGHT;
  svg.append(svgEl("rect", { x: 1, y: 1, width: SQUARE - 2, height: SQUARE - 2, rx: 8, fill: face, stroke: edge, "stroke-width": 2 }));
  const suit = (s, x, y, size) => image(suitUrl(s), x - size / 2, y - size / 2, size, size);
  if (minimal) {
    const mark = rankMark(card, ink);
    mark.setAttribute("transform", "translate(54 2.5) scale(1.1)");
    svg.append(mark);
    card.suits.forEach((s, i) => {
      const node = suit(s, 27, 27 + i * 46, 35);
      node.setAttribute("opacity", suitOpacity);
      svg.append(node);
    });
    return svg;
  }
  if (isAce(card)) svg.append(suit(card.suits[0], 61, 65, 50));
  else if (illustrationUrl(card)) svg.append(halfArt(card, paper));
  svg.append(outlinedRank(card));
  card.suits.forEach((s, i) => {
    const y = 24.5 + i * 51;
    svg.append(svgEl("circle", { cx: 24.5, cy: y, r: 16.5, fill: "#ffffff" }), suit(s, 24.5, y, 27));
  });
  return svg;
}

// Six rings, for the six suits, around (50, y).
function rings(y, r) {
  const g = svgEl("g");
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    g.append(svgEl("circle", {
      cx: 50 + r * Math.sin(a), cy: y - r * Math.cos(a), r, fill: "none", stroke: BACK_LINE, "stroke-width": 2,
    }));
  }
  return g;
}

// A face-down card.
export function cardBack() {
  const g = svgEl("g");
  g.append(svgEl("rect", { x: 1, y: 1, width: CARD_W - 2, height: CARD_H - 2, rx: 8, fill: BACK, stroke: BACK_EDGE, "stroke-width": 2 }));
  g.append(svgEl("rect", { x: 9, y: 9, width: CARD_W - 18, height: CARD_H - 18, rx: 4, fill: "none", stroke: BACK_LINE, "stroke-width": 2 }));
  g.append(rings(70, 17));
  return g;
}

// A whole <svg> for one card, face up (or face down for null), with class
// `cls` for the page's styles.
export function cardSvg(card, { cls = "dk-face", ...options } = {}) {
  const svg = svgEl("svg", { viewBox: `0 0 ${CARD_W} ${CARD_H}`, class: cls, "aria-hidden": "true" });
  svg.append(card ? cardFace(card, options) : cardBack());
  return svg;
}
