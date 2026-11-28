// Fill-the-board scoring games for two players, Black and White, as in
// Moorings and Harbor Lights. Pure: no DOM.
//
// Black moves first; a turn places one stone on an empty cell. The game ends
// when the board is full, and the higher score wins. The game supplies only
// its board and its scoring; this module adds the rest of the Game contract.
//
// Openings (the "opening" option):
//   komi: White adds a fractional komi, so there are no draws.
//   swap: no komi. Black's first turn places a black stone and then a white
//         one; then White may swap (pie rule, common/swap.js): the two stones
//         exchange colours, and Black moves next. White, the second player,
//         wins equal scores, so there are no draws.
//
//   export default fillScoringGame({
//     id, title, url, players, createBoard, ...display hooks,
//     options,            // the game's own (e.g. board size); opening and komi follow
//     scores(board, cells, groupPoints),  // -> [_, black, white] without komi;
//                         //   fills groupPoints[id] (if given) with each stone's label
//     komis, defaultKomi, defaultOpening,
//   });
//
// The state is { board, cells, turn, empty, pie, komi, winner }: cells holds
// player numbers (0 empty), and pie is true with the swap opening.

import { shuffle } from "./rng.js";
import { withSwap, swapStones } from "./swap.js";

const BLACK = 1, WHITE = 2;

export const OPENINGS = [{ value: "swap", label: "Two-stone swap" }, { value: "komi", label: "Komi" }];

export function fillScoringGame({ scores, komis, defaultKomi, defaultOpening, options = {}, ...game }) {
  const { players } = game;
  const name = (p) => players[p].name;
  const placed = (s) => s.board.size - s.empty;

  const totals = (s) => {
    const t = scores(s.board, s.cells);
    return { [BLACK]: t[BLACK], [WHITE]: t[WHITE] + s.komi };
  };

  function apply(s, move) {
    // With the swap opening, Black's first turn places a black stone and
    // then a white one.
    const first = s.pie && placed(s) === 0;
    s.cells[move[0]] = s.pie && placed(s) === 1 ? WHITE : s.turn;
    s.empty--;
    if (!first) s.turn = 3 - s.turn;
    if (!s.empty) {
      // White wins ties, which only the swap opening (no komi) allows.
      const t = totals(s);
      s.winner = t[BLACK] > t[WHITE] ? BLACK : WHITE;
    }
    return null;
  }

  const base = {
    ...game,
    options: {
      ...options,
      opening: { label: "Opening", choices: OPENINGS, default: defaultOpening },
      komi: { label: "Komi", choices: komis, default: defaultKomi, testDefault: true, inactive: (o) => o.opening !== "komi" },
    },

    initialState(board, { opening, komi }) {
      const pie = opening === "swap";
      return { board, cells: new Uint8Array(board.size), turn: BLACK, empty: board.size, pie, komi: pie ? 0 : komi, winner: null };
    },
    clone(s) {
      return { ...s, cells: s.cells.slice() };
    },
    toMove(s) {
      return s.turn;
    },
    legalMoves(s) {
      if (!s.empty) return [];
      const out = [];
      for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) out.push([id]);
      return out;
    },
    applyMove: apply,
    outcome(s) {
      return s.empty ? null : { winner: s.winner };
    },
    // The swap: the opening stones exchange colours, and Black moves next.
    swapColours: swapStones,

    // Fill the rest of the board at random, alternating from the player to move.
    playout(s, rng) {
      const empties = [];
      for (let id = 0; id < s.cells.length; id++) if (!s.cells[id]) empties.push(id);
      shuffle(empties, rng);
      for (const id of empties) apply(s, [id]);
      return s.winner;
    },

    piecesOf(s) {
      const points = new Int16Array(s.cells.length);
      scores(s.board, s.cells, points);
      const out = [];
      for (let id = 0; id < s.cells.length; id++) {
        if (s.cells[id]) out.push({ id, player: s.cells[id], label: String(points[id]) });
      }
      return out;
    },

    turnHint(s) {
      if (!s.empty) return "";
      if (s.pie && placed(s) < 2) {
        return `${name(BLACK)}: place a ${name(placed(s) ? WHITE : BLACK).toLowerCase()} stone on an empty cell.`;
      }
      return `${name(s.turn)}: place a stone on an empty cell.`;
    },
    scoreSummary(s, player) {
      const t = totals(s);
      const komi = player === WHITE && s.komi ? `, including ${s.komi} komi` : "";
      return { main: t[player], sub: name(player), title: `${name(player)}'s points${komi}` };
    },
    outcomeLines(s) {
      const t = scores(s.board, s.cells);
      const [b, w] = [name(BLACK), name(WHITE)];
      if (!s.komi) return [`${b} ${t[BLACK]}, ${w} ${t[WHITE]}${t[BLACK] === t[WHITE] ? ` (${w} wins ties)` : ""}.`];
      return [`${b} ${t[BLACK]}, ${w} ${t[WHITE] + s.komi} (${t[WHITE]} + ${s.komi} komi).`];
    },
  };

  // The swap is offered only with the swap opening, at White's first turn.
  const out = withSwap(base, { offer: (s) => s.pie && s.turn === WHITE && placed(s) === 2 });
  // The swap hint for an opening of one stone of each colour.
  out.turnHint = (s) => out.swapOffered(s)
    ? `${name(WHITE)}: place a stone on an empty cell. Or swap: the two stones exchange colors, and ${name(BLACK)} moves next.`
    : base.turnHint(s);
  return out;
}
