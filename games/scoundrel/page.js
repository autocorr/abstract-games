// Scoundrel: the page. Builds the usual game page layout (the table of
// cards on the left, the gutter with the turn card, Setup and Rules on the
// right) around the rules in rules.js. Undo takes back cards taken from the
// current room, but never past a deal, so it cannot show what comes next.

import {
  MAX_HEALTH, avoid, canAvoid, canUseWeapon, cardName, cardText, damage, kind, newGame, roomCards, score, take,
  toTake, won,
} from "./rules.js";
import { CARD_STYLES, DEFAULT_CARD_STYLE, cardSvg } from "./cards.js";
import { h, section } from "../../common/ui/dom.js";
import { choiceRow } from "../../common/ui/setup.js";
import { THEMES, loadTheme, setTheme } from "../../common/theme.js";
import { otherGames } from "../../games.js";

const ID = "scoundrel";
const TITLE = "Scoundrel";
const STORAGE_KEY = `abstract-games:${ID}`;
const WIDE_QUERY = "(orientation: landscape) and (min-width: 560px), (min-width: 1000px)";
const NARROW_RESERVE_PX = 110;
const MAX_CARD_W = 150;
const LABEL_PX = 18;      // room under a pile for its label
const ACTIONS_PX = 54;    // the action buttons under the table

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    // Storage disabled or unreadable: start from the defaults.
  }
  return {
    cards: stored.cards in CARD_STYLES ? stored.cards : DEFAULT_CARD_STYLE,
    best: Number.isFinite(stored.best) ? stored.best : null,
  };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or storage disabled: the best score just won't persist.
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const NUMBERS = ["no", "one", "two", "three", "four"];

// What taking a card did, for the status line.
function describe(info) {
  const c = cardText(info.card);
  if (info.kind === "weapon") {
    if (!info.replaced) return `Equipped the ${c}.`;
    return `Equipped the ${c}, discarding the ${cardText(info.replaced)}.`;
  }
  if (info.kind === "potion") {
    if (info.wasted) return `A second potion this turn: the ${c} is discarded and gives nothing.`;
    return `Drank the ${c}: +${info.heal} health.`;
  }
  if (info.withWeapon) return info.damage ? `Slew the ${c} with your weapon: −${info.damage} health.` : `Slew the ${c} with your weapon, unharmed.`;
  return `Fought the ${c} barehanded: −${info.damage} health.`;
}

// ---- mount ----

export function mountScoundrel(root = document.body) {
  const settings = loadSettings();
  const persist = () => saveSettings(settings);
  const entry = otherGames.find((g) => g.id === ID);
  const blurb = entry?.blurb ?? "";
  const wideQuery = window.matchMedia(WIDE_QUERY);

  let s = null;              // the rules state
  let selected = null;       // the room slot of a monster awaiting weapon or barehanded
  let history = [];          // states before each card taken from this room
  let message = "";
  let newBest = false;
  let layout = "wide";

  // ---- DOM ----
  root.classList.add("game");
  const ui = {};
  ui.head = h("header", { class: "page-head" },
    h("a", { class: "back", href: new URL("../../", location.href).pathname + "other/" }, "← Other games"),
    h("h1", { class: "title" }, TITLE),
    blurb ? h("p", { class: "blurb" }, blurb) : null);

  ui.table = h("div", { class: "sc-table" });
  ui.actions = h("div", { class: "sc-actions" });
  ui.tableWrap = h("div", { class: "board-wrap sc-wrap" }, ui.table, ui.actions);
  ui.boardCol = h("main", { class: "board-col" }, ui.tableWrap);

  const stat = (label) => {
    const value = h("span", { class: "sc-stat-value" });
    return { node: h("div", { class: "sc-stat" }, h("span", { class: "sc-stat-label" }, label), value), value };
  };
  ui.health = stat("Health");
  ui.weapon = stat("Weapon");
  ui.dungeon = stat("Dungeon");
  ui.best = stat("Best");
  ui.status = h("div", { class: "status", "aria-live": "polite" });
  ui.turnCard = h("section", { class: "card turn-card", "aria-label": "Game" },
    h("div", { class: "sc-stats" }, ui.health.node, ui.weapon.node, ui.dungeon.node, ui.best.node),
    ui.status,
    h("div", { class: "turn-buttons" }, h("button", { class: "btn", onclick: () => start() }, "New game")));

  const setupNode = h("div", { class: "setup" },
    choiceRow("Cards", Object.entries(CARD_STYLES).map(([value, st]) => ({ value, label: st.name })), settings.cards,
      (v) => { settings.cards = v; persist(); renderTable(); }).node,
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

  // ---- play ----

  function start() {
    s = newGame(Math.random);
    selected = null;
    history = [];
    message = "";
    newBest = false;
    render();
  }

  function onCard(slot) {
    const card = s.room[slot];
    if (s.over || !card) return;
    if (kind(card) === "monster" && canUseWeapon(s, card)) {
      selected = selected === slot ? null : slot;
      render();
      return;
    }
    play(slot, false);
  }

  function play(slot, withWeapon) {
    const before = structuredClone(s);
    const healthBefore = s.health;
    const info = take(s, slot, { withWeapon });
    selected = null;
    // A new room was dealt (or the game ended): nothing before it can be undone.
    history = s.taken > 0 && !s.over ? [...history, before] : [];
    message = describe(info);
    if (s.over) finish();
    render();
    flash(s.health < healthBefore ? "sc-hit" : s.health > healthBefore ? "sc-heal" : null);
  }

  function onAvoid() {
    if (!canAvoid(s)) return;
    avoid(s);
    selected = null;
    history = [];
    message = "You avoided the room; its cards went to the bottom of the dungeon.";
    render();
  }

  function onUndo() {
    if (!history.length) return;
    s = history.pop();
    selected = null;
    message = "Took back the last card.";
    render();
  }

  function finish() {
    const sc = score(s);
    newBest = settings.best === null || sc > settings.best;
    if (newBest) {
      settings.best = sc;
      persist();
    }
  }

  function flash(cls) {
    const node = ui.health.value;
    node.classList.remove("sc-hit", "sc-heal");
    if (!cls) return;
    void node.offsetWidth;   // restart the animation
    node.classList.add(cls);
  }

  // ---- rendering ----

  function pile(label, count, cls) {
    const slot = h("div", { class: `sc-slot sc-pile ${cls}${count > 1 ? " deep" : ""}${count ? "" : " empty"}`, "aria-label": `${label}: ${plural(count, "card")}` });
    if (count) slot.append(cardSvg(null), h("span", { class: "sc-count" }, String(count)));
    slot.append(h("span", { class: "sc-label" }, label));
    return slot;
  }

  function roomSlot(i) {
    const card = s.room[i];
    if (!card) return h("div", { class: "sc-slot empty sc-room" });
    const choosing = selected === i;
    return h("div", { class: "sc-slot sc-room" },
      h("button", {
        type: "button", class: `sc-card${choosing ? " selected" : ""}`, disabled: s.over,
        "aria-label": `${cardName(card)}, a ${kind(card)}`, "aria-pressed": choosing ? "true" : null,
        onclick: () => onCard(i),
      }, cardSvg(card, settings.cards)));
  }

  function weaponArea() {
    const area = h("div", { class: "sc-weapon" });
    if (!s.weapon) {
      area.append(h("div", { class: "sc-slot empty" }, h("span", { class: "sc-label" }, "Weapon")));
      return area;
    }
    [s.weapon, ...s.slain].forEach((card, i) => {
      const slot = h("div", { class: "sc-slot", style: `left: calc(${i} * var(--sc-step, 30px))`, "aria-label": cardName(card) }, cardSvg(card, settings.cards, "corner"));
      if (i === 0) slot.append(h("span", { class: "sc-label" }, "Weapon"));
      area.append(slot);
    });
    return area;
  }

  function renderTable() {
    const room = [0, 1, 2, 3].map(roomSlot);
    const weapon = weaponArea();
    const dungeon = pile("Dungeon", s.dungeon.length, "sc-dungeon");
    if (layout === "wide") {
      weapon.style.gridColumn = "2 / 6";
      ui.table.replaceChildren(dungeon, ...room, pile("Discard", s.discard.length, "sc-discard"), h("div"), weapon);
    } else {
      weapon.style.gridColumn = "1 / 4";
      ui.table.replaceChildren(...room, weapon, dungeon);
    }
    fitTable();
  }

  function renderActions() {
    const buttons = [];
    if (selected !== null) {
      const monster = s.room[selected];
      buttons.push(
        h("button", { class: "btn primary", onclick: () => play(selected, true) },
          `With the ${cardText(s.weapon)} (${damage(s, monster, true) ? `−${damage(s, monster, true)}` : "no damage"})`),
        h("button", { class: "btn", onclick: () => play(selected, false) }, `Barehanded (−${damage(s, monster, false)})`));
    } else if (!s.over) {
      buttons.push(
        h("button", { class: "btn", disabled: !canAvoid(s), onclick: onAvoid }, "Avoid room"),
        h("button", { class: "btn", disabled: !history.length, onclick: onUndo }, "Undo"));
    }
    ui.actions.replaceChildren(...buttons);
  }

  function render() {
    renderTable();
    renderActions();
    ui.health.value.replaceChildren(String(s.health), h("small", {}, ` / ${MAX_HEALTH}`));
    if (s.weapon) {
      const last = s.slain[s.slain.length - 1];
      ui.weapon.value.replaceChildren(cardText(s.weapon), last ? h("small", {}, ` ≤${last.rank}`) : "");
      ui.weapon.node.title = last ? `Your weapon can fight monsters of value ${last.rank} or lower.` : "Your weapon can fight any monster.";
    } else {
      ui.weapon.value.textContent = "—";
      ui.weapon.node.title = "No weapon: fight barehanded.";
    }
    ui.dungeon.value.textContent = String(s.dungeon.length);
    ui.best.value.textContent = settings.best === null ? "—" : String(settings.best);
    ui.tableWrap.classList.toggle("finished", s.over);
    ui.status.replaceChildren(...statusNodes().filter(Boolean));
  }

  function statusNodes() {
    if (s.over) {
      const sc = score(s);
      return [
        message ? h("span", {}, message) : null,
        h("div", { class: "verdict" }, h("b", {}, won(s) ? "You made it through the dungeon!" : "You died in the dungeon.")),
        h("div", { class: "scoreline" }, `Score: ${sc}.`),
        h("div", { class: "scoreline" }, newBest ? "A new best score!" : `Best score: ${settings.best}.`),
      ];
    }
    const n = toTake(s);
    let task;
    if (selected !== null) {
      task = `Fight the ${cardText(s.room[selected])} with your weapon or barehanded.`;
    } else if (s.taken === 0 && roomCards(s).length > n) {
      task = canAvoid(s) ? `Face ${NUMBERS[n]} of these cards, or avoid the room.` : `Face ${NUMBERS[n]} of these cards; you avoided the last room.`;
    } else {
      task = `Face ${NUMBERS[n]} more ${n === 1 ? "card" : "cards"}.`;
    }
    if (s.taken === 0 && roomCards(s).length <= n && !s.dungeon.length) task = `The last room: face ${n === 1 ? "the last card" : `all ${NUMBERS[n]} cards`}.`;
    return [
      message ? h("span", {}, message) : null,
      h("div", { class: "scoreline" }, task + (s.potionUsed ? " You have used this turn's potion." : "")),
    ];
  }

  // ---- layout: the largest cards that fit, in six columns or four ----

  const px = (style, ...props) => props.reduce((t, p) => t + (parseFloat(style[p]) || 0), 0);
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none";
  document.body.appendChild(svhProbe);

  // The card width and layout that fit: "wide" (dungeon, room, discard in
  // one row of six) or "narrow" (the room alone, in a row of four).
  function measure() {
    const wide = wideQuery.matches;
    const vh = svhProbe.getBoundingClientRect().height || window.innerHeight;
    const wrapStyle = getComputedStyle(ui.tableWrap);
    const chromeX = px(wrapStyle, "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth");
    const chromeY = px(wrapStyle, "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth");
    let availW = ui.page.clientWidth;
    if (wide) availW -= ui.gutter.getBoundingClientRect().width + px(getComputedStyle(ui.page), "columnGap");
    availW -= chromeX;
    const top = ui.boardCol.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;
    const below = wide ? px(getComputedStyle(root), "paddingBottom") : NARROW_RESERVE_PX;
    const availH = Math.floor(vh - top - chromeY - below);
    if (availW <= 0 || availH <= 0) return null;
    const gap = Math.max(6, Math.min(14, availW / 50));
    const byHeight = (availH - ACTIONS_PX - 2 * LABEL_PX - gap) / (2 * 1.4);
    const six = Math.min((availW - 5 * gap) / 6, byHeight);
    const four = Math.min((availW - 3 * gap) / 4, byHeight);
    // Prefer six columns unless four make the cards clearly larger.
    const kind = four > six * 1.15 ? "narrow" : "wide";
    return { kind, gap, w: Math.floor(Math.max(36, Math.min(MAX_CARD_W, kind === "wide" ? six : four))) };
  }

  function fitTable() {
    const m = measure();
    if (!m) return;
    if (m.kind !== layout) {
      layout = m.kind;
      renderTable();
      return;
    }
    const t = ui.table.style;
    t.setProperty("--sc-card-w", `${m.w}px`);
    t.setProperty("--sc-cols", layout === "wide" ? "6" : "4");
    ui.tableWrap.style.setProperty("--sc-gap", `${m.gap}px`);
    t.rowGap = `${m.gap + LABEL_PX}px`;
    // Monsters on the weapon fan out to the right within its columns.
    const span = (layout === "wide" ? 4 : 3) * m.w + (layout === "wide" ? 3 : 2) * m.gap;
    const n = s.slain.length;
    const step = n ? Math.min(m.w * 0.34, (span - m.w) / n) : 0;
    t.setProperty("--sc-step", `${step}px`);
  }

  window.addEventListener("resize", fitTable);
  window.addEventListener("orientationchange", fitTable);
  wideQuery.addEventListener("change", fitTable);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fitTable).observe(root);

  start();

  return {
    get state() { return s; },
    take: (slot, withWeapon = false) => play(slot, withWeapon),
    avoid: onAvoid,
    undo: onUndo,
    reset: start,
  };
}
