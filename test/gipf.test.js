import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/gipf/game.js";
import { newGame, moveKey } from "../common/engine.js";

const { WHITE, BLACK, GIPF, LEAVE, BOARD, LINES, ENTRIES } = internals;
const at = (n) => {
  const c = BOARD.cells.find((cell) => cell.tags.name === n);
  assert.ok(c, `no point ${n}`);
  return c.id;
};
const keys = (moves) => new Set(moves.map(moveKey));
const has = (s, move) => keys(game.legalMoves(s)).has(moveKey(move));

// An empty board under `rules`, with the given pieces ({ e3: WHITE, ... }).
function position(pieces, rules = "basic") {
  const s = newGame(game, { rules });
  s.cells.fill(0);
  for (const [n, v] of Object.entries(pieces)) s.cells[at(n)] = v;
  s.moves = null;
  return s;
}

// The line through `a` other than row e, from `a` towards its far end.
function diagonalFrom(a) {
  const line = [...LINES.find((l) => l.includes(at(a)) && !l.includes(at("e1")))];
  const i = line.indexOf(at(a));
  return i < line.length / 2 ? line.slice(i) : line.slice(0, i + 1).reverse();
}

test("the board: 37 spots, 24 dots, 21 lines, 42 ways in", () => {
  assert.equal(BOARD.size, 61);
  assert.equal(BOARD.cells.filter((c) => c.tags.dot).length, 24);
  assert.equal(LINES.length, 21);
  assert.equal(ENTRIES.length, 42);
  assert.deepEqual(["a1", "a5", "e1", "e9", "i1", "i5"].map((n) => BOARD.cells[at(n)].tags.dot), Array(6).fill(true));
  assert.equal(BOARD.cells[at("e5")].tags.dot, false);
});

test("the start: GIPF pieces inward from the corners, colors alternating, 12 in reserve", () => {
  const s = newGame(game, {});
  assert.equal(s.cells[at("e2")], WHITE | GIPF);
  assert.equal(s.cells[at("e8")], BLACK | GIPF);
  assert.equal(s.cells[at("b2")], BLACK | GIPF);
  assert.equal(s.cells[at("b5")], WHITE | GIPF);
  assert.deepEqual(s.reserve.slice(1), [12, 12]);
  assert.equal(game.legalMoves(s).length, 42);
  assert.equal(newGame(game, { rules: "basic" }).cells[at("e2")], WHITE);
});

test("a push moves the pieces in the way one spot along, up to the first empty spot", () => {
  const s = position({ e2: WHITE, e3: BLACK, e5: BLACK });
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.cells[at("e2")], WHITE);
  assert.equal(s.cells[at("e3")], WHITE);
  assert.equal(s.cells[at("e4")], BLACK);
  assert.equal(s.cells[at("e5")], BLACK);
  assert.equal(s.reserve[WHITE], 11);
  assert.equal(game.toMove(s), BLACK);
});

test("a full line cannot be pushed along from either end", () => {
  const pieces = {};
  for (let k = 2; k <= 8; k++) pieces[`e${k}`] = k % 2 ? WHITE : BLACK;
  const s = position(pieces);
  assert.ok(!has(s, [at("e1"), at("e2")]));
  assert.ok(!has(s, [at("e9"), at("e8")]));
  assert.ok(has(s, [at("d1"), at("e2")]));
});

test("a row of four is taken with the pieces extending it: own to reserve, enemy lost", () => {
  const s = position({ e3: WHITE, e4: WHITE, e5: WHITE, e6: BLACK, e7: BLACK });
  const info = game.applyMove(s, [at("e1"), at("e2")]);
  for (let k = 2; k <= 7; k++) assert.equal(s.cells[at(`e${k}`)], 0, `e${k}`);
  assert.equal(s.reserve[WHITE], 12 - 1 + 4);
  assert.equal(s.lost[BLACK], 2);
  assert.equal(info.removed.length, 6);
  assert.equal(game.moveText(position({ e3: WHITE, e4: WHITE, e5: WHITE, e6: BLACK, e7: BLACK }), [at("e1"), at("e2")], info), "e1–e2 ×e2–e7");
  assert.equal(game.toMove(s), BLACK);
});

test("an empty spot ends a row's extension", () => {
  const s = position({ e3: WHITE, e4: WHITE, e5: WHITE, e7: BLACK });
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.cells[at("e7")], BLACK);
  assert.equal(s.lost[BLACK], 0);
});

test("crossing rows: the owner chooses one, which breaks the other", () => {
  const diag = diagonalFrom("e2");
  const pieces = { e3: WHITE, e4: WHITE, e5: WHITE };
  for (const id of diag.slice(1, 4)) pieces[BOARD.cells[id].tags.name] = WHITE;
  const s = position(pieces);
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.phase, "choose");
  assert.equal(game.toMove(s), WHITE);
  assert.ok(!has(s, [at("e2")]), "the shared point names neither row");
  assert.ok(has(s, [at("e4")]) && has(s, [diag[2]]));
  game.applyMove(s, [at("e4")]);
  for (const n of ["e2", "e3", "e4", "e5"]) assert.equal(s.cells[at(n)], 0);
  for (const id of diag.slice(1, 4)) assert.equal(s.cells[id], WHITE);
  assert.equal(s.phase, "push");
  assert.equal(game.toMove(s), BLACK);
});

test("a GIPF piece in a row may be left, and its owner's GIPF pieces may be taken back", () => {
  const start = { e3: WHITE, e4: WHITE, e5: WHITE | GIPF, b2: BLACK | GIPF };
  const s = position(start, "standard");
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.phase, "gipf");
  assert.deepEqual(keys(game.legalMoves(s)), keys([[at("e5")], LEAVE]));
  game.applyMove(s, LEAVE);
  assert.equal(s.cells[at("e5")], WHITE | GIPF);
  assert.equal(s.reserve[WHITE], 11 + 3);
  assert.equal(game.toMove(s), BLACK);

  const t = position(start, "standard");
  game.applyMove(t, [at("e1"), at("e2")]);
  game.applyMove(t, [at("e5")]);
  assert.equal(t.cells[at("e5")], 0);
  assert.equal(t.reserve[WHITE], 11 + 3 + 2);
  assert.equal(t.winner, BLACK, "White took its own last GIPF piece");
  assert.equal(t.reason, "gipf");
});

test("leaving the GIPF piece where rows cross means taking the other row too", () => {
  const diag = diagonalFrom("e3");
  const pieces = { e2: WHITE, e4: WHITE, e5: WHITE, e3: WHITE | GIPF, b2: BLACK | GIPF };
  for (const id of diag.slice(1, 4)) pieces[BOARD.cells[id].tags.name] = WHITE;
  pieces.e2 = 0;
  const s = position(pieces, "standard");
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.phase, "choose");
  game.applyMove(s, [at("e5")]);
  assert.equal(s.phase, "gipf");
  game.applyMove(s, LEAVE);
  assert.equal(s.phase, "gipf", "the diagonal row is still four, with the GIPF piece");
  game.applyMove(s, LEAVE);
  assert.equal(s.cells[at("e3")], WHITE | GIPF);
  for (const id of diag.slice(1, 4)) assert.equal(s.cells[id], 0);
  assert.equal(game.toMove(s), BLACK);
});

test("rows of both colors: the mover takes first", () => {
  // White's row e2-e5 extends through e6, the end of Black's diagonal row:
  // taking it first breaks Black's row.
  const diag = diagonalFrom("e6");
  const pieces = { e3: WHITE, e4: WHITE, e5: WHITE };
  for (const id of diag.slice(0, 4)) pieces[BOARD.cells[id].tags.name] = BLACK;
  const s = position(pieces);
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.lost[BLACK], 1);
  for (const id of diag.slice(1, 4)) assert.equal(s.cells[id], BLACK);
  assert.equal(s.reserve[BLACK], 12);
  assert.equal(game.toMove(s), BLACK);
});

test("the opponent then takes their own rows, deciding in the mover's turn", () => {
  const diag = diagonalFrom("e7");
  const pieces = { e3: WHITE, e4: WHITE, e5: WHITE, a1: 0 };
  diag.slice(0, 4).forEach((id, i) => { pieces[BOARD.cells[id].tags.name] = i ? BLACK : BLACK | GIPF; });
  pieces.b5 = WHITE | GIPF;
  const s = position(pieces, "standard");
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.equal(s.phase, "gipf");
  assert.equal(game.toMove(s), BLACK);
  game.applyMove(s, LEAVE);
  assert.equal(s.reserve[BLACK], 12 + 3);
  assert.equal(game.toMove(s), BLACK);
  assert.equal(s.phase, "push");
});

test("taking the opponent's last GIPF piece wins", () => {
  const s = position({ e3: WHITE, e4: WHITE, e5: WHITE, e6: BLACK | GIPF, b5: WHITE | GIPF }, "standard");
  game.applyMove(s, [at("e1"), at("e2")]);
  game.applyMove(s, [at("e6")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "gipf");
  assert.equal(game.legalMoves(s).length, 0);
});

test("you lose if your reserve is empty at the start of your turn", () => {
  const s = position({ e5: BLACK });
  s.reserve[BLACK] = 0;
  game.applyMove(s, [at("e1"), at("e2")]);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.equal(s.reason, "reserve");
});

test("tournament: a GIPF piece first, more until the first single", () => {
  const s = newGame(game, { rules: "tournament" });
  assert.equal(s.cells.filter(Boolean).length, 0);
  assert.deepEqual(s.reserve.slice(1), [18, 18]);
  const first = game.legalMoves(s);
  assert.equal(first.length, 42);
  assert.ok(first.every((m) => m.length === 3 && m[0] === internals.slot(WHITE, true)));
  game.applyMove(s, first[0]);
  assert.equal(s.reserve[WHITE], 16);
  assert.equal(s.cells[first[0][2]], WHITE | GIPF);
  assert.equal(s.winner, null, "Black has no GIPF piece yet, but has not played");
  assert.ok(game.legalMoves(s).every((m) => m.length === 3));
  game.applyMove(s, game.legalMoves(s)[5]);
  const both = game.legalMoves(s);
  assert.ok(both.some((m) => m.length === 2) && both.some((m) => m.length === 3));
  game.applyMove(s, both.find((m) => m.length === 2));
  game.applyMove(s, game.legalMoves(s).find((m) => m.length === 2));
  assert.ok(game.legalMoves(s).every((m) => m.length === 2), "White played a single: no more GIPF pieces");
  assert.equal(game.hands(s)[1].slots[1].count, 0);
});
