import { test } from "node:test";
import assert from "node:assert/strict";
import { squareBoard } from "../common/board/square.js";
import { chessGame } from "../common/chess/game.js";
import { KING, QUEEN, ROOK, KNIGHT, NIGHTRIDER, QUEEN_CANNON, grasshopper, pawn, leap, images } from "../common/chess/movement.js";
import {
  attachRules, attacked, inCheck, legalMoves, playMove, notation, pieceCode, WHITE, BLACK,
  emptyHand, addToHand, dropSlot, handCount, material, slotOf,
} from "../common/chess/rules.js";

// A spec with one of each kind of mover; "M" is a royal that turns into "F"
// when it moves, and back.
const SPEC = {
  types: [
    { key: "P", name: "Pawn", letter: "", moves: pawn(), pawn: true, promote: ["Q"] },
    { key: "K", name: "King", letter: "K", moves: KING, royal: true },
    { key: "Q", name: "Queen", letter: "Q", moves: QUEEN },
    { key: "R", name: "Rook", letter: "R", moves: ROOK, castler: true },
    { key: "N", name: "Knight", letter: "N", moves: KNIGHT },
    { key: "NN", name: "Nightrider", letter: "NN", moves: NIGHTRIDER },
    { key: "C", name: "Cannon", letter: "C", moves: QUEEN_CANNON },
    { key: "G", name: "Grasshopper", letter: "G", moves: grasshopper() },
    { key: "M", name: "Master", letter: "M", moves: QUEEN, royal: true, becomes: "F" },
    { key: "F", name: "Master", letter: "M", moves: QUEEN_CANNON, royal: true, becomes: "M" },
    // A two-faced Rook: "T" turns into "U" when it moves, and back.
    { key: "T", name: "Rook", letter: "R", moves: ROOK, castler: true, becomes: "U" },
    { key: "U", name: "Rook", letter: "R", moves: ROOK, castler: true, becomes: "T" },
    // A Berolina pawn: moves diagonally forward (two from its home rank),
    // captures straight forward.
    { key: "BP", name: "Pawn", letter: "", pawn: true, promote: ["Q"], moves: [
      leap(1, 1, { dirs: [[-1, 1], [1, 1]], relative: true, mode: "m", initial: 2 }),
      leap(0, 1, { dirs: [[0, 1]], relative: true, mode: "c" }),
    ] },
  ],
  castling: [
    { name: "O-O", king: "e1", rook: "h1", kingTo: "g1", rookTo: "f1" },
    { name: "O-O-O", king: "e1", rook: "a1", kingTo: "c1", rookTo: "d1" },
  ],
};

function position(pieces, { castleMove = "king", castling = 0, turn = WHITE, drops } = {}) {
  const board = attachRules(squareBoard({ cols: 8, grid: false }), { ...SPEC, castleMove, drops });
  const s = { board, cells: new Uint8Array(64), royal: [-1, -1, -1], castling, ep: -1, clock: 0, pending: -1, turn };
  if (drops) s.hand = emptyHand(board);
  for (const [at, code] of Object.entries(pieces)) {
    const id = sq(board, at), player = code[0] === "w" ? WHITE : BLACK, key = code.slice(1);
    s.cells[id] = pieceCode(board.chess.byKey[key], player);
    if (SPEC.types.find((t) => t.key === key).royal) s.royal[player] = id;
  }
  return s;
}
const sq = (board, name) => board.cells.find((c) => c.tags.name === name).id;
const names = (s, moves) => moves.map((m) => m.map((id) => s.board.cells[id].tags.name).join("-")).sort();
const from = (s, at, player = WHITE) => names(s, legalMoves(s, player).filter((m) => m[0] === sq(s.board, at)));

test("images gives the distinct symmetric vectors", () => {
  assert.equal(images(1, 0).length, 4);
  assert.equal(images(1, 1).length, 4);
  assert.equal(images(1, 2).length, 8);
});

test("a cannon hops one piece of either colour, adjacent or not", () => {
  // Cannon c3: c2 (own) is an adjacent hurdle, so c1 is open; c5 (own) is
  // a hurdle up the file, c6 open, c7 (own) stops it. b4 is a hurdle for
  // a5 (enemy, captured); f3 hurdles e-wards to capture g3.
  const s = position({ c3: "wC", c2: "wP", c5: "wP", c7: "wP", b4: "wP", a5: "bP", f3: "bP", g3: "bP", e5: "bP", h1: "wK", a8: "bK" });
  assert.deepEqual(from(s, "c3"), ["c3-a5", "c3-c1", "c3-c6", "c3-f6", "c3-g3", "c3-g7", "c3-h8"]);
});

test("cannon attacks need exactly one hurdle", () => {
  const s = position({ a1: "wC", a4: "wP", a8: "bK", h1: "wK" });
  assert.ok(attacked(s, sq(s.board, "a8"), WHITE));
  s.cells[sq(s.board, "a6")] = pieceCode(s.board.chess.byKey.P, BLACK);
  assert.ok(!attacked(s, sq(s.board, "a8"), WHITE));   // two hurdles
  const t = position({ a1: "wC", a2: "bK", h1: "wK" });
  assert.ok(!attacked(t, sq(t.board, "a2"), WHITE));   // nothing to hop
});

test("a grasshopper lands just past the first piece on a Queen line, any distance away", () => {
  // d4: up, d6 (own) is hopped to d7; right, f4 (enemy) to g4 (enemy, taken);
  // left, c4 to b4 (own) is blocked; up-right, e5 to f6; down, no hurdle.
  const s = position({ d4: "wG", d6: "wP", f4: "bP", g4: "bP", c4: "bP", b4: "wP", e5: "bP", h1: "wK", a8: "bK" });
  assert.deepEqual(from(s, "d4"), ["d4-d7", "d4-f6", "d4-g4"]);
  assert.ok(attacked(s, sq(s.board, "g4"), WHITE));
  assert.ok(attacked(s, sq(s.board, "d7"), WHITE));
  assert.ok(!attacked(s, sq(s.board, "d8"), WHITE));   // two past the hurdle
});

test("a nightrider rides knight lines until blocked", () => {
  const s = position({ a1: "wNN", c2: "bP", h8: "wK", a8: "bK" });
  assert.deepEqual(from(s, "a1"), ["a1-b3", "a1-c2", "a1-c5", "a1-d7"]);
  assert.ok(attacked(s, sq(s.board, "d7"), WHITE));
});

test("pawns: double step, en passant, captures", () => {
  const s = position({ e2: "wP", d4: "bP", e1: "wK", e8: "bK" });
  playMove(s, [sq(s.board, "e2"), sq(s.board, "e4")]);
  assert.equal(s.board.cells[s.ep].tags.name, "e3");
  s.turn = BLACK;
  assert.deepEqual(from(s, "d4", BLACK), ["d4-d3", "d4-e3"]);
  playMove(s, [sq(s.board, "d4"), sq(s.board, "e3")]);
  assert.equal(s.cells[sq(s.board, "e4")], 0);
});

test("diagonal double steps: blocked by a piece passed over, captured en passant straight on", () => {
  const s = position({ b2: "wBP", d2: "wBP", c4: "bBP", b4: "bBP", e1: "wK", e8: "bK", c3: "bN" });
  assert.deepEqual(from(s, "b2"), ["b2-a3"]);   // the Knight on c3 blocks b2-d4 and is not capturable
  s.cells[sq(s.board, "c3")] = 0;
  assert.deepEqual(from(s, "b2"), ["b2-a3", "b2-c3", "b2-d4"]);
  playMove(s, [sq(s.board, "b2"), sq(s.board, "d4")]);
  assert.equal(s.board.cells[s.ep].tags.name, "c3");
  assert.equal(s.board.cells[s.epPawn].tags.name, "d4");
  // c4 takes en passant straight forward; b4's diagonal step to c3 is a plain move.
  assert.ok(from(s, "c4", BLACK).includes("c4-c3"));
  const plain = { ...s, cells: s.cells.slice() };
  playMove(plain, [sq(s.board, "b4"), sq(s.board, "c3")]);
  assert.ok(plain.cells[sq(s.board, "d4")]);
  assert.equal(notation(s, [sq(s.board, "c4"), sq(s.board, "c3")]), "cxc3");
  const info = playMove(s, [sq(s.board, "c4"), sq(s.board, "c3")]);
  assert.ok(info.captured);
  assert.equal(s.cells[sq(s.board, "d4")], 0);
});

test("pawn moves that share a destination name the file", () => {
  const s = position({ c2: "wBP", e2: "wBP", e1: "wK", e8: "bK" });
  const legal = legalMoves(s, WHITE);
  assert.equal(notation(s, [sq(s.board, "c2"), sq(s.board, "d3")], legal), "cd3");
  assert.equal(notation(s, [sq(s.board, "c2"), sq(s.board, "b3")], legal), "b3");
});

test("castling by destination or onto the rook, not through check", () => {
  const pieces = { e1: "wK", h1: "wR", a1: "wR", e8: "bK" };
  let s = position(pieces, { castling: 15 });
  assert.ok(from(s, "e1").includes("e1-g1") && from(s, "e1").includes("e1-c1"));
  s = position(pieces, { castling: 15, castleMove: "rook" });
  assert.ok(from(s, "e1").includes("e1-h1") && from(s, "e1").includes("e1-a1"));
  assert.equal(notation(s, [sq(s.board, "e1"), sq(s.board, "a1")]), "O-O-O");
  const info = playMove(s, [sq(s.board, "e1"), sq(s.board, "h1")]);
  assert.equal(info.landing, sq(s.board, "g1"));
  assert.equal(s.cells[sq(s.board, "f1")], pieceCode(s.board.chess.byKey.R, WHITE));
  assert.equal(s.castling & 3, 0);
  s = position({ ...pieces, f8: "bR" }, { castling: 15 });
  assert.ok(!from(s, "e1").includes("e1-g1"));
});

test("castling turns over both a two-faced royal and a two-faced castler", () => {
  const s = position({ e1: "wM", h1: "wT", e8: "bK" }, { castling: 15, castleMove: "rook" });
  playMove(s, [sq(s.board, "e1"), sq(s.board, "h1")]);
  assert.equal(s.cells[sq(s.board, "g1")], pieceCode(s.board.chess.byKey.F, WHITE));
  assert.equal(s.cells[sq(s.board, "f1")], pieceCode(s.board.chess.byKey.U, WHITE));
  // With castleTurns false, both keep their side.
  const board = attachRules(squareBoard({ cols: 8, grid: false }), { ...SPEC, castleMove: "rook", castleTurns: false });
  const t = { ...position({ e1: "wM", h1: "wT", e8: "bK" }, { castling: 15 }), board };
  playMove(t, [sq(board, "e1"), sq(board, "h1")]);
  assert.equal(t.cells[sq(board, "g1")], pieceCode(board.chess.byKey.M, WHITE));
  assert.equal(t.cells[sq(board, "f1")], pieceCode(board.chess.byKey.T, WHITE));
});

test("notation names the origin when the other face of a piece could also go there", () => {
  const s = position({ a1: "wT", h1: "wU", e8: "bK", e2: "wK" });
  const move = [sq(s.board, "a1"), sq(s.board, "d1")];
  assert.equal(notation(s, move, legalMoves(s, WHITE)), "Rad1");
});

test("a two-faced royal flips when it moves, and its face decides its attacks", () => {
  const s = position({ d1: "wM", d8: "bM", d4: "wP" });
  const info = playMove(s, [sq(s.board, "d1"), sq(s.board, "d2")]);
  assert.equal(info.landing, sq(s.board, "d2"));
  assert.equal(s.cells[sq(s.board, "d2")], pieceCode(s.board.chess.byKey.F, WHITE));
  assert.equal(s.royal[WHITE], sq(s.board, "d2"));
  // White's cannon face on d2 hops the d4 pawn to check d8.
  assert.ok(inCheck(s, BLACK));
  // Black's queen face may not stay on the file above d4, but may take the
  // hurdle, which leaves the cannon nothing to hop.
  const moves = from(s, "d8", BLACK);
  assert.ok(!["d8-d7", "d8-d6", "d8-d5"].some((m) => moves.includes(m)));
  assert.ok(moves.includes("d8-d4"));
});

const DROPS = ["P", "N", "R", "Q"];
const drops = (s, key, player = WHITE) =>
  legalMoves(s, player).filter((m) => m[0] === dropSlot(s, player, s.board.chess.byKey[key]))
    .map((m) => s.board.cells[m[1]].tags.name).sort();

test("hand slots are ids past the board, one per player and type", () => {
  const s = position({ e1: "wK", e8: "bK" }, { drops: DROPS });
  const q = s.board.chess.byKey.Q;
  assert.ok(dropSlot(s, WHITE, q) >= 64);
  assert.deepEqual(slotOf(s, dropSlot(s, BLACK, q)), { player: BLACK, t: q });
  assert.equal(slotOf(s, 12), null);
  assert.throws(() => addToHand(s, WHITE, "C"));   // not droppable
});

test("pieces in hand drop on any empty square; pawns not on the first or last rank", () => {
  const s = position({ e1: "wK", e8: "bK" }, { drops: DROPS });
  assert.deepEqual(legalMoves(s, WHITE).filter((m) => m[0] >= 64), []);
  addToHand(s, WHITE, "N");
  addToHand(s, WHITE, "P");
  assert.equal(drops(s, "N").length, 62);
  const pawnDrops = drops(s, "P");
  assert.equal(pawnDrops.length, 48);
  assert.ok(!pawnDrops.some((n) => n.endsWith("1") || n.endsWith("8")));
  assert.equal(material(s, WHITE), 0);   // no values in this spec
});

test("a drop must not leave the royal in check, may block it, and may give check", () => {
  // Black's rook on e8 checks the King on e1: only drops on e2..e7 help.
  const s = position({ e1: "wK", e8: "bR", a8: "bK" }, { drops: DROPS });
  addToHand(s, WHITE, "R");
  assert.deepEqual(drops(s, "R"), ["e2", "e3", "e4", "e5", "e6", "e7"]);
  const t = position({ e1: "wK", a8: "bK" }, { drops: DROPS });
  addToHand(t, WHITE, "R");
  const move = [dropSlot(t, WHITE, t.board.chess.byKey.R), sq(t.board, "a1")];
  assert.equal(notation(t, move), "R@a1");
  const info = playMove(t, move);
  assert.equal(info.drop, t.board.chess.byKey.R);
  assert.deepEqual(t.last, [sq(t.board, "a1")]);
  assert.equal(handCount(t, WHITE, t.board.chess.byKey.R), 0);
  assert.ok(inCheck(t, BLACK));
});

test("a dropped pawn on its second rank may double-step; drops clear en passant", () => {
  const s = position({ e1: "wK", e8: "bK", d4: "bP" }, { drops: DROPS });
  addToHand(s, WHITE, "P");
  addToHand(s, WHITE, "N");
  const p = dropSlot(s, WHITE, s.board.chess.byKey.P);
  assert.equal(notation(s, [p, sq(s.board, "c2")]), "P@c2");
  playMove(s, [p, sq(s.board, "c2")]);
  assert.equal(s.clock, 0);
  assert.ok(from(s, "c2").includes("c2-c4"));
  playMove(s, [sq(s.board, "c2"), sq(s.board, "c4")]);
  assert.equal(s.board.cells[s.ep].tags.name, "c3");
  playMove(s, [dropSlot(s, WHITE, s.board.chess.byKey.N), sq(s.board, "h3")]);
  assert.equal(s.ep, -1);
  assert.equal(s.clock, 1);
});

// A minimal chessGame: Kings and Knights only.
function knightsGame(extra = {}) {
  return chessGame({
    id: "knights", title: "Knights", url: import.meta.url,
    rules: () => ({ types: SPEC.types.filter((t) => ["K", "N"].includes(t.key)) }),
    setup: () => [[null, null, null, null, "K", null, "N", null]],
    ...extra,
  });
}
const play = (game, s, ...moves) => {
  for (const m of moves) {
    const [a, b] = m.split("-").map((n) => sq(s.board, n));
    game.applyMove(s, [a, b]);
  }
  return s;
};
const SHUFFLE = ["g1-f3", "g8-f6", "f3-g1", "f6-g8"];

test("the threefold rule draws on the third occurrence of a position", () => {
  const game = knightsGame({ repetition: 3 });
  const s = game.initialState(game.createBoard({}), {});
  play(game, s, ...SHUFFLE, ...SHUFFLE.slice(0, 3));
  assert.equal(s.winner, null);
  play(game, s, SHUFFLE[3]);
  assert.equal(s.winner, 0);
  assert.equal(s.reason, "repetition");
  assert.deepEqual(game.outcomeLines(s), ["The same position occurred three times."]);
  // Without the rule, play goes on.
  const free = knightsGame();
  const t = free.initialState(free.createBoard({}), {});
  play(free, t, ...SHUFFLE, ...SHUFFLE);
  assert.equal(t.winner, null);
});

test("afterMove may end the game", () => {
  const game = knightsGame({ afterMove: (s) => (s.turn === WHITE ? { winner: WHITE, reason: "custom" } : null), reasons: { custom: (loser) => `${loser} is out.` } });
  const s = game.initialState(game.createBoard({}), {});
  play(game, s, "g1-f3");
  assert.equal(s.winner, WHITE);
  assert.deepEqual(game.legalMoves(s), []);
  assert.deepEqual(game.outcomeLines(s), ["Black is out."]);
  // A scheme may rename the players.
  assert.deepEqual(game.outcomeLines(s, null, { players: { 1: { name: "Red" }, 2: { name: "Blue" } } }), ["Blue is out."]);
});
