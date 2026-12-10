// Mahjong Solitaire: the page. Builds the usual game page layout (the pile
// of tiles on the left; the gutter with the turn card, Setup and Rules on
// the right) around the rules in rules.js.
//
// Tap a free tile to pick it, then a matching free tile to take both off.
// Tapping a tile that is not free shakes it. Hint shows an open pair (again
// for the next one), Shuffle deals the tiles left anew among their places,
// and Undo steps back through every pair and shuffle.

import {
  DEFAULT_LAYOUT, LAYOUTS, isFree, isStuck, isWon, matches, newGame, openPairs, remove, shuffleTiles, tileName,
  tilesLeft,
} from "./rules.js";
import { DEFAULT_TILE_STYLE, TILE_STYLES, drawOrder, extent, tileNode } from "./tiles.js";
import { h, svgEl, readStored, writeStored } from "../../common/ui/dom.js";
import { choiceRow, namedChoices } from "../../common/ui/setup.js";
import { gamePage, reducedMotion } from "../../common/ui/page.js";

const ID = "mahjong-solitaire";
const TITLE = "Mahjong Solitaire";
const STORAGE_KEY = `abstract-games:${ID}`;
const REMOVE_MS = 220;

const ON_OFF = [{ value: "on", label: "On" }, { value: "off", label: "Off" }];

function loadSettings() {
  const stored = readStored(STORAGE_KEY);
  const wins = {};
  for (const key of Object.keys(LAYOUTS)) wins[key] = Number.isFinite(stored.wins?.[key]) ? stored.wins[key] : 0;
  return {
    layout: stored.layout in LAYOUTS ? stored.layout : DEFAULT_LAYOUT,
    tiles: stored.tiles in TILE_STYLES ? stored.tiles : DEFAULT_TILE_STYLE,
    indices: stored.indices === "on" ? "on" : "off",
    shade: stored.shade === "on" ? "on" : "off",
    wins,
  };
}


export function mountMahjong(root = document.body) {
  const settings = loadSettings();
  const persist = () => writeStored(STORAGE_KEY, settings);

  let s = null;          // the rules state
  let history = [];      // states before each pair taken off or shuffle
  let picked = null;     // the index of the picked tile
  let hint = null;       // { pairs, k }: the open pairs when Hint was pressed, and the one shown
  let message = "";

  // ---- DOM ----
  const ui = {};
  ui.svg = svgEl("svg", { class: "mj-board", role: "group", "aria-label": "The tiles" });
  ui.svg.addEventListener("click", onBoardClick);
  ui.win = h("div", { class: "mj-win", hidden: true },
    h("b", {}, "You win!"),
    h("button", { class: "btn primary", onclick: () => start() }, "New game"));
  ui.boardWrap = h("div", { class: "board-wrap mj-wrap" }, ui.svg, ui.win);

  const stat = (label) => {
    const value = h("span", { class: "mj-stat-value" });
    return { node: h("div", { class: "mj-stat" }, h("span", { class: "mj-stat-label" }, label), value), value };
  };
  ui.tiles = stat("Tiles");
  ui.pairs = stat("Pairs");
  ui.shuffles = stat("Shuffles");
  ui.wins = stat("Wins");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.undo = h("button", { class: "btn", onclick: onUndo }, "Undo");
  ui.hint = h("button", { class: "btn", onclick: onHint }, "Hint");
  ui.shuffle = h("button", { class: "btn", onclick: onShuffle }, "Shuffle");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "mj-stats" }, ui.tiles.node, ui.pairs.node, ui.shuffles.node, ui.wins.node),
    ui.status,
    h("div", { class: "turn-buttons" }, ui.undo, ui.hint, ui.shuffle,
      h("button", { class: "btn", onclick: () => start() }, "New game")));

  const frame = gamePage({
    id: ID, title: TITLE, root, board: ui.boardWrap, turnCard: ui.turnCard,
    setupRows: [
      choiceRow("Layout", namedChoices(LAYOUTS), settings.layout,
        (v) => { settings.layout = v; persist(); start(); }).node,
      choiceRow("Tiles", namedChoices(TILE_STYLES), settings.tiles,
        (v) => { settings.tiles = v; persist(); renderBoard(); }).node,
      choiceRow("Indices", ON_OFF, settings.indices,
        (v) => { settings.indices = v; persist(); renderBoard(); }).node,
      choiceRow("Shade blocked", ON_OFF, settings.shade,
        (v) => { settings.shade = v; persist(); renderBoard(); }).node,
    ],
  });
  Object.assign(ui, frame.ui);

  // ---- play ----

  function start() {
    s = newGame(Math.random, { layout: settings.layout });
    history = [];
    picked = null;
    hint = null;
    message = "";
    const [x, y, w, hgt] = extent(LAYOUTS[s.layout].positions);
    const pad = 6;
    ui.svg.setAttribute("viewBox", `${x - pad} ${y - pad} ${w + 2 * pad} ${hgt + 2 * pad}`);
    fit(true);
    render();
  }

  // Apply `change` as one undoable step.
  function step(change) {
    history.push(structuredClone(s));
    change();
    picked = null;
    hint = null;
    message = "";
    if (isWon(s)) {
      settings.wins[s.layout]++;
      persist();
    }
  }

  function tap(i) {
    const t = s.tiles[i];
    if (!t || isWon(s)) return;
    if (!isFree(s, i)) {
      shake(i);
      return;
    }
    if (picked === i) {
      picked = null;
    } else if (picked !== null && matches(s.tiles[picked], t)) {
      const gone = [picked, i].map((k) => tileEl(k)?.cloneNode(true)).filter(Boolean);
      const [a, b] = [picked, i];
      step(() => remove(s, a, b));
      render();
      fadeOut(gone);
      return;
    } else {
      picked = i;
    }
    hint = null;
    render();
  }

  function onBoardClick(e) {
    const el = e.target.closest("[data-i]");
    if (el) tap(Number(el.dataset.i));
  }

  function onUndo() {
    if (!history.length) return;
    s = history.pop();
    picked = null;
    hint = null;
    message = "";
    render();
  }

  function onHint() {
    if (isWon(s)) return;
    if (hint) {
      hint.k = (hint.k + 1) % hint.pairs.length;
    } else {
      const pairs = openPairs(s);
      if (!pairs.length) {
        message = "No pairs are open. Undo, or shuffle the tiles left.";
        render();
        return;
      }
      hint = { pairs, k: 0 };
    }
    picked = null;
    render();
  }

  function onShuffle() {
    if (isWon(s)) return;
    step(() => shuffleTiles(s));
    message = "The tiles left were shuffled.";
    render();
  }

  // ---- rendering ----

  const tileEl = (i) => ui.svg.querySelector(`[data-i="${i}"]`);

  function renderBoard() {
    if (!s) return;
    const left = tilesLeft(s);
    const shown = hint ? hint.pairs[hint.k] : [];
    const nodes = drawOrder(left).map((t) => {
      const i = s.tiles.indexOf(t);
      const free = isFree(s, i);
      const node = tileNode(t, {
        indices: settings.indices === "on", style: settings.tiles, picked: i === picked, shaded: !free && settings.shade === "on",
      });
      node.setAttribute("data-i", i);
      node.setAttribute("class", "mj-tile");
      node.setAttribute("role", "button");
      node.setAttribute("aria-label", `${tileName(t)}${free ? "" : ", blocked"}${i === picked ? ", picked" : ""}`);
      if (i === picked) node.classList.add("mj-picked");
      if (shown.includes(i)) node.classList.add("mj-hint");
      return node;
    });
    ui.svg.replaceChildren(...nodes);
    ui.win.hidden = !isWon(s);
  }

  function render() {
    renderBoard();
    const pairs = openPairs(s).length;
    ui.tiles.value.textContent = String(tilesLeft(s).length);
    ui.pairs.value.textContent = String(pairs);
    ui.shuffles.value.textContent = String(s.shuffles);
    ui.wins.value.textContent = String(settings.wins[s.layout]);
    ui.undo.disabled = !history.length;
    ui.hint.disabled = isWon(s);
    ui.shuffle.disabled = isWon(s);
    ui.shuffle.classList.toggle("primary", isStuck(s));
    let status;
    if (isWon(s)) {
      const shuffles = s.shuffles ? ` with ${s.shuffles} shuffle${s.shuffles > 1 ? "s" : ""}` : "";
      status = h("div", { class: "verdict" }, h("b", {}, `You cleared the ${LAYOUTS[s.layout].name}${shuffles}!`));
    } else if (isStuck(s)) {
      status = h("span", {}, "No pairs are open. Undo, or shuffle the tiles left.");
    } else {
      status = h("span", {}, message || "Take off pairs of matching free tiles.");
    }
    ui.status.replaceChildren(status);
  }

  function fadeOut(nodes) {
    if (reducedMotion()) return;
    for (const node of nodes) {
      node.removeAttribute("data-i");
      node.style.pointerEvents = "none";
      ui.svg.append(node);
      const a = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REMOVE_MS, easing: "ease-out", fill: "forwards" });
      a.onfinish = () => node.remove();
    }
  }

  function shake(i) {
    const el = tileEl(i);
    if (!el || reducedMotion()) return;
    el.animate([
      { translate: "0 0" }, { translate: "-4px 0" }, { translate: "4px 0" }, { translate: "-3px 0" }, { translate: "0 0" },
    ], { duration: 260 });
  }

  // ---- layout: the largest pile that fits ----

  let lastFit = "";

  function fit(force = false) {
    const box = ui.svg.viewBox.baseVal;
    if (!box || !box.width) return;
    const { wide, w: availW, h: roomH } = frame.room(ui.boardWrap, { frameless: true });
    const availH = Math.floor(roomH);
    if (availW <= 0 || availH <= 0) return;
    const scale = Math.min(availW / box.width, Math.max(availH, availW * 0.5) / box.height);
    const w = Math.floor(box.width * scale);
    const hgt = Math.floor(box.height * scale);
    const key = `${w}x${hgt}`;
    if (!force && key === lastFit) return;
    lastFit = key;
    ui.svg.setAttribute("width", w);
    ui.svg.setAttribute("height", hgt);
  }

  const refit = () => fit();
  frame.onResize(refit);

  start();

  return {
    get state() { return s; },
    tap,
    hint: onHint,
    shuffle: onShuffle,
    undo: onUndo,
    reset: start,
  };
}
