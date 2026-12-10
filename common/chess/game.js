// chessGame(variant): a whole Game (see ARCHITECTURE.md) for a chess-like
// variant, from its rules spec (rules.js) and a few hooks. Pure: no DOM.
//
// A turn is the mover's move [from, to] and, when a pawn reaches its last
// rank, a further choice ("promote:Q"). A variant may add chance plies:
// `setup` plies before the game (they belong to no player) and a `draw` ply
// before every move (Liquefaction's marble).
//
// Variant fields (besides the usual id, title, url, options, ...):
//   board(opts)          -> a square.js board (default: 8x8 chessboard with
//                           the Lichess look; see square.js)
//   boardKey(opts)       -> the options that shape the board and rules
//   rules(opts)          -> rules spec (see rules.js)
//   setup(opts)          -> White's ranks from rank 1, as type keys (see
//                           setupCells); Black mirrors them
//   init(s, opts)        add variant state to the starting position
//   clone(copy)          deepen the copy of variant state (copy is shallow)
//   setupPly:            { chances(s), apply(s, move), done(s) }
//   drawPly:             { chances(s), apply(s, move), done(s), skip(s) }:
//                           chance plies before every move, until done(s)
//                           (default: one ply); none on a turn where skip(s)
//   allow(s, move, ctx)  rules out moves (see rules.js legalMoves)
//   moves(s, player)     -> the mover's legal moves, replacing rules.js
//                           legalMoves (for movement the compiled rays
//                           can't describe); inCheck(s, player), play(s,
//                           move) and notation(s, move, legal) likewise
//                           replace rules.js's inCheck, playMove and
//                           notation
//   anyMove(s, player)   -> whether the mover has a legal move, more cheaply
//                           than moves(s, player): a turn then starts by
//                           asking only this, and lists the moves when they
//                           are first wanted (searches score most positions
//                           without them)
//   again(s)             -> true when the mover moves again before the turn
//                           ends (Marseillais Chess's second move): asked
//                           after each move (and its promotion); may edit
//                           the position (e.g. clear s.ep). If the mover
//                           has no legal move, the turn ends anyway.
//   afterMove(s, landing) after a turn's last ply, before the next turn;
//                           may return { winner, reason } to end the game
//   noMoves(s)           -> { winner, reason } when the mover has no move;
//                           default: checkmate loses, stalemate per spec
//                           (spec.stalemate: "draw" (default) or "loss")
//   markers(s)           extra markers, after the last move and check
//   positionMarkers(s)   markers that are part of the position (e.g.
//                           Aperture's portals): drawn after markers(s),
//                           and on the landing-page thumbnail too
//   lastMove             how the last move's squares are marked: "tint"
//                           (default, Lichess's green) or "outline"
//   fiftyMoves           plies without capture or pawn move that draw
//                           (default 100; 0: never)
//   repetition           occurrences of a position that draw (3: the
//                           threefold rule; default 0: never). A position is
//                           the pieces, the player to move, castling rights,
//                           the en passant square if a pawn of the mover's
//                           could capture there, and hands with drops.
//   reasons              { reason: (loserName, s) => line } outcome lines
//   alphaBeta            { evaluate(s, player), key(s) } or true: the AI
//                           searches by alpha-beta (common/ai/alphabeta.js)
//                           instead of MCTS. evaluate adds a variant's terms to
//                           the chess evaluation (see chessEvaluation), key
//                           names variant state the position key lacks.
//                           Only for games without chance plies after setup.
//
// The returned game can be spread and its methods overridden; the methods
// call each other directly, not through `this`. Besides the contract it has
// refresh(s), which starts the mover's turn on a position edited by hand.
//
// With drops in the rules spec, positions carry hands (see rules.js) and
// the game has hands(s) for the shell's hand panels: Black's above the
// board, White's below, as Lichess shows them.

import { squareBoard } from "../board/square.js";
import { CHANCE, pickWeighted, cachedBoards } from "../engine.js";
import {
  WHITE, BLACK, other, attachRules, setupCells, findRoyals, legalMoves, playMove, promotePending, inCheck as rulesInCheck,
  notation, material, ownerOf, typeOf, emptyHand, dropSlot, handCount, isDrop, isEnPassant,
} from "./rules.js";

export const PLAYERS = {
  1: { name: "White", fill: "#f2f2f0", mark: "#0e0f13" },
  2: { name: "Black", fill: "#202329", mark: "#ffffff" },
};

// Lichess board colours: [light, dark]; the first is the default.
export const BOARD_SCHEMES = Object.fromEntries(Object.entries({
  brown: { name: "Brown", colours: ["#f0d9b5", "#b58863"] },
  blue: { name: "Blue", colours: ["#dee3e6", "#8ca2ad"] },
}).map(([key, { name, colours: [light, dark] }]) => [key, { name, cellFill: (cell) => (cell.tags.dark ? dark : light) }]));

export const PROMOTE = "promote:";

const LAST_MOVE = "rgba(14, 15, 19, 0.75)";

const PIECE_URLS = Object.fromEntries([WHITE, BLACK].flatMap((p) => ["K", "Q", "R", "B", "N", "P"].map((l) => {
  const name = (p === WHITE ? "w" : "b") + l;
  return [p + l, new URL(`../pieces/cburnett/${name}.svg`, import.meta.url).href];
})));
export const pieceImage = (player, letter) => PIECE_URLS[player + letter];

// Playouts play capture-biased random moves for a limited number of moves,
// then adjudicate on material: the side ahead by d points wins with
// probability 1 / (1 + e^(-d/2)). The adjudication ends the (scratch) game.
const PLAYOUT_MOVES = 40;
const CAPTURE_BIAS = 0.75;
// Otherwise, with pieces in hand, a drop this often (drops can far outnumber
// moves, so a uniform pick would be nearly all drops).
const DROP_CHANCE = 0.3;

// The fifty-move countdown for the status line, in its last 10 moves. The
// rule counts plies; say it as moves each, like the rules do.
export function fiftyHint(s, plies = 100) {
  if (!plies) return "";
  const left = Math.ceil((plies - s.clock) / 2);
  return left <= 10 ? `Draw in ${left} ${left === 1 ? "move" : "moves"} each without a capture or pawn move.` : "";
}

// Could a pawn of the player to move capture en passant? (Ignores whether
// the capture would leave the mover in check.)
function epCapturable(s) {
  if (s.ep < 0) return false;
  const r = s.board.chess;
  for (let dc = -1; dc <= 1; dc++) {
    for (let dr = -1; dr <= 1; dr++) {
      const from = s.board.at(r.col[s.ep] + dc, r.row[s.ep] + dr);
      if (from >= 0 && s.cells[from] && ownerOf(s.cells[from]) === s.turn && isEnPassant(s, [from, s.ep])) return true;
    }
  }
  return false;
}

// A string naming a position for the repetition rule.
export function positionKey(s) {
  const ep = epCapturable(s) ? s.ep + "," + (s.epPawn ?? -1) : -1;
  let key = String.fromCharCode(...s.cells) + "|" + s.turn + "|" + s.castling + "|" + ep;
  if (s.hand) key += "|" + s.hand.join(",");
  return key;
}

// The piece types of a state's board, and the promotion moves
// ("promote:Q", ...) for its pending pawn.
export const typesOf = (s) => s.board.chess.types;
export const promotions = (s) => typesOf(s)[typeOf(s.cells[s.pending])].promote.map((k) => PROMOTE + k);

// ---- alpha-beta search ----

// Whether `move` (a board move by the mover) captures or promotes.
function noisyMove(s, move) {
  if (typeof move === "string") return move.startsWith(PROMOTE);
  const [from, to] = move, r = s.board.chess;
  if (from >= s.cells.length) return false;   // a drop
  const x = s.cells[from], y = s.cells[to];
  if (y && ownerOf(y) !== ownerOf(x)) return true;
  if (!r.types[typeOf(x)].pawn) return false;
  return r.row[to] === (ownerOf(x) === WHITE ? r.rows - 1 : 0) || isEnPassant(s, move);
}

// Captures by most valuable victim, then least valuable attacker; then
// promotions (the promotion choices by value).
function moveOrder(s, move) {
  const types = typesOf(s);
  if (typeof move === "string") {
    return move.startsWith(PROMOTE) ? types[s.board.chess.byKey[move.slice(PROMOTE.length)]].value || 0 : 0;
  }
  if (!noisyMove(s, move)) return 0;
  const x = s.cells[move[0]], y = s.cells[move[1]];
  const victim = y ? (types[typeOf(y)].value || 0) : 1, attacker = types[typeOf(x)].value || 0;
  return 100 + 10 * victim - attacker + (y ? 0 : 50);
}

// The chess evaluation, in centipawns for `player`: material, pieces toward
// the centre, pawns forward, and the royal kept home while the opponent
// has a Queen's worth of pieces, then brought toward the centre.
// One pass over the board: the royals' terms, which depend on the
// material, are added after it.
export function chessEvaluation(s, player) {
  const r = s.board.chess, types = r.types, cells = s.cells;
  const rows = r.rows, cols = r.cols;
  let heavyW = 0, heavyB = 0;   // material other than pawns, by owner
  let score = s.turn === player ? 10 : -10;   // the move is worth something
  let royals = null;   // [square, owner, ...]
  for (let sq = 0; sq < cells.length; sq++) {
    const x = cells[sq];
    if (!x) continue;
    const owner = ownerOf(x), type = types[typeOf(x)];
    const value = type.value || 0;
    let v = 100 * value;
    if (!type.pawn) {
      if (owner === WHITE) heavyW += value; else heavyB += value;
    }
    if (type.royal) {
      (royals || (royals = [])).push(sq, owner);
    } else if (type.pawn) {
      const row = r.row[sq], rank = owner === WHITE ? row : rows - 1 - row;   // 0: the owner's first
      v += 6 * Math.max(0, rank - 1) + (rank >= rows - 3 ? 20 * (rank - rows + 4) : 0);
    } else {
      const col = r.col[sq], row = r.row[sq];
      v += 4 * (Math.min(col, cols - 1 - col) + Math.min(row, rows - 1 - row));
    }
    score += owner === player ? v : -v;
  }
  for (let i = 0; royals && i < royals.length; i += 2) {
    const sq = royals[i], owner = royals[i + 1];
    const col = r.col[sq], row = r.row[sq];
    const rank = owner === WHITE ? row : rows - 1 - row;
    const centre = Math.min(col, cols - 1 - col) + Math.min(row, rows - 1 - row);
    const v = (owner === WHITE ? heavyB : heavyW) >= 9 ? -15 * rank : 8 * centre;
    score += owner === player ? v : -v;
  }
  return score;
}

export function chessGame(v) {
  const fifty = v.fiftyMoves ?? 100;
  const repetition = v.repetition || 0;
  const players = v.players || PLAYERS;
  // Player names: a colour scheme may rename the players (scheme.players).
  const named = (scheme) => (scheme && scheme.players) || players;
  const movesOf = v.moves || ((s, player) => legalMoves(s, player, v.allow || null));
  const inCheck = v.inCheck || rulesInCheck;
  const play = v.play || playMove;
  const notate = v.notation || notation;
  const ab = typeof v.alphaBeta === "object" ? v.alphaBeta : {};

  function startTurn(s) {
    if (v.drawPly && !(v.drawPly.skip && v.drawPly.skip(s))) {
      s.phase = "draw";
      return;
    }
    startMoves(s);
  }

  // The mover's moves, or the end of the game if there are none. With
  // anyMove, s.moves stays null until movesNow lists them.
  function startMoves(s) {
    s.phase = "move";
    s.moves = v.anyMove ? null : movesOf(s, s.turn);
    if (v.anyMove ? v.anyMove(s, s.turn) : s.moves.length) return;
    s.moves = [];
    const end = v.noMoves ? v.noMoves(s) : null;
    if (end) {
      s.winner = end.winner;
      s.reason = end.reason;
    } else if (inCheck(s, s.turn)) {
      s.winner = other(s.turn);
      s.reason = "checkmate";
    } else {
      s.winner = s.board.chess.stalemate === "loss" ? other(s.turn) : 0;
      s.reason = "stalemate";
    }
  }

  function endTurn(s, landing) {
    if (v.again && v.again(s)) {
      const moves = movesOf(s, s.turn);
      if (moves.length) {
        s.phase = "move";
        s.moves = moves;
        return;
      }
    }
    const end = v.afterMove ? v.afterMove(s, landing) : null;
    s.moves = null;
    s.turn = other(s.turn);
    if (end) {
      s.winner = end.winner;
      s.reason = end.reason;
      return;
    }
    if (!s.board.chess.check && s.board.chess.royals && s.royal[s.turn] < 0) {
      s.winner = other(s.turn);
      s.reason = "royal";
      return;
    }
    if (fifty && s.clock >= fifty) {
      s.winner = 0;
      s.reason = "fifty";
      return;
    }
    if (repetition && seen(s) >= repetition) {
      s.winner = 0;
      s.reason = "repetition";
      return;
    }
    startTurn(s);
  }

  // Record the position (the turn just passed) in s.history and return how
  // often it has occurred. A capture or pawn move (the clock reset) makes
  // earlier positions unreachable, so the history restarts there. The
  // history array is replaced, never changed, so clones may share it.
  function seen(s) {
    const key = positionKey(s);
    s.history = s.clock === 0 ? [key] : [...s.history, key];
    let n = 0;
    for (const k of s.history) if (k === key) n++;
    return n;
  }

  function applyMove(s, move) {
    switch (s.phase) {
      case "setup":
        v.setupPly.apply(s, move);
        if (v.setupPly.done(s)) startTurn(s);
        return null;
      case "draw":
        v.drawPly.apply(s, move);
        if (!v.drawPly.done || v.drawPly.done(s)) startMoves(s);
        return null;
      case "move": {
        const info = play(s, move);
        if (info.promote) s.phase = "promote";
        else endTurn(s, info.landing);
        return info;
      }
      case "promote":
        endTurn(s, promotePending(s, move.slice(PROMOTE.length)));
        return null;
    }
    throw new Error(`no move expected in phase ${s.phase}`);
  }

  function chances(s) {
    return s.phase === "setup" ? v.setupPly.chances(s) : v.drawPly.chances(s);
  }

  function legal(s) {
    if (s.winner !== null) return [];
    switch (s.phase) {
      case "setup":
      case "draw": return chances(s).map((o) => o.move);
      case "move": return movesNow(s);
      case "promote": return promotions(s);
    }
    return [];
  }

  // The mover's moves in the move phase, listed now if not yet.
  function movesNow(s) {
    if (!s.moves) s.moves = movesOf(s, s.turn);
    return s.moves;
  }

  function clone(s) {
    const copy = { ...s, cells: s.cells.slice(), royal: s.royal.slice() };
    if (s.hand) copy.hand = s.hand.slice();
    if (v.clone) v.clone(copy);
    return copy;
  }

  // "+" if `move` leaves the opponent in check, "#" if checkmated (not
  // until a pending promotion is chosen, nor before a draw ply).
  function checkMark(s, move) {
    const after = clone(s);
    applyMove(after, move);
    if (after.phase === "promote") return "";
    if (after.reason === "checkmate") return "#";
    return after.winner === null && inCheck(after, after.turn) ? "+" : "";
  }

  function pickPlayoutMove(s, rng) {
    const moves = movesNow(s), types = typesOf(s);
    if (rng() < CAPTURE_BIAS) {
      let best = -1, bestMoves = null;
      for (const m of moves) {
        const x = s.cells[m[1]];
        if (!x || ownerOf(x) === s.turn) continue;
        const val = (types[typeOf(x)].value || 0) + 1;
        if (val > best) { best = val; bestMoves = [m]; } else if (val === best) bestMoves.push(m);
      }
      if (bestMoves) return bestMoves[Math.floor(rng() * bestMoves.length)];
    }
    // Drops come last in the move list.
    let boardMoves = moves.length;
    while (boardMoves > 0 && isDrop(s, moves[boardMoves - 1])) boardMoves--;
    const drop = boardMoves < moves.length && (!boardMoves || rng() < DROP_CHANCE);
    return drop ? moves[boardMoves + Math.floor(rng() * (moves.length - boardMoves))] : moves[Math.floor(rng() * boardMoves)];
  }

  const reasons = {
    checkmate: (loser) => `${loser} is checkmated.`,
    stalemate: (loser, s) => (s.winner ? `${loser} has no legal move (stalemate loses).` : "Stalemate."),
    fifty: () => "50 moves each without a capture or pawn move.",
    repetition: () => `The same position occurred ${repetition === 3 ? "three" : repetition} times.`,
    adjudicated: () => "Adjudicated on material.",
    royal: (loser) => `${loser}'s royal piece was captured.`,
    ...(v.reasons || {}),
  };

  const game = {
    id: v.id,
    title: v.title,
    url: v.url,
    players,
    options: v.options || {},
    ...(v.colorSchemes !== null ? { colorSchemes: v.colorSchemes || BOARD_SCHEMES } : {}),
    // Promotion buttons name the piece: "Promote to Queen".
    moveLabel(s, move) {
      if (!move.startsWith(PROMOTE)) return null;
      return `Promote to ${typesOf(s)[s.board.chess.byKey[move.slice(PROMOTE.length)]].name}`;
    },

    createBoard: cachedBoards(v.boardKey || (() => ""), (opts) => {
      return attachRules(v.board ? v.board(opts) : squareBoard({ cols: 8, look: "lichess" }), v.rules(opts));
    }),

    initialState(board, opts) {
      const cells = setupCells(board, v.setup(opts));
      const r = board.chess;
      const s = {
        board,
        cells,
        royal: findRoyals(board, cells),
        turn: WHITE,
        phase: "move",
        moves: null,
        pending: -1,
        castling: r.castling.reduce((bits, d) => bits | d.bit, 0),
        ep: -1,
        epPawn: -1,
        clock: 0,
        last: null,
        winner: null,
        reason: null,
      };
      const hand = emptyHand(board);
      if (hand) s.hand = hand;
      if (v.init) v.init(s, opts);
      if (repetition) s.history = [positionKey(s)];
      if (v.setupPly && !v.setupPly.done(s)) s.phase = "setup";
      else startTurn(s);
      return s;
    },

    clone,
    // Start the mover's turn afresh on a position edited by hand (tests,
    // puzzles): list the moves, or end the game if there are none.
    refresh(s) {
      s.winner = null;
      s.reason = null;
      if (repetition) s.history = [positionKey(s)];
      startTurn(s);
      return s;
    },
    toMove: (s) => (s.phase === "setup" || s.phase === "draw" ? CHANCE : s.turn),
    currentPlayer: (s) => (s.phase === "setup" ? null : s.turn),
    chances,
    legalMoves: legal,
    applyMove,
    outcome: (s) => (s.winner === null ? null : { winner: s.winner }),

    playout(s, rng) {
      for (let moves = 0; s.winner === null; ) {
        if (s.phase === "setup" || s.phase === "draw") {
          applyMove(s, pickWeighted(chances(s), rng));
          continue;
        }
        if (s.phase === "promote") {
          const options = promotions(s);
          applyMove(s, rng() < 0.6 ? options[0] : options[Math.floor(rng() * options.length)]);
          continue;
        }
        if (moves++ >= PLAYOUT_MOVES) {
          const d = material(s, s.turn) - material(s, other(s.turn));
          s.winner = rng() < 1 / (1 + Math.exp(-d / 2)) ? s.turn : other(s.turn);
          s.reason = "adjudicated";
          break;
        }
        applyMove(s, pickPlayoutMove(s, rng));
      }
      return s.winner;
    },

    // Hand panels (none without drops): Black's above, White's below.
    hands(s) {
      if (!s.hand) return [];
      const r = s.board.chess;
      return [BLACK, WHITE].map((player) => ({
        player,
        side: player === BLACK ? "top" : "bottom",
        slots: r.drops.map((t) => ({
          id: dropSlot(s, player, t),
          image: pieceImage(player, r.types[t].image),
          name: r.types[t].name,
          count: handCount(s, player, t),
        })),
      }));
    },

    ...(v.alphaBeta ? {
      alphaBeta: {
        evaluate: (s, player) => chessEvaluation(s, player) + (ab.evaluate ? ab.evaluate(s, player) : 0),
        key: (s) => positionKey(s) + "|" + s.phase + s.pending + (ab.key ? "|" + ab.key(s) : ""),
        noisy: noisyMove,
        order: moveOrder,
      },
    } : {}),

    piecesOf(s) {
      const types = typesOf(s), out = [];
      for (let id = 0; id < s.cells.length; id++) {
        const x = s.cells[id];
        if (!x) continue;
        const type = types[typeOf(x)], player = ownerOf(x);
        const piece = { id, player, image: pieceImage(player, type.image) };
        if (type.rotate) piece.rotate = type.rotate;
        if (type.label) piece.label = type.label;
        out.push(piece);
      }
      return out;
    },

    // The last move's squares (tinted green) and a royal in check (or
    // checkmated), glowing red.
    markers(s) {
      const out = [];
      if (s.last) {
        for (const id of s.last) {
          out.push(v.lastMove === "outline" ? { id, kind: "square", color: LAST_MOVE } : { id, kind: "tint" });
        }
      }
      for (const p of [WHITE, BLACK]) {
        if (s.royal[p] < 0) continue;
        if ((s.winner === null && p === s.turn && s.phase === "move" && inCheck(s, p)) ||
            (s.winner === other(p) && s.reason === "checkmate")) out.push({ id: s.royal[p], kind: "check" });
      }
      if (v.markers) out.push(...v.markers(s));
      if (v.positionMarkers) out.push(...v.positionMarkers(s));
      return out;
    },
    ...(v.positionMarkers ? { positionMarkers: v.positionMarkers } : {}),

    // Algebraic notation with "+" or "#"; "=Q" for promotions. Other string
    // moves (chance plies) fall back to the default text.
    moveText(s, move) {
      if (typeof move === "string") {
        if (!move.startsWith(PROMOTE)) return null;
        const letter = typesOf(s)[s.board.chess.byKey[move.slice(PROMOTE.length)]].letter;
        return "=" + letter + (s.phase === "promote" ? checkMark(s, move) : "");
      }
      return notate(s, move, s.phase === "move" && s.winner === null ? movesNow(s) : s.moves || []) + checkMark(s, move);
    },

    // "White to move. Check!", and the fifty-move countdown near its end.
    turnHint(s, scheme) {
      if (s.winner !== null || s.phase === "setup" || s.phase === "draw") return "";
      const name = named(scheme)[s.turn].name;
      if (s.phase === "promote") return `${name}: choose a piece to promote to.`;
      const parts = [`${name} to move.`];
      if (inCheck(s, s.turn)) parts.push("Check!");
      const countdown = fiftyHint(s, fifty);
      if (countdown) parts.push(countdown);
      return parts.join(" ");
    },

    scoreSummary(s, player, scheme) {
      const name = named(scheme)[player].name;
      return { sub: name, title: `${name}: material ${material(s, player)}` };
    },

    outcomeLines(s, result, scheme) {
      const loser = s.winner ? named(scheme)[other(s.winner)].name : "";
      const line = reasons[s.reason];
      return line ? [line(loser, s)] : [];
    },
  };
  return game;
}
