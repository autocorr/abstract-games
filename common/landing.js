// The landing page (index.html): a card per game in the registry, each with
// a thumbnail and a favorite star, in five collapsible sections: Favorites
// (the starred games' titles as a compact list of links, shown once there is
// one), Original games, Other games (other: true), Solitaire and puzzle
// games (solitaire: true) and Sandbox (sandbox: true, shown once there is
// one), each listed by title whatever the registry's order. A starred card
// stays in its section. A search dialog lists every game by title, with its
// star. mountLanding() also adds the Theme control and the Cache link of
// the footer.

import { createRenderer } from "./render.js";
import { newGame, piecesOf } from "./engine.js";
import { seededRng } from "./rng.js";
import { segmented } from "./ui/setup.js";
import { THEMES, loadTheme, setTheme, onThemeChange, themedScheme } from "./theme.js";
import { h, svgEl, rememberOpen } from "./ui/dom.js";
import { cacheSite, cacheStatus } from "./offline.js";
import { ownPage } from "../games.js";

// Registry paths are relative to the site root, the parent of common/.
const SITE_ROOT = new URL("../", import.meta.url);

// A thumbnail of a game: its default board after a few seeded random moves,
// drawn with the same renderer the game page uses.
// A solitaire game or sandbox draws its own (its module's thumbnail(svg)),
// as may any game with such an export.
const redrawn = new Set();   // thumbnails that follow the theme

async function thumbnail(entry, svg) {
  const module = await import(new URL(entry.module, SITE_ROOT).href);
  if (ownPage(entry) || module.thumbnail) return module.thumbnail(svg);
  const game = module.default;
  const state = newGame(game);
  const rng = seededRng(7);
  const plies = Math.round(state.board.size * (entry.thumbnailPlies ?? 1 / 4));
  for (let i = 0; i < plies && !game.outcome(state); i++) {
    const moves = game.legalMoves(state);
    game.applyMove(state, moves[Math.floor(rng() * moves.length)]);
  }
  const first = game.colorSchemes && Object.values(game.colorSchemes)[0];
  const scheme = themedScheme(first);
  // A scheme with dark-theme colours: redraw when the theme changes.
  if (first && first.dark && !redrawn.has(svg)) {
    redrawn.add(svg);
    onThemeChange(() => thumbnail(entry, svg).catch(() => {}));
  }
  svg.replaceChildren();
  const renderer = createRenderer(svg);
  // Optional decor is off by default, so the thumbnail leaves it out.
  const decor = (game.boardDecor ? game.boardDecor(state.board, scheme) : []).filter((d) => !d.optional);
  renderer.setBoard(game.view ? game.view(state) : state.board, scheme && scheme.cellFill, decor);
  // Markers that are part of the position (not the last move's) are drawn too.
  const markers = game.positionMarkers ? game.positionMarkers(state) : [];
  // Piece labels start hidden on the game page for some games; so here.
  const pieces = piecesOf(game, state);
  const shown = game.pieceLabelsDefault === "off" ? pieces.map(({ label, ...p }) => p) : pieces;
  const decorFills = game.decorFills ? game.decorFills(state, scheme) : {};
  renderer.draw({ pieces: shown, players: game.players, markers, decorFills });
}

// How far ahead of the viewport thumbnails load: two screens above and below.
const THUMBNAIL_MARGIN = "200% 0px";

// Returns load(svg, draw), which calls draw() once `svg` comes near the
// viewport, so a game's code and art are fetched only if its card may be
// seen. Cards in a collapsed section wait until it opens. A card keeps its
// thumbnail's square meanwhile (base.css), so nothing moves when it is drawn.
function whenNear() {
  const waiting = new Map();
  const observer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      waiting.get(target)?.();
      waiting.delete(target);
    }
  }, { rootMargin: THUMBNAIL_MARGIN });
  return (svg, draw) => {
    waiting.set(svg, draw);
    observer.observe(svg);
  };
}

// Fill the landing page: cards for `games` in the lists of the sections
// #original, #other and #solitaire, links to the starred ones in #favorites,
// the Theme control in #theme, the search dialog (#search, #search-dialog)
// and the Cache link (#cache, #cache-status) in the footer. Each section
// collapses, remembering whether it is open.
export function mountLanding(registry) {
  const games = [...registry].sort((a, b) => sortTitle(a).localeCompare(sortTitle(b)));
  const cacheText = document.getElementById("cache-status");
  const showCache = (text) => { cacheText.textContent = text ? `(${text})` : ""; };
  cacheStatus().then(showCache);
  document.getElementById("cache").addEventListener("click", (event) => {
    event.preventDefault();
    cacheSite(showCache);
  });
  document.getElementById("theme").append(segmented("Theme", THEMES, loadTheme(), setTheme).node);

  for (const details of document.querySelectorAll("details.game-section")) {
    rememberOpen(details, `landing-${details.id}`);
  }
  const list = (id) => document.getElementById(id).querySelector(".game-list");
  const lists = { original: list("original"), other: list("other"), solitaire: list("solitaire"), sandbox: list("sandbox") };
  document.getElementById("sandbox").hidden = !games.some((entry) => entry.sandbox);
  const favoritesSection = document.getElementById("favorites");
  const favoritesList = favoritesSection.querySelector(".favorite-list");
  const favorites = loadFavorites();
  const href = (entry) => new URL(entry.path, SITE_ROOT).pathname;

  // Every star button of a game (its card's and its search row's), kept in step.
  const stars = new Map(games.map((entry) => [entry.id, []]));
  const starButton = (entry) => {
    const star = h("button", { class: "favorite", type: "button", onclick: () => toggle(entry) }, starIcon());
    showFavorite(star, entry, favorites.has(entry.id));
    stars.get(entry.id).push(star);
    return star;
  };

  const loadNear = whenNear();
  for (const entry of games) {
    const svg = svgEl("svg", { "aria-hidden": "true" });
    // The title's link covers the whole card (base.css), so the star button
    // can sit inside the card without nesting inside a link.
    lists[section(entry)].append(h("li", {},
      h("div", { class: "game-card" },
        svg,
        h("div", { class: "title-row" },
          h("h3", {}, h("a", { href: href(entry) }, entry.title)),
          starButton(entry)),
        h("div", { class: "byline" }, byline(entry)),
        h("p", {}, entry.blurb))));
    loadNear(svg, () => thumbnail(entry, svg).catch((err) => console.error(`thumbnail for ${entry.id}:`, err)));
  }

  // The starred games' titles, by title; hidden while there are none.
  const showFavorites = () => {
    const starred = games.filter((entry) => favorites.has(entry.id));
    favoritesList.replaceChildren(...starred.map((entry) =>
      h("li", {}, h("a", { href: href(entry) }, entry.title))));
    favoritesSection.hidden = starred.length === 0;
  };
  showFavorites();

  function toggle(entry) {
    const on = !favorites.has(entry.id);
    if (on) favorites.add(entry.id);
    else favorites.delete(entry.id);
    saveFavorites(favorites);
    for (const star of stars.get(entry.id)) showFavorite(star, entry, on);
    showFavorites();
  }

  mountSearch(games, href, starButton);
}

// ---- search ---------------------------------------------------------------
// The search button opens a dialog listing every game by title, with its
// star; typing filters the list by title, board, byline and section (only the
// title is shown), and Enter (or a click) opens the first (or clicked) game.
// "/" opens it too.

const SECTION_NAMES = { original: "Original", other: "Other", solitaire: "Solitaire and puzzle", sandbox: "Sandbox" };
// The landing-page section of a registry entry.
const section = (entry) => entry.sandbox ? "sandbox" : entry.solitaire ? "solitaire" : entry.other ? "other" : "original";
// The line under a card's title: the game's designer, or where it is
// traditional; blank for a sandbox.
const byline = (entry) =>
  entry.sandbox ? ""
  : entry.traditional ? `Traditional ${entry.traditional} game`
  : `by ${entry.by ?? (entry.other ? "unknown" : "Brian Svoboda")}`;

// Games sort by title, leaving out a leading "The".
const sortTitle = (entry) => entry.title.replace(/^The\s+/i, "");

function mountSearch(games, href, starButton) {
  const button = document.getElementById("search");
  const dialog = document.getElementById("search-dialog");
  const input = dialog.querySelector("input");
  const list = dialog.querySelector(".search-list");
  const empty = dialog.querySelector(".search-empty");
  button.append(searchIcon());

  // Lower case without accents, so "sako" finds "Ŝako".
  const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const rows = games.map((entry) => {
    const kind = SECTION_NAMES[section(entry)];
    const link = h("a", { href: href(entry) },
      h("span", { class: "search-title" }, entry.title));
    const node = h("li", {}, link, starButton(entry));
    return { node, link, text: plain(`${entry.title} ${entry.board} ${byline(entry)} ${kind}`) };
  });
  list.append(...rows.map((r) => r.node));

  const filter = () => {
    const words = plain(input.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const r of rows) {
      r.node.hidden = !words.every((w) => r.text.includes(w));
      if (!r.node.hidden) shown++;
    }
    empty.hidden = shown > 0;
  };
  input.addEventListener("input", filter);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const first = rows.find((r) => !r.node.hidden);
      if (first) first.link.click();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      rows.find((r) => !r.node.hidden)?.link.focus();
    }
  });
  // Arrow keys step between the shown games.
  list.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const shown = rows.filter((r) => !r.node.hidden);
    const i = shown.findIndex((r) => r.link === document.activeElement);
    if (i < 0) return;
    event.preventDefault();
    const next = shown[i + (event.key === "ArrowDown" ? 1 : -1)];
    (next ? next.link : input).focus();
  });

  const open = () => {
    input.value = "";
    filter();
    dialog.showModal();
    input.focus();
  };
  button.addEventListener("click", open);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || dialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    open();
  });
  // A click on the backdrop (outside the dialog's box) closes it.
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    if (!inside) dialog.close();
  });
  // Coming back to the page (e.g. Back from a game) shows it without the dialog.
  window.addEventListener("pageshow", () => { if (dialog.open) dialog.close(); });
}

function searchIcon() {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  svg.append(svgEl("circle", { cx: "10.5", cy: "10.5", r: "6.5" }), svgEl("path", { d: "M15.5 15.5L21 21" }));
  return svg;
}

// ---- favorites ------------------------------------------------------------
// Starred games, by id, saved for the whole site.

const FAVORITES_KEY = "abstract-games:favorites";

function loadFavorites() {
  try {
    const ids = JSON.parse(localStorage.getItem(FAVORITES_KEY));
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

function saveFavorites(favorites) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]));
  } catch {
    // Storage disabled: favorites last for this page only.
  }
}

function starIcon() {
  const svg = svgEl("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  svg.append(svgEl("path", { d: "M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" }));
  return svg;
}

function showFavorite(star, entry, on) {
  star.setAttribute("aria-pressed", String(on));
  star.setAttribute("aria-label", `Favorite ${entry.title}`);
  star.title = on ? "Unfavorite" : "Favorite";
}
