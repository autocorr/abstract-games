// Landing pages: the site's index (index.html, the registry's `games`) and
// the index of other, non-original games (other/index.html, `otherGames`).
// mountLanding() fills in a card per game, each with a thumbnail, plus the
// Theme control and the Cache link of the footer.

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
  for (const entry of games) {
    const svg = svgEl("svg", { "aria-hidden": "true" });
    list.append(h("li", {},
      h("a", { class: "game-card", href: new URL(entry.path, SITE_ROOT).pathname },
        svg,
        h("h2", {}, entry.title),
        h("div", { class: "board-kind" }, entry.board),
        h("p", {}, entry.blurb))));
    thumbnail(entry, svg).catch((err) => console.error(`thumbnail for ${entry.id}:`, err));
  }
}
