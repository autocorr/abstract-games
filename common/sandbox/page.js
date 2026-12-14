// A sandbox's page (see "Sandboxes" in ARCHITECTURE.md): a board to try out
// play on, built on the game page's frame (gamePage) with its own turn card:
// the stone counts, the placing mode (position.js), Undo and Clear. A tap on
// a cell places or removes at once. Setup offers the spec's options, which
// choose the board.
//
// mountSandbox(spec), with spec:
//   id, title                the registry entry's
//   options                  { key: { label, choices, default } }, in Setup's
//                            order; choices may be a function of the other
//                            values (e.g. the boards of the size chosen),
//                            and a value it no longer offers falls back to
//                            the default
//   createBoard(values)      -> a Board from makeBoard() (cells with poly, x,
//                            y, tags; size; viewBox)
//   cellFill(cell, dark)     the fill of an empty cell, in the light or dark
//                            theme
//
// The page's <template id="rules"> describes the boards; the Placing section
// (PLACING_RULES) follows it. The options, the mode and the position on the
// board shown are kept across visits.

import { h, svgEl, readStored, writeStored } from "../ui/dom.js";
import { choiceRow, segmented } from "../ui/setup.js";
import { gamePage } from "../ui/page.js";
import { isDark, onThemeChange } from "../theme.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../players.js";
import { BLACK, WHITE, MODES, newPosition, nextStone, canAct, act, clear, undo, lastCell, count } from "./position.js";

const PLAYERS = { [BLACK]: BLACK_PLAYER, [WHITE]: WHITE_PLAYER };
const CELL_STROKE = "#3a3f4a";

const PLACING_RULES = `
  <h3>Placing</h3>
  <p>
    Tap an empty cell to fill it with a stone.
    <b>Place</b> chooses its color: (<b>1</b>) <b>Alternate:</b> Black first, then each color in turn; (<b>2</b>) <b>Black</b> or (<b>3</b>) <b>White:</b> always that color; (<b>4</b>) <b>1-2-2:</b> Black places one stone, then each color places two in turn; (<b>5</b>) <b>Remove:</b> tap a stone to empty its cell.
    The alternating modes count the stones placed since the last Clear, whichever mode placed them.
    Undo takes back the last action, including a Clear.
  </p>`;

const choicesOf = (spec, key, values) => {
  const c = spec.options[key].choices;
  return typeof c === "function" ? c(values) : c;
};
const valueOf = (c) => (typeof c === "object" ? c.value : c);

// The option values: the stored ones where still offered, else the defaults.
function resolve(spec, stored = {}) {
  const values = {};
  for (const [key, opt] of Object.entries(spec.options)) {
    const offered = choicesOf(spec, key, values).map(valueOf);
    const want = stored[key] ?? opt.default;
    values[key] = offered.find((v) => String(v) === String(want)) ?? opt.default;
  }
  return values;
}

export function mountSandbox(spec, root = document.body) {
  const storageKey = `sandbox-${spec.id}`;
  const stored = readStored(storageKey);
  let values = resolve(spec, stored.options);
  let mode = MODES.some((m) => m.value === stored.mode) ? stored.mode : "alternate";
  let board = null, pos = null;
  const boardKey = () => JSON.stringify(values);

  // Keep the options, the mode and the position on the board shown.
  const persist = () => writeStored(storageKey, {
    options: values, mode, position: { board: boardKey(), cells: pos.cells, history: pos.history },
  });

  // ---- the page ----

  const ui = {};
  ui.board = svgEl("svg", { class: "board", role: "img", "aria-label": `${spec.title} board` });
  ui.boardWrap = h("div", { class: "board-wrap frameless" }, ui.board);
  ui.players = h("div", { class: "players" });
  ui.mode = segmented("Place", MODES, mode, (v) => { mode = v; persist(); render(); });
  ui.mode.node.classList.add("sandbox-modes");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.undo = h("button", { class: "btn", onclick: () => { if (undo(pos)) { persist(); render(); } } }, "Undo");
  ui.clear = h("button", { class: "btn", onclick: () => { if (clear(pos)) { persist(); render(); } } }, "Clear");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Sandbox" },
    ui.players,
    h("div", { class: "option-row" }, h("span", { class: "label" }, "Place"), ui.mode.node),
    ui.status,
    h("div", { class: "turn-buttons" }, ui.undo, ui.clear));

  const rules = document.getElementById("rules");
  if (rules) rules.content.append(document.createRange().createContextualFragment(PLACING_RULES));

  ui.optionRows = Object.keys(spec.options).map(optionRow);
  const frame = gamePage({ id: spec.id, title: spec.title, root, board: ui.boardWrap, turnCard: ui.turnCard, setupRows: ui.optionRows });

  // One Setup row per option. A change may change what the others offer, so
  // every row is rebuilt, each in place (keeping the rows' spacing).
  function optionRow(key) {
    return choiceRow(spec.options[key].label, choicesOf(spec, key, values), values[key], (v) => {
      values = resolve(spec, { ...values, [key]: v });
      ui.optionRows = ui.optionRows.map((row, i) => {
        const fresh = optionRow(Object.keys(spec.options)[i]);
        row.replaceWith(fresh);
        return fresh;
      });
      load();
    }).node;
  }

  // Show the board the options name, with its saved position if any.
  function load() {
    board = spec.createBoard(values);
    pos = newPosition(board.size);
    const saved = readStored(storageKey).position;
    if (saved && saved.board === boardKey() && saved.cells?.length === board.size) {
      pos.cells = saved.cells.slice();
      pos.history = saved.history || [];
    }
    drawBoard();
    persist();
    render();
    fitBoard();
  }

  // ---- drawing ----

  let polys = [], marker = null;
  function drawBoard() {
    ui.board.setAttribute("viewBox", board.viewBox);
    ui.board.replaceChildren();
    const width = 0.03 * board.unit;
    polys = board.cells.map((c) => {
      const node = svgEl("polygon", {
        class: "cell", "data-id": c.id, points: c.poly.map((p) => p.join(",")).join(" "),
        stroke: CELL_STROKE, "stroke-width": width, "stroke-linejoin": "round",
      });
      ui.board.append(node);
      return node;
    });
    marker = svgEl("circle", { r: 0.12 * board.unit, "pointer-events": "none" });
    ui.board.append(marker);
  }

  function render() {
    const dark = isDark();
    const next = nextStone(pos, mode);
    board.cells.forEach((c, id) => {
      const v = pos.cells[id];
      polys[id].setAttribute("fill", v ? PLAYERS[v].fill : spec.cellFill(c, dark));
      polys[id].style.cursor = canAct(pos, mode, id) ? "pointer" : "";
    });
    // The last stone placed or removed: a dot in the other color.
    const last = lastCell(pos);
    if (last >= 0 && pos.cells[last]) {
      const c = board.cells[last];
      marker.setAttribute("cx", c.x);
      marker.setAttribute("cy", c.y);
      marker.setAttribute("fill", PLAYERS[3 - pos.cells[last]].fill);
      marker.removeAttribute("display");
    } else marker.setAttribute("display", "none");

    ui.players.replaceChildren(...[BLACK, WHITE].map((p) => h("div", {
      class: "player-row" + (next.color === p ? " active" : ""),
    },
      h("span", { class: "turn-stone", style: `background:${PLAYERS[p].fill}` }),
      h("span", { class: "player-name" }, PLAYERS[p].name),
      h("span", { class: "player-score" }, h("span", { class: "score-main" }, String(count(pos, p)))))));

    const turn = next.count === 2 ? ` (stone ${next.of} of 2)` : "";
    ui.status.textContent = next.color ? `${PLAYERS[next.color].name} to place${turn}.` : "Tap a stone to remove it.";
    ui.undo.disabled = !pos.history.length;
    ui.clear.disabled = !pos.cells.some((v) => v);
  }

  function play(id) {
    if (act(pos, mode, id)) persist();
    render();
  }

  ui.board.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const node = e.target.closest && e.target.closest(".cell");
    if (node) play(Number(node.dataset.id));
  });

  // ---- layout: the largest board that fits ----

  function fitBoard() {
    const space = frame.room(ui.boardWrap);
    const [, , w, hgt] = board.viewBox.split(" ").map(Number);
    const inner = Math.floor(Math.min(space.w, Math.max(space.h, 240) * (w / hgt)));
    if (inner > 0) frame.ui.boardCol.style.setProperty("--board-w", inner + space.chromeX + "px");
  }
  frame.onResize(fitBoard);
  onThemeChange(render);

  load();

  return {
    get position() { return pos; },
    get board() { return board; },
    get options() { return values; },
    tap: play,
  };
}
