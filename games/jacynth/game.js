// Jacynth, by P.D. Magnus, for two players: the rules as a Game (see
// ARCHITECTURE.md), with a page of its own (page.js), since hands are hidden.
//
// A turn is up to three plies: "play:<card>:<cell>", then [cell] to put a
// token there or "pass" (skipped when no token can be placed), then the
// chance ply "draw:<card>" (skipped once the deck is empty). The opening deal
// is chance plies too: the starting cards of the city, then the hands by
// turns. Cards are indices in DECK.
//
// The booklet leaves open whether a card can hold two tokens; here it can't.

import { squareBoard } from "../../common/board/square.js";
import { CHANCE } from "../../common/engine.js";
import { DECK } from "../../common/decktet/deck.js";
import { chooseMove } from "./ai.js";
import { CELLS, SIZE, districts, mayClaim, openCells } from "./city.js";

export { thumbnail } from "./thumbnail.js";

export const TOKENS = 4;
export const HAND = 3;

// The starting cards: for each row from the top, the column of its card.
const STARTS = {
  razeway: [0, 1, 2, 3, 4, 5],
  towers: [null, [1, 4], null, null, [1, 4], null],
  oldcity: [2, 4, 0, 5, 1, 3],
};
const startCells = (start) => STARTS[start].flatMap((cols, i) =>
  (cols === null ? [] : [cols].flat().map((col) => (SIZE - 1 - i) * SIZE + col)));

const board = squareBoard({ cols: SIZE });
const other = (p) => 3 - p;

const claimable = (s) => {
  if (!s.left[s.turn]) return [];
  const d = districts(s.cards, s.tokens);
  return Array.from({ length: CELLS }, (_, c) => c).filter((c) => mayClaim(s.cards, s.tokens, d, c, s.turn));
};

// The turn goes on after a token or none: a draw, the next turn or the end.
function endTurn(s) {
  s.fresh = -1;
  if (s.deck.length) {
    s.phase = "draw";
    return;
  }
  s.turn = other(s.turn);
  s.phase = s.hands[s.turn].length ? "play" : "over";
}

const isDeal = (s) => s.phase === "deal";

// "play:12:30" -> { card: 12, cell: 30 }.
export function parsePlay(move) {
  const [, card, cell] = move.split(":");
  return { card: Number(card), cell: Number(cell) };
}

export default {
  id: "jacynth",
  title: "Jacynth",
  url: import.meta.url,
  players: {
    1: { name: "Violet", fill: "#7440c8", mark: "#ffffff" },
    2: { name: "Red", fill: "#d9303e", mark: "#ffffff" },
  },
  options: {
    start: {
      label: "Start",
      choices: [{ value: "razeway", label: "Razeway" }, { value: "towers", label: "Towers" }, { value: "oldcity", label: "Old City" }],
      default: "razeway",
    },
  },

  // How the page draws the cards; "minimal" leaves out the art.
  pieceStyles: { art: { name: "Art" }, minimal: { name: "Minimal" } },
  pieceStylesLabel: "Cards",

  createBoard: () => board,

  initialState(b, opts) {
    return {
      board: b,
      cards: new Int8Array(CELLS).fill(-1),
      tokens: new Int8Array(CELLS),
      left: [0, TOKENS, TOKENS],
      hands: [[], [], []],
      deck: DECK.map((_, i) => i),   // the cards not yet dealt, in no order
      toDeal: startCells(opts.start),
      turn: 1,
      phase: "deal",                 // "deal", "play", "token", "draw" or "over"
      fresh: -1,                     // in "token": the cell just played to
    };
  },

  clone: (s) => ({
    ...s, cards: s.cards.slice(), tokens: s.tokens.slice(), left: s.left.slice(),
    hands: s.hands.map((h) => h.slice()), deck: s.deck.slice(), toDeal: s.toDeal.slice(),
  }),

  toMove: (s) => (s.phase === "deal" || s.phase === "draw" ? CHANCE : s.turn),
  currentPlayer: (s) => (isDeal(s) ? null : s.turn),

  chances: (s) => s.deck.map((card) => ({ move: `draw:${card}`, p: 1 / s.deck.length })),

  legalMoves(s) {
    if (s.phase === "over") return [];
    if (s.phase === "token") return [...claimable(s).map((c) => [c]), "pass"];
    if (s.phase === "play") {
      const open = openCells(s.cards);
      return s.hands[s.turn].flatMap((card) => open.map((c) => `play:${card}:${c}`));
    }
    return s.deck.map((card) => `draw:${card}`);
  },

  applyMove(s, move) {
    if (s.phase === "token") {
      if (move !== "pass") {
        s.tokens[move[0]] = s.turn;
        s.left[s.turn]--;
      }
      endTurn(s);
      return { cell: move === "pass" ? null : move[0] };
    }
    if (s.phase === "play") {
      const { card, cell } = parsePlay(move);
      s.cards[cell] = card;
      s.hands[s.turn] = s.hands[s.turn].filter((c) => c !== card);
      s.phase = "token";
      s.fresh = cell;
      if (!claimable(s).length) endTurn(s);
      return { card, cell };
    }
    const card = Number(move.split(":")[1]);
    s.deck = s.deck.filter((c) => c !== card);
    if (s.phase === "deal") {
      if (s.toDeal.length) s.cards[s.toDeal.shift()] = card;
      else s.hands[s.hands[1].length > s.hands[2].length ? 2 : 1].push(card);
      if (s.hands[2].length === HAND) s.phase = "play";
      return { card };
    }
    s.hands[s.turn].push(card);
    s.turn = other(s.turn);
    s.phase = "play";
    return { card };
  },

  outcome(s) {
    if (s.phase !== "over") return null;
    const { scores } = districts(s.cards, s.tokens);
    return { winner: scores[1] === scores[2] ? 0 : scores[1] > scores[2] ? 1 : 2 };
  },

  // Each card is played once, so its name says enough. Draws stay out of the
  // log: they are the drawing player's secret.
  moveText(before, move) {
    if (before.phase === "token") {
      return move === "pass" ? "" : `token on ${DECK[before.cards[move[0]]].name}`;
    }
    if (before.phase !== "play") return "";
    return DECK[parsePlay(move).card].name;
  },
  moveLabels: { pass: "No token" },

  piecesOf: (s) => Array.from(s.tokens).flatMap((player, id) => (player ? [{ id, player }] : [])),
  scoreSummary: (s, p) => ({ main: districts(s.cards, s.tokens).scores[p] }),

  // The AI's own search, which looks only at what the player to move can see.
  aiMove: chooseMove,
};
