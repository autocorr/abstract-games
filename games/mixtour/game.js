// Mixtour: Dieter Stein's 2011 stacking game, as spielstein.com gives it
// (the Gerhards edition, 2013). Pure: no DOM.
//
// A 5x5 board, empty at the start; White moves first. On your turn, either
// enter a piece of your own color on an empty square from your reserve, or
// move a stack: take any number of pieces off the top of any stack, of
// either color, and put them on top of another stack exactly as many
// squares away, orthogonally or diagonally, as that stack is high, with
// only empty squares between. You may not move the same pieces straight
// back where the opponent's last move took them from. A stack of five or
// more is removed at once, its pieces going back to their owners'
// reserves, and the player whose piece was on top scores a point; the
// first to the points agreed (one by default) wins. With no move at all
// you pass, and two passes in a row draw. Each player has 20 pieces, or
// any number in the Ouvert variant. The rules allow a draw by agreement
// when single pieces chase each other in a loop; here the game is drawn
// when the same position comes up a third time with the same player to
// move.
//
// Moves are cell lists: [square] enters a piece; [from, ..., from, to],
// with `from` once per piece taken, moves that many pieces. On the board,
// a tap on a stack takes its top piece, each further tap one more, and a
// tap on the target stack puts them there.

import { squareBoard } from "../../common/board/square.js";
import { extendView } from "../../common/board/graph.js";
import { cachedBoards } from "../../common/engine.js";
import { stackImage, STACK_H } from "../../common/pieces/slabs.js";
import { BLACK_PLAYER, WHITE_PLAYER } from "../../common/players.js";

const WHITE = 1, BLACK = 2;
const N = 5, SIZE = N * N;
const SCORE_HEIGHT = 5;
const PIECES = 20;

const PLAYERS = { [WHITE]: WHITE_PLAYER, [BLACK]: BLACK_PLAYER };
const other = (p) => 3 - p;

// Tak's parchment board, and terracotta with the dark theme; `carry`
// outlines the pieces being moved.
const colorSchemes = {
  parchment: { name: "Parchment", cellFill: () => "#f1ebcf", carry: "#e0a800", dark: { cellFill: () => "#7a5848" } },
};

// RAYS[id][d]: the squares out from id in each of the eight directions.
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const RAYS = Array.from({ length: SIZE }, (_, id) => DIRS.map(([dc, dr]) => {
  const out = [];
  for (let c = (id % N) + dc, r = Math.floor(id / N) + dr; c >= 0 && c < N && r >= 0 && r < N; c += dc, r += dr) {
    out.push(r * N + c);
  }
  return out;
}));

// A stack is a string of player digits, bottom to top; "" is an empty square.
const topOf = (st) => Number(st[st.length - 1]);

// The squares a stack on `to` can be reached from: those exactly its
// height away in a straight line, holding a stack, with only empty squares
// between.
function sourcesOf(stacks, to) {
  const h = stacks[to].length, out = [];
  for (const ray of RAYS[to]) {
    if (ray.length < h || stacks[ray[h - 1]] === "") continue;
    let clear = true;
    for (let i = 0; i < h - 1 && clear; i++) clear = stacks[ray[i]] === "";
    if (clear) out.push(ray[h - 1]);
  }
  return out;
}

// Whether taking k pieces from `from` to `to` is the opponent's last move
// taken back.
const takesBack = (last, from, to, k) => last !== null && last.from === to && last.to === from && last.k === k;

// Every move, built once and shared, so that the search's lists of moves
// hold only references. A stack on the board is at most four high.
const ENTER = Array.from({ length: SIZE }, (_, id) => Object.freeze([id]));
const MOVES = Array.from({ length: SIZE * SIZE * (SCORE_HEIGHT - 1) }, (_, i) => {
  const k = (i % (SCORE_HEIGHT - 1)) + 1, to = Math.floor(i / (SCORE_HEIGHT - 1)) % SIZE;
  const from = Math.floor(i / ((SCORE_HEIGHT - 1) * SIZE));
  return Object.freeze([...Array(k).fill(from), to]);
});
const pieceMove = (from, to, k) => MOVES[(from * SIZE + to) * (SCORE_HEIGHT - 1) + k - 1];

function generateMoves(s) {
  const out = [];
  if (s.reserve[s.turn] > 0) {
    for (let id = 0; id < SIZE; id++) if (s.stacks[id] === "") out.push(ENTER[id]);
  }
  for (let to = 0; to < SIZE; to++) {
    if (s.stacks[to] === "") continue;
    for (const from of sourcesOf(s.stacks, to)) {
      for (let k = 1; k <= s.stacks[from].length; k++) {
        if (!takesBack(s.last, from, to, k)) out.push(pieceMove(from, to, k));
      }
    }
  }
  return out.length ? out : ["pass"];
}

const positionKey = (s) => s.stacks.join(",") + s.turn;

// Plays a move; returns { scored, owner } for a stack of five or more
// removed (owner: whose piece was on top).
function play(s, move) {
  const p = s.turn;
  let info = { scored: false, owner: 0 };
  s.marked = [];
  s.scoredAt = -1;
  if (move === "pass") {
    s.passes++;
    s.last = null;
  } else if (move.length === 1) {
    s.stacks[move[0]] = String(p);
    s.marked = [move[0]];
    s.reserve[p]--;
    s.passes = 0;
    s.last = null;
    s.history = [];
  } else {
    const from = move[0], k = move.length - 1, to = move[k];
    const st = s.stacks[from];
    s.stacks[to] += st.slice(st.length - k);
    s.stacks[from] = st.slice(0, st.length - k);
    s.passes = 0;
    s.last = { from, to, k };
    s.marked = [from, to];
    const tall = s.stacks[to];
    if (tall.length >= SCORE_HEIGHT) {
      const owner = topOf(tall);
      for (const c of tall) s.reserve[Number(c)]++;
      s.stacks[to] = "";
      s.scoredAt = to;
      s.score[owner]++;
      s.history = [];
      info = { scored: true, owner };
      if (s.score[owner] >= s.target) { s.winner = owner; s.reason = "points"; }
    }
  }
  s.turn = other(p);
  s.moves = [];
  if (s.winner !== null) return info;
  if (s.passes >= 2) { s.winner = 0; s.reason = "passes"; return info; }
  const key = positionKey(s);
  s.history.push(key);
  if (s.history.filter((x) => x === key).length >= 3) { s.winner = 0; s.reason = "repeated"; return info; }
  s.moves = generateMoves(s);
  return info;
}

// A scoring move's value to the mover: +1 if their piece ends on top, -1 if
// the opponent's does, 0 for no score.
function scoreFor(s, move) {
  if (move === "pass" || move.length === 1) return 0;
  const k = move.length - 1, to = move[k];
  if (s.stacks[to].length + k < SCORE_HEIGHT) return 0;
  return topOf(s.stacks[move[0]]) === s.turn ? 1 : -1;
}

// Stacks drawn as Tak draws them: square slabs seen from a low angle,
// listed from the back row forward so that nearer stacks overlap those
// behind, each a cell wide and STACK_H tall, labelled with its height.
// `carried`: { id, pieces, halo }, pieces lifted off the stack on id.
function stackPieces(stacks, carried = null) {
  const out = [];
  for (let r = N - 1; r >= 0; r--) {
    for (let c = 0; c < N; c++) {
      const id = r * N + c, st = stacks[id];
      if (st !== "") {
        const piece = { id, player: topOf(st), image: stackImage(st, "flat"), imageSize: [1, STACK_H] };
        if (st.length > 1) piece.label = String(st.length);
        out.push(piece);
      }
      if (carried && carried.id === id) {
        const lift = 40 + st.length * 12;
        out.push({
          id, player: topOf(carried.pieces), imageSize: [1, STACK_H],
          image: stackImage(carried.pieces, "flat", { lift, halo: carried.halo }),
        });
      }
    }
  }
  return out;
}

const SCORED = "#c0392b";   // a ring where a stack scored, in Tak's road red

const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;
const name = (s, id) => s.board.cells[id].tags.name;

const game = {
  id: "mixtour",
  title: "Mixtour",
  url: import.meta.url,
  players: PLAYERS,
  options: {
    target: { label: "Points to win", choices: [1, 2, 3], default: 1 },
    supply: {
      label: "Pieces",
      choices: [{ value: "20", label: "20 each" }, { value: "ouvert", label: "Unlimited" }],
      default: "20",
    },
  },
  colorSchemes,
  schemesInText: true,
  repeatCells: true,
  moveLabels: { pass: "Pass" },

  pieceLabels: "Stack heights",

  // Room above the board for the stacks of its far row.
  createBoard: cachedBoards(() => "5", () => extendView(squareBoard({ cols: N }), [[-0.5, -1.1]])),

  initialState(board, opts) {
    const pieces = opts.supply === "ouvert" ? Infinity : PIECES;
    const s = {
      board,
      stacks: Array(SIZE).fill(""),
      reserve: [0, pieces, pieces],
      score: [0, 0, 0],
      target: opts.target,
      turn: WHITE,
      passes: 0,
      last: null,     // the last stack move: { from, to, k }, else null
      marked: [],     // the last move's squares
      scoredAt: -1,   // the square of a stack it removed
      history: [],    // position keys since the last entry or score
      moves: [],
      winner: null,   // null while on, 0 drawn, else the winner
      reason: null,   // "points", "passes" or "repeated"
    };
    s.history.push(positionKey(s));
    s.moves = generateMoves(s);
    return s;
  },

  clone(s) {
    return { ...s, stacks: s.stacks.slice(), marked: s.marked.slice(), reserve: s.reserve.slice(), score: s.score.slice(), history: s.history.slice() };
  },

  toMove: (s) => s.turn,
  legalMoves: (s) => s.moves,
  applyMove: play,
  outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

  // Random play, except that a move scoring for the mover is always taken
  // and one scoring for the opponent never is (when there is another).
  playout(s, rng) {
    for (let ply = 0; s.winner === null && ply < 400; ply++) {
      const moves = s.moves;
      let pick = null;
      const safe = [];
      for (const m of moves) {
        const v = scoreFor(s, m);
        if (v > 0) { pick = m; break; }
        if (v === 0) safe.push(m);
      }
      if (!pick) {
        const pool = safe.length ? safe : moves;
        pick = pool[Math.floor(rng() * pool.length)];
      }
      play(s, pick);
    }
    return s.winner === null ? 0 : s.winner;
  },

  // "c3" enters a piece; "b2–d4" moves one, "b2–d4 (3)" three. A score
  // adds who scored.
  moveText(s, move, info, scheme) {
    if (move === "pass") return "Pass";
    if (move.length === 1) return name(s, move[0]);
    const k = move.length - 1;
    let text = `${name(s, move[0])}–${name(s, move[k])}`;
    if (k > 1) text += ` (${k})`;
    const owner = info ? (info.scored ? info.owner : 0) : (scoreFor(s, move) ? topOf(s.stacks[move[0]]) : 0);
    if (owner) text += `, ${PLAYERS[owner].name} scores`;
    return text;
  },

  piecesOf(s) {
    return stackPieces(s.stacks);
  },

  // A stack move in progress: the pieces taken float, outlined, over what
  // is left of their stack (drawn in its place in the order, so that nearer
  // stacks still overlap them).
  selectionPieces(s, selection, style, scheme) {
    const from = selection[0];
    if (from === undefined || s.stacks[from] === "" || selection.some((id) => id !== from)) return null;
    const st = s.stacks[from], k = selection.length;
    const stacks = s.stacks.slice();
    stacks[from] = st.slice(0, st.length - k);
    return stackPieces(stacks, { id: from, pieces: st.slice(st.length - k), halo: (scheme || colorSchemes.parchment).carry });
  },

  // The last move's squares tinted, and a ring where a stack scored.
  markers(s) {
    const out = s.marked.map((id) => ({ id, kind: "tint" }));
    if (s.scoredAt >= 0) out.push({ id: s.scoredAt, kind: "ring", color: SCORED, size: 0.6 });
    return out;
  },

  turnHint(s) {
    if (s.moves[0] === "pass") return `${PLAYERS[s.turn].name} cannot move and must pass.`;
    return `${PLAYERS[s.turn].name} to move.`;
  },

  scoreSummary(s, player) {
    const r = s.reserve[player];
    return {
      main: String(s.score[player]),
      sub: r === Infinity ? "unlimited pieces" : `${plural(r, "piece")} in reserve`,
      title: `Points (${s.target} to win)`,
    };
  },

  outcomeLines(s) {
    switch (s.reason) {
      case "points": return [`${PLAYERS[s.winner].name} scored ${plural(s.score[s.winner], "point")}.`];
      case "passes": return ["Neither player could move."];
      case "repeated": return ["The same position came up a third time."];
    }
    return [];
  },
};

export default game;

// For tests.
export const internals = { WHITE, BLACK, positionKey, sourcesOf, generateMoves };
