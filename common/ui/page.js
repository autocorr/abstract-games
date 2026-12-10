// The game page's frame, shared by the shell (mount) and the pages of the
// solitaire and puzzle games: the board column and the gutter of sections,
// and the room the board has in the viewport.
//
//   root (body.game)
//     .page
//       main.board-col          the page's board (and anything around it)
//       aside.gutter
//         header.page-head      link back to the games, title, the registry blurb
//         turn card             the page's own
//         ...sections           e.g. the shell's Log
//         details Setup         the page's rows, then Theme (open on wide screens)
//         details Rules         the blurb and the page's <template id="rules">
//
// On one-column layouts the gutter's children flow under the board, and the
// head moves above it (base.css).

import { h, section } from "./dom.js";
import { choiceRow } from "./setup.js";
import { THEMES, loadTheme, setTheme } from "../theme.js";
import { games } from "../../games.js";

// Two columns (board left, gutter right) on landscape screens and wide
// windows; one column (head, board, then the sections) otherwise. Keep in
// step with the media queries in base.css.
export const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";

// On one-column layouts the board leaves this much of the viewport below it
// by default, so the top of the turn card stays in view.
const NARROW_RESERVE_PX = 64;

// The sum of the computed style's `props`, in px.
export const px = (style, ...props) => props.reduce((sum, p) => sum + (parseFloat(style[p]) || 0), 0);

// The viewport height with a mobile browser's toolbars shown (100svh). It
// stays the same as the toolbars hide while scrolling, so the board does not
// grow then; the live height would make it zoom in under the reader.
let svhProbe = null;
function viewportHeight() {
  if (!svhProbe) {
    svhProbe = document.createElement("div");
    svhProbe.setAttribute("aria-hidden", "true");
    svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
    document.body.appendChild(svhProbe);
  }
  return svhProbe.getBoundingClientRect().height || window.innerHeight;
}

// Builds the frame and appends it (and `after`, e.g. a layer for dragged
// cards) to root. `board`: the board column's children. `setup`: the Setup
// section's content, or `setupRows`: rows to which Theme is added. Returns
// { ui: { head, boardCol, gutter, page, setup, rules }, wideQuery, room,
// onResize }:
//   room(wrap, { reserve, frameless }): the room for `wrap` (the board's
//     framed box) as { wide, w, h, chromeX, chromeY }, inside its padding
//     and border (chromeX and chromeY: their total width and height): w the
//     column's width, h from the column's top to the bottom of the viewport,
//     less the page's bottom padding (two columns) or `reserve` (one). With
//     `frameless`, wrap loses its frame on one column first.
//   onResize(fn): calls fn when the window, the layout or root's size changes.
export function gamePage({
  id, title, root = document.body, board = [], turnCard, sections = [], setup, setupRows = [], after = [],
}) {
  root.classList.add("game");
  const wideQuery = window.matchMedia(WIDE_QUERY);
  const blurb = games.find((g) => g.id === id)?.blurb ?? "";
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname }, "← Games"),
    h("h1", { class: "title" }, title),
    blurb ? h("p", { class: "blurb" }, blurb) : null);
  ui.boardCol = h("main", { class: "board-col" }, board);
  const setupNode = setup ?? h("div", { class: "setup" }, setupRows, choiceRow("Theme", THEMES, loadTheme(), setTheme).node);
  ui.setup = section("setup", "Setup", setupNode, { open: wideQuery.matches });
  const rulesTemplate = document.getElementById("rules");
  ui.rules = rulesTemplate || blurb
    ? section("rules", "Rules", [
        blurb ? h("p", { class: "rules-blurb" }, blurb) : null,
        rulesTemplate ? h("div", { class: "rules" }, rulesTemplate.content.cloneNode(true)) : null,
      ])
    : null;
  ui.gutter = h("aside", { class: "gutter" }, ui.head, turnCard, sections, ui.setup, ui.rules);
  ui.page = h("div", { class: "page" }, ui.boardCol, ui.gutter);
  root.append(ui.page, ...after);

  function room(wrap, { reserve = NARROW_RESERVE_PX, frameless = false } = {}) {
    const wide = wideQuery.matches;
    if (frameless) wrap.classList.toggle("frameless", !wide);
    const vh = viewportHeight();
    const wrapStyle = getComputedStyle(wrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
    // Width: the page minus the gutter on two columns.
    let w = ui.page.clientWidth;
    if (wide) w -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    // Height: from the board column's top (in document coordinates) to the
    // bottom of the viewport, less the page's bottom padding or the reserve.
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : reserve;
    return { wide, w: w - chromeX, h: vh - top - chromeY - below, chromeX, chromeY };
  }

  function onResize(fn) {
    window.addEventListener("resize", fn);
    window.addEventListener("orientationchange", fn);
    wideQuery.addEventListener("change", fn);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(fn).observe(root);
  }

  return { ui, wideQuery, room, onResize };
}

// A press that moves this far is a drag, not a tap.
export const DRAG_PX = 8;

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
