// Landing pages: the site's index (index.html, the registry's `games`) and
// the index of other, non-original games (other/index.html, `otherGames`).
// mountLanding() fills in a card per game, each with a thumbnail and a
// favorite star (starred games come first), plus the Theme control and the
// Cache link of the footer.

import { createRenderer } from "./render.js";
import { newGame, piecesOf } from "./engine.js";
import { seededRng } from "./rng.js";
import { segmented } from "./ui/setup.js";
import { THEMES, loadTheme, setTheme } from "./theme.js";
import { h, svgEl } from "./ui/dom.js";
import { cacheSite, cacheStatus } from "./offline.js";

// Registry paths are relative to the site root, the parent of common/.
const SITE_ROOT = new URL("../", import.meta.url);

// A thumbnail of a game: its default board after a few seeded random moves,
// drawn with the same renderer the game page uses.
// A solitaire game draws its own (its module's thumbnail(svg)).
async function thumbnail(entry, svg) {
  const module = await import(new URL(entry.module, SITE_ROOT).href);
  if (entry.solitaire) return module.thumbnail(svg);
  const game = module.default;
  const state = newGame(game);
  const rng = seededRng(7);
  const plies = Math.round(state.board.size * (entry.thumbnailPlies ?? 1 / 4));
  for (let i = 0; i < plies && !game.outcome(state); i++) {
    const moves = game.legalMoves(state);
    game.applyMove(state, moves[Math.floor(rng() * moves.length)]);
  }
  const scheme = game.colorSchemes && Object.values(game.colorSchemes)[0];
  const renderer = createRenderer(svg);
  // Optional decor is off by default, so the thumbnail leaves it out.
  const decor = (game.boardDecor ? game.boardDecor(state.board, scheme) : []).filter((d) => !d.optional);
  renderer.setBoard(state.board, scheme && scheme.cellFill, decor);
  // Markers that are part of the position (not the last move's) are drawn too.
  const markers = game.positionMarkers ? game.positionMarkers(state) : [];
  // Piece labels start hidden on the game page for some games; so here.
  const pieces = piecesOf(game, state);
  const shown = game.pieceLabelsDefault === "off" ? pieces.map(({ label, ...p }) => p) : pieces;
  renderer.draw({ pieces: shown, players: game.players, markers });
}

// Fill a landing page: cards for `games` in #games, the Theme control in
// #theme and the Cache link (#cache, #cache-status) in the footer.
export function mountLanding(games) {
  const cacheText = document.getElementById("cache-status");
  const showCache = (text) => { cacheText.textContent = text ? `(${text})` : ""; };
  cacheStatus().then(showCache);
  document.getElementById("cache").addEventListener("click", (event) => {
    event.preventDefault();
    cacheSite(showCache);
  });
  document.getElementById("theme").append(segmented("Theme", THEMES, loadTheme(), setTheme).node);

  const list = document.getElementById("games");
  const favorites = loadFavorites();
  const items = games.map((entry) => {
    const svg = svgEl("svg", { "aria-hidden": "true" });
    const star = h("button", { class: "favorite", type: "button", onclick: () => toggle(entry.id, star) },
      starIcon());
    showFavorite(star, entry, favorites.has(entry.id));
    // The title's link covers the whole card (base.css), so the star button
    // can sit inside the card without nesting inside a link.
    const li = h("li", {},
      h("div", { class: "game-card" },
        svg,
        h("div", { class: "title-row" },
          h("h2", {}, h("a", { href: new URL(entry.path, SITE_ROOT).pathname }, entry.title)),
          star),
        h("div", { class: "board-kind" }, entry.board),
        h("p", {}, entry.blurb)));
    thumbnail(entry, svg).catch((err) => console.error(`thumbnail for ${entry.id}:`, err));
    return { entry, li };
  });

  // Favorites first, each group in registry order.
  const order = () => [
    ...items.filter((it) => favorites.has(it.entry.id)),
    ...items.filter((it) => !favorites.has(it.entry.id)),
  ].map((it) => it.li);
  list.append(...order());

  function toggle(id, star) {
    const on = !favorites.has(id);
    if (on) favorites.add(id);
    else favorites.delete(id);
    saveFavorites(favorites);
    showFavorite(star, items.find((it) => it.entry.id === id).entry, on);
    reorder(list, order());
    star.focus();
  }
}

// ---- favorites ------------------------------------------------------------
// Starred games, by id, saved for the whole site: one list serves both
// landing pages, since game ids are unique across them.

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

// Put the list's items in `order`, sliding each from its old place (FLIP).
function reorder(list, order) {
  const before = new Map(order.map((li) => [li, li.getBoundingClientRect()]));
  list.append(...order);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const li of order) {
    const was = before.get(li);
    const now = li.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (dx || dy) {
      li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 280, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" });
    }
  }
}
