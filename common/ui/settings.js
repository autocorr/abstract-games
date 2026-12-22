// What a game page remembers: the Setup settings, saved per game in
// localStorage, and the position on show, kept in the URL hash so it can be
// reloaded or shared.

import { AI_TIMES } from "./setup.js";
import { resolveOptions, moveKey, parseMoveKey } from "../engine.js";
import { readStored, writeStored } from "./dom.js";

const DEFAULT_AI_TIME = "1";

const storageKey = (game) => `abstract-games:${game.id}`;
const defaultPlayers = (game) => game.defaultPlayers || { 1: "human", 2: "ai" };
const playerIds = (game) => Object.keys(game.players).map(Number);

// The saved settings for `game`, with anything missing or no longer valid
// replaced by its default: { players: { [player]: "human" | "ai" }, aiTime,
// options, scheme, labels: "on" | "off" (piece labels, see pieceLabels; on
// unless game.pieceLabelsDefault says "off"),
// pieceStyle (a key of game.pieceStyles), decor: "on" | "off" (optional board
// decor, see optionalDecor; off by default), confirm: "on" | "off" (Confirm
// moves, see placementAid; off by default), aid: "on" | "off" (marker aid,
// see markerAid; off unless game.markerAidDefault says "on") }.
export function loadSettings(game) {
  const stored = readStored(storageKey(game));
  return {
    players: { ...defaultPlayers(game), ...(stored.players || {}) },
    aiTime: AI_TIMES.includes(stored.aiTime) ? stored.aiTime : DEFAULT_AI_TIME,
    options: resolveOptions(game, stored.options),
    scheme: game.colorSchemes && stored.scheme in game.colorSchemes
      ? stored.scheme
      : Object.keys(game.colorSchemes || {})[0],
    labels: stored.labels === "on" || stored.labels === "off" ? stored.labels : game.pieceLabelsDefault || "on",
    decor: stored.decor === "on" ? "on" : "off",
    confirm: stored.confirm === "on" ? "on" : "off",
    aid: stored.aid === "on" || stored.aid === "off" ? stored.aid : game.markerAidDefault || "off",
    pieceStyle: game.pieceStyles && stored.pieceStyle in game.pieceStyles
      ? stored.pieceStyle
      : Object.keys(game.pieceStyles || {})[0],
  };
}

export const saveSettings = (game, settings) => writeStored(storageKey(game), settings);

// Who plays each side, in a link: one letter per player in game.players
// order, "h" (human) or "a" (AI), e.g. "hh" for two people playing by
// sharing links. Null when the players are the game's default ones.
export function encodePlayers(game, players) {
  const ids = playerIds(game);
  if (ids.every((p) => (players[p] === "ai") === (defaultPlayers(game)[p] === "ai"))) return null;
  return ids.map((p) => (players[p] === "ai" ? "a" : "h")).join("");
}

// The players a link names, or null when it names none (or garbles them).
export function decodePlayers(game, code) {
  const ids = playerIds(game);
  if (!code || code.length !== ids.length || /[^ah]/.test(code)) return null;
  return Object.fromEntries(ids.map((p, i) => [p, code[i] === "a" ? "ai" : "human"]));
}

// URL hash: "#size=48&players=hh&moves=17.23-31.pass&at=2". Option keys come
// from game.options. Returns { options, players, moves, at }, or null
// without a move list; players is null unless the link names them.
export function readHash(game) {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has("moves")) return null;
  const options = {};
  for (const key of Object.keys(game.options || {})) if (params.has(key)) options[key] = params.get(key);
  const raw = params.get("moves");
  const moves = raw ? raw.split(".").map(parseMoveKey) : [];
  const at = params.has("at") ? Number(params.get("at")) : moves.length;
  return { options, players: decodePlayers(game, params.get("players")), moves, at };
}

// The hash for a position: the options, the players when not the default
// ones (see encodePlayers), the whole line, and `at` when the cursor is
// before its end. Without a cursor the link opens at the end of the line.
export function hashFor(game, { options, players, moves, cursor = moves.length }) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(options)) params.set(k, v);
  const code = encodePlayers(game, players);
  if (code) params.set("players", code);
  params.set("moves", moves.map(moveKey).join("."));
  if (cursor < moves.length) params.set("at", cursor);
  return "#" + params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
}

// The full line goes in the hash; `at` marks the position on show while
// reviewing, so a reload or a shared link opens there with the line intact.
// A new game with the default players has no hash.
export function writeHash(game, options, players, { moves, cursor }) {
  if (!moves.length && !encodePlayers(game, players)) {
    history.replaceState(null, "", location.pathname + location.search);
    return;
  }
  history.replaceState(null, "", hashFor(game, { options, players, moves, cursor }));
}
