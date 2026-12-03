// Word Chains: the page. Builds the usual game page layout (the board on the
// left, the gutter with the turn card, Setup and Rules on the right) around
// the rules in rules.js.
//
// Pick a word by tapping tiles one after another or by dragging across
// them. Tapping the last tile of a word plays it (as Submit and Enter do);
// tapping it when it is no word steps back, tapping the first tile clears
// the word, and tapping a tile between cuts the word back to it. Each tile is an SVG group keyed by its id, so
// cleared tiles shrink away and the rest fall into place, one stage after
// another (the word, then the burning).

import {
  CELLS, ROWS, DEFAULT_DIFFICULTY, DIFFICULTIES, at, checkPath, endangered, hintWord, levelGoal, makeDictionary, newGame, pathText, playWord,
  rowOf, scramble, touching, wordPoints, BONUS_POINTS,
} from "./rules.js";
import { BOARD_H, BOARD_W, R, cellCenter, tileFace, tileName } from "./tiles.js";
import { COMMON_URL, WORDS_URL, loadDawg } from "../../common/words/dawg.js";
import { h, section, svgEl } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { games } from "../../games.js";

const ID = "word-chains";
const TITLE = "Word Chains";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 64;   // below the board on a phone, so the turn card peeks up
const MAX_BOARD_H = 760;
const PAD = 6;                  // around the board, in board units
const CLEAR_MS = 220;
const FALL_MS = 160;            // plus FALL_ROW_MS for each row fallen
const FALL_ROW_MS = 40;
const POP_MS = 900;
const TAP_RADIUS = 0.86;        // in hexagon radii: a press this near a centre picks the tile
const DRAG_RADIUS = 0.62;       // a drag must come nearer to take the tile in

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from nothing.
  }
  // best: the best score for each difficulty (once a single number, the Standard one).
  const best = Number.isFinite(stored.best) ? { [DEFAULT_DIFFICULTY]: stored.best }
    : stored.best && typeof stored.best === "object" ? stored.best : {};
  return {
    difficulty: stored.difficulty in DIFFICULTIES ? stored.difficulty : DEFAULT_DIFFICULTY,
    best,
    bestWord: stored.bestWord && typeof stored.bestWord.word === "string" ? stored.bestWord : null,
  };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or storage disabled: records just won't persist.
  }
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const upper = (w) => w.toUpperCase();
const num = (n) => n.toLocaleString("en-US");

export function mountWordChains(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = games.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let dict = null;           // the word lists, once loaded
  let loadError = null;      // why they could not be loaded
  let s = null;              // the rules state
  let gen = 0;               // bumped by a new game, which stops any animation
  let busy = false;          // a word is animating
  let path = [];             // the cells picked so far
  let hint = null;           // { path, word } shown by Hint
  let message = "";
  let newBest = false;
  let press = null;          // a press on the board: { cell, pointerId, dragged }
  const els = new Map();     // tile id -> { el, key }

  const ms = (n) => (reducedMotion() ? 0 : n);

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname }, "← Games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.svg = svgEl("svg", {
    class: "wc-board", viewBox: `${-PAD} ${-PAD} ${BOARD_W + 2 * PAD} ${BOARD_H + 2 * PAD}`,
    role: "application", tabindex: "0",
    "aria-label": "Letter tiles. Tap or drag across touching tiles to spell a word; Enter plays it, Backspace steps back, Escape clears.",
  });
  ui.cells = svgEl("g", { class: "wc-cells", "aria-hidden": "true" });
  ui.tiles = svgEl("g", { class: "wc-tiles" });
  ui.trail = svgEl("polyline", { class: "wc-trail", fill: "none" });
  ui.hintTrail = svgEl("polyline", { class: "wc-hint-trail", fill: "none" });
  ui.pops = svgEl("g", { class: "wc-pops", "aria-hidden": "true" });
  ui.svg.append(ui.cells, ui.tiles, ui.hintTrail, ui.trail, ui.pops);
  for (let i = 0; i < CELLS; i++) {
    const [x, y] = cellCenter(i);
    ui.cells.append(svgEl("polygon", { points: hexAt(x, y, R * 0.97) }));
  }
  ui.svg.addEventListener("pointerdown", onPointerDown);
  ui.svg.addEventListener("keydown", onKey);

  ui.endTitle = h("b", {});
  ui.endScore = h("p", {});
  ui.endWord = h("p", { class: "wc-end-word" });
  ui.endCover = h("div", { class: "wc-cover wc-end", hidden: true }, ui.endTitle, ui.endScore, ui.endWord,
    h("button", { class: "btn primary", onclick: () => start() }, "New game"));
  ui.boardWrap = h("div", { class: "board-wrap wc-wrap" }, ui.svg, ui.endCover);
  ui.boardCol = h("main", { class: "board-col" }, ui.boardWrap);

  const stat = (label) => {
    const value = h("span", { class: "wc-stat-value" });
    const name = h("span", { class: "wc-stat-label" }, label);
    return { node: h("div", { class: "wc-stat" }, name, value), value, name };
  };
  ui.score = stat("Score");
  ui.level = stat("Level");
  ui.best = stat("Best");
  ui.progress = h("div", { class: "wc-progress", role: "progressbar", "aria-label": "Progress to the next level" }, h("span", {}));
  ui.word = h("div", { class: "wc-word", "aria-live": "polite" });
  ui.bonus = h("div", { class: "wc-bonus" });
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.submit = h("button", { class: "btn primary", onclick: submit }, "Submit");
  ui.clear = h("button", { class: "btn", onclick: () => { path = []; marks(); render(); } }, "Clear");
  ui.hint = h("button", { class: "btn", onclick: showHint }, "Hint");
  ui.scramble = h("button", { class: "btn", onclick: onScramble }, "Scramble");
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "wc-stats" }, ui.score.node, ui.level.node, ui.best.node),
    ui.progress,
    ui.word,
    ui.bonus,
    ui.status,
    h("div", { class: "turn-buttons" }, ui.submit, ui.clear, ui.hint, ui.scramble,
      h("button", { class: "btn", onclick: () => start() }, "New game")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Difficulty", Object.entries(DIFFICULTIES).map(([value, d]) => ({ value, label: d.name })), settings.difficulty,
      (v) => { settings.difficulty = v; persist(); start(); }).node,
    choiceRow("Theme", THEMES, loadTheme(), setTheme).node);
  ui.setup = section("setup", "Setup", setupNode, { open: wideQuery.matches });
  const rulesTemplate = document.getElementById("rules");
  ui.rules = section("rules", "Rules", [
    blurb ? h("p", { class: "rules-blurb" }, blurb) : null,
    rulesTemplate ? h("div", { class: "rules" }, rulesTemplate.content.cloneNode(true)) : null,
  ]);

  ui.gutter = h("aside", { class: "gutter" }, ui.head, ui.turnCard, ui.setup, ui.rules);
  ui.page = h("div", { class: "page" }, ui.boardCol, ui.gutter);
  root.append(ui.page);

  function hexAt(x, y, r) {
    return Array.from({ length: 6 }, (_, k) => `${(x + r * Math.cos((k * Math.PI) / 3)).toFixed(2)},${(y + r * Math.sin((k * Math.PI) / 3)).toFixed(2)}`).join(" ");
  }

  // ---- play ----

  function start() {
    gen++;
    s = newGame({ difficulty: settings.difficulty });
    busy = false;
    path = [];
    hint = null;
    message = "";
    newBest = false;
    rebuild();
    render();
  }

  function submit() {
    if (busy || s.over || !dict || checkPath(s, path, dict)) return;
    play(path);
  }

  async function play(cells) {
    const my = gen;
    const before = structuredClone(s);
    const result = playWord(s, cells, dict);
    if (!result) return;
    busy = true;
    path = [];
    hint = null;
    marks();
    const notes = [];
    if (result.bonus) notes.push(`Bonus word! +${num(result.bonus)}.`);
    if (result.levelUp) notes.push(`Level ${s.level}!`);
    if (result.gem) notes.push(`A ${result.gem} tile${result.gem === "green" ? " falls in" : " appears"}.`);
    if (result.fire) notes.push(result.fire === 1 ? "A burning tile falls in." : `${result.fire} burning tiles fall in.`);
    message = `${upper(result.word)} scores ${num(result.points)}.${notes.length ? ` ${notes.join(" ")}` : ""}`;
    popScore(before, cells, result.points + result.bonus);
    render();
    await playStages(result.stages, my);
    if (my !== gen) return;
    busy = false;
    recordBest();
    if (!s.over && endangered(s).length) message += " A burning tile is on the bottom row: use it in your next word, or the game ends.";
    render();
  }

  async function onScramble() {
    if (busy || s.over) return;
    const my = gen;
    const result = scramble(s);
    busy = true;
    path = [];
    hint = null;
    marks();
    message = result.costly ? "Scrambled. The burning tiles burned, and tiles on the top row caught fire." : "Scrambled.";
    render();
    await playStages(result.stages, my);
    if (my !== gen) return;
    busy = false;
    recordBest();
    render();
  }

  // Show each stage: its cleared tiles shrink away, then the board settles.
  async function playStages(stages, my) {
    for (const stage of stages) {
      if (my !== gen) return;
      if (!stage.gone.length && stages.indexOf(stage) > 0) continue;
      for (const id of stage.gone) {
        const rec = els.get(id);
        if (!rec) continue;
        els.delete(id);
        vanish(rec.el);
      }
      if (stage.gone.length) await wait(ms(CLEAR_MS));
      if (my !== gen) return;
      const longest = layout(stage.board);
      await wait(ms(FALL_MS + longest * FALL_ROW_MS));
    }
  }

  const bestScore = () => settings.best[s.difficulty] ?? null;

  // Keep the best score (for this difficulty) and best word as soon as they are beaten.
  function recordBest() {
    let changed = false;
    if (s.score > 0 && (bestScore() === null || s.score > bestScore())) {
      settings.best[s.difficulty] = s.score;
      newBest = true;
      changed = true;
    }
    if (s.bestWord && (!settings.bestWord || s.bestWord.points > settings.bestWord.points)) {
      settings.bestWord = { ...s.bestWord };
      changed = true;
    }
    if (changed) persist();
  }


  function showHint() {
    if (busy || s.over || !dict) return;
    const w = hintWord(s, dict);
    hint = w;
    message = w ? "Spell the highlighted word, starting at the marked tile." : "No word is left on the board: scramble it.";
    marks();
    render();
  }

  // ---- input ----

  // The cell under a point, if the point is within `radius` hexagon radii of its centre.
  function cellAt(clientX, clientY, radius) {
    const m = ui.svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    let best = null;
    let bestD = radius * R;
    for (let i = 0; i < CELLS; i++) {
      const [x, y] = cellCenter(i);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { best = i; bestD = d; }
    }
    return best;
  }

  const playable = () => !busy && s && !s.over;

  function onTap(cell) {
    const k = path.indexOf(cell);
    if (k === path.length - 1 && k >= 0) {
      if (dict && !checkPath(s, path, dict)) { play(path); return; }
      path.pop();
    } else if (k === 0) {
      path = [];
    } else if (k > 0) {
      path = path.slice(0, k + 1);
    } else if (path.length && touching(path[path.length - 1], cell)) {
      path.push(cell);
    } else {
      path = [cell];
    }
    hint = null;
    marks();
    render();
  }

  function onPointerDown(e) {
    if (press || !playable() || (e.pointerType === "mouse" && e.button !== 0)) return;
    const cell = cellAt(e.clientX, e.clientY, TAP_RADIUS);
    if (cell === null) return;
    e.preventDefault();
    press = { cell, pointerId: e.pointerId, dragged: false };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", endPress);
  }

  function onPointerMove(e) {
    if (!press || e.pointerId !== press.pointerId || !playable()) return;
    const cell = cellAt(e.clientX, e.clientY, DRAG_RADIUS);
    if (cell === null || cell === (press.dragged ? path[path.length - 1] : press.cell)) return;
    if (!press.dragged) {
      // The drag starts from the pressed tile: continue a word that ends there, else start anew.
      press.dragged = true;
      const k = path.indexOf(press.cell);
      path = k >= 0 ? path.slice(0, k + 1) : [press.cell];
    }
    if (cell === path[path.length - 2]) path.pop();
    else if (!path.includes(cell) && touching(path[path.length - 1], cell)) path.push(cell);
    else return;
    hint = null;
    marks();
    render();
  }

  function onPointerUp(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const { cell, dragged } = press;
    endPress();
    if (!dragged && playable()) onTap(cell);
  }

  function endPress() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", endPress);
    press = null;
  }

  function onKey(e) {
    if (e.key === "Enter") submit();
    else if (e.key === "Escape") path = [];
    else if (e.key === "Backspace") path.pop();
    else return;
    e.preventDefault();
    marks();
    render();
  }

  // ---- tiles ----

  const placeOf = (cell, k = 1) => {
    const [x, y] = cellCenter(cell);
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)${k === 1 ? "" : ` scale(${k})`}`;
  };

  // Make or update the element for tile `t` in `cell`.
  function tileEl(t, cell) {
    const key = `${t.letter}${t.kind}`;
    let rec = els.get(t.id);
    if (!rec) {
      const el = svgEl("g", { class: "wc-tile" });
      rec = { el, key: null };
      els.set(t.id, rec);
      ui.tiles.append(el);
    }
    if (rec.key !== key) {
      rec.el.replaceChildren(tileFace(t));
      rec.key = key;
    }
    rec.el.dataset.cell = cell;
    rec.el.setAttribute("aria-label", tileName(t));
    return rec.el;
  }

  function vanish(el) {
    if (reducedMotion()) { el.remove(); return; }
    const cell = Number(el.dataset.cell);
    el.animate([{ transform: placeOf(cell), opacity: 1 }, { transform: placeOf(cell, 0.2), opacity: 0 }],
      { duration: CLEAR_MS, easing: "ease-in", fill: "forwards" }).onfinish = () => el.remove();
  }

  // Put each tile of `board` in its cell: tiles already shown slide down,
  // new ones fall in from above the board. Returns the most rows any tile fell.
  function layout(board) {
    const newIn = {};
    for (let i = 0; i < CELLS; i++) {
      const c = Math.floor(i / ROWS);
      if (!els.has(board[i].id)) newIn[c] = (newIn[c] ?? 0) + 1;
    }
    let longest = 0;
    board.forEach((t, cell) => {
      const had = els.has(t.id);
      const was = had ? Number(els.get(t.id).el.dataset.cell) : null;
      const el = tileEl(t, cell);
      el.style.transform = placeOf(cell);
      const c = Math.floor(cell / ROWS);
      const rows = had ? rowOf(cell) - rowOf(was) : newIn[c];
      if (reducedMotion() || rows <= 0) return;
      longest = Math.max(longest, rows);
      const [x, y] = cellCenter(cell);
      const from = `translate(${x.toFixed(2)}px, ${(y - rows * (BOARD_H / (ROWS + 0.5))).toFixed(2)}px)`;
      el.animate([{ transform: from }, { transform: placeOf(cell) }],
        { duration: FALL_MS + rows * FALL_ROW_MS, easing: "cubic-bezier(.5,0,.9,.6)", fill: "backwards" });
    });
    return longest;
  }

  function rebuild() {
    for (const { el } of els.values()) el.remove();
    els.clear();
    ui.pops.replaceChildren();
    s.board.forEach((t, cell) => { tileEl(t, cell).style.transform = placeOf(cell); });
    marks();
  }

  // The points of a word, floating up from the middle of its tiles.
  function popScore(before, cells, points) {
    if (reducedMotion()) return;
    const pts = cells.map(cellCenter);
    const x = pts.reduce((t, p) => t + p[0], 0) / pts.length;
    const y = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    const el = svgEl("text", { x: x.toFixed(1), y: y.toFixed(1), class: "wc-pop", "text-anchor": "middle" });
    el.textContent = `+${num(points)}`;
    ui.pops.append(el);
    el.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${-R * 1.4}px)`, opacity: 0 }],
      { duration: POP_MS, easing: "ease-out", fill: "forwards" }).onfinish = () => el.remove();
  }

  // The picked tiles, the hint and the burning tiles in danger.
  function marks() {
    const picked = new Set(path.map((i) => s.board[i]?.id));
    const hinted = new Set(hint ? hint.path.map((i) => s.board[i]?.id) : []);
    const first = hint ? s.board[hint.path[0]]?.id : null;
    const danger = new Set(endangered(s));
    const valid = dict && path.length && !checkPath(s, path, dict);
    for (const [id, { el }] of els) {
      el.classList.toggle("picked", picked.has(id));
      el.classList.toggle("valid", Boolean(valid) && picked.has(id));
      el.classList.toggle("hinted", hinted.has(id));
      el.classList.toggle("hint-start", id === first);
      el.classList.toggle("danger", danger.has(id));
    }
    const line = (cells) => cells.map((i) => cellCenter(i).map((v) => v.toFixed(1)).join(",")).join(" ");
    ui.trail.setAttribute("points", line(path));
    ui.trail.classList.toggle("valid", Boolean(valid));
    ui.hintTrail.setAttribute("points", hint ? line(hint.path) : "");
  }

  // ---- rendering ----

  function render() {
    ui.score.value.textContent = num(s.score);
    ui.level.value.textContent = String(s.level);
    const goal = levelGoal(s.level);
    ui.progress.firstChild.style.width = `${Math.min(100, (100 * s.progress) / goal)}%`;
    ui.progress.setAttribute("aria-valuenow", String(s.progress));
    ui.progress.setAttribute("aria-valuemax", String(goal));
    ui.progress.title = `${s.progress} of ${goal} letters to level ${s.level + 1}`;
    ui.best.value.textContent = bestScore() === null ? "—" : num(bestScore());
    ui.best.node.title = `Best score on ${DIFFICULTIES[s.difficulty].name}`
      + (settings.bestWord ? `; best word: ${upper(settings.bestWord.word)}, ${num(settings.bestWord.points)}` : "");

    const word = path.length ? pathText(s, path) : "";
    const why = dict && path.length ? checkPath(s, path, dict) : "empty";
    ui.word.replaceChildren(
      h("span", { class: "wc-word-text" }, word ? upper(word) : " "),
      ...(word ? [h("span", { class: "wc-word-score" },
        !dict ? "loading words…" : why === null ? num(wordPoints(s, path)) : why === "short" ? "three letters or more" : "not a word")] : []));
    ui.word.classList.toggle("valid", why === null);
    const nextBonus = BONUS_POINTS[Math.min(s.bonusCount, BONUS_POINTS.length - 1)];
    ui.bonus.replaceChildren(...(s.bonusWord
      ? [h("span", { class: "wc-stat-label" }, "Bonus word"), h("b", {}, upper(s.bonusWord)), h("span", {}, `+${num(nextBonus)}`)]
      : []));
    ui.bonus.hidden = !s.bonusWord;

    ui.submit.disabled = busy || s.over || why !== null;
    ui.clear.disabled = busy || !path.length;
    ui.hint.disabled = busy || s.over || !dict;
    ui.scramble.disabled = busy || s.over;
    ui.svg.classList.toggle("busy", busy || !dict);

    const showEnd = s.over && !busy;
    ui.endCover.hidden = !showEnd;
    if (showEnd) {
      ui.endTitle.textContent = "The fire reached the bottom!";
      ui.endScore.textContent = `Score ${num(s.score)}`;
      ui.endWord.textContent = s.bestWord ? `Best word: ${upper(s.bestWord.word)}, ${num(s.bestWord.points)}` : "";
    }
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
  }

  function statusNodes() {
    if (s.over && !busy) {
      return [
        h("div", { class: "verdict" }, h("b", {}, `Final score: ${num(s.score)}`)),
        h("div", { class: "scoreline" }, newBest ? `A new best score on ${DIFFICULTIES[s.difficulty].name}!` : bestScore() !== null ? `Best score on ${DIFFICULTIES[s.difficulty].name}: ${num(bestScore())}.` : null),
        settings.bestWord ? h("div", { class: "scoreline" }, `Best word ever: ${upper(settings.bestWord.word)}, ${num(settings.bestWord.points)}.`) : null,
      ];
    }
    if (loadError) return [h("span", {}, `The word list could not be loaded (${loadError}).`)];
    if (!dict) return [h("span", {}, "Loading the word list…")];
    return [h("span", {}, message || "Spell a word along touching tiles: tap them in order, or drag across them.")];
  }

  // ---- layout: the largest board that fits ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);
  const aspect = (BOARD_W + 2 * PAD) / (BOARD_H + 2 * PAD);

  function fitBoard() {
    const wide = wideQuery.matches;
    const vh = svhProbe.getBoundingClientRect().height || window.innerHeight;
    const wrapStyle = getComputedStyle(ui.boardWrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
    let availW = ui.page.clientWidth;
    if (wide) availW -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    availW -= chromeX;
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : NARROW_RESERVE_PX;
    const availH = Math.floor(vh - top - chromeY - below);
    const height = Math.floor(Math.min(MAX_BOARD_H, Math.max(availH, 260), availW / aspect));
    if (height > 0) {
      ui.svg.style.height = `${height}px`;
      ui.svg.style.width = `${Math.floor(height * aspect)}px`;
    }
  }

  window.addEventListener("resize", fitBoard);
  window.addEventListener("orientationchange", fitBoard);
  wideQuery.addEventListener("change", fitBoard);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitBoard).observe(root);

  start();
  fitBoard();
  Promise.all([loadDawg(WORDS_URL), loadDawg(COMMON_URL)]).then(([words, common]) => {
    dict = makeDictionary(words, common);
    marks();
    render();
  }).catch((err) => {
    loadError = err.message || String(err);
    render();
  });

  return {
    get state() { return s; },
    get path() { return path.slice(); },
    get busy() { return busy; },
    get ready() { return dict !== null; },
    tap: onTap,
    submit,
    play: (cells) => { path = cells.slice(); submit(); },
    hint: showHint,
    scramble: onScramble,
    reset: start,
    redraw: () => { rebuild(); render(); },   // after editing the state by hand
  };
}
