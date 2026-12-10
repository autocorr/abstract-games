import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/volo/game.js";
import { newGame, moveKey } from "../common/engine.js";
import { describeMove } from "../common/log.js";

const { WHITE, BLACK, generate } = internals;
const keys = (moves) => new Set(moves.map(moveKey));

// A size-7 position with only the given birds ([q, r] axial coords), `turn` to move.
function position(white, black, turn = WHITE) {
  const s = newGame(game, {});
  s.cells.fill(0);
  for (const [q, r] of white) s.cells[at(s, q, r)] = WHITE;
  for (const [q, r] of black) s.cells[at(s, q, r)] = BLACK;
  s.turn = turn;
  return s;
}
function at(s, q, r) {
  const id = s.board.at(q, r);
  assert.ok(id >= 0, `no point at ${q},${r}`);
  return id;
}
const row = (r, q0, q1) => Array.from({ length: q1 - q0 + 1 }, (_, i) => [q0 + i, r]);

test("the board: 120 points, birds inward from the corners, colors alternating", () => {
  const s = newGame(game, {});
  assert.equal(s.board.size, 127 - 7);
  assert.equal(s.board.at(0, 0), -1, "the centre is removed");
  assert.equal(s.board.at(6, 0), -1, "corners are removed");
  assert.equal(s.cells[at(s, 5, 0)], WHITE);
  assert.equal(s.cells[at(s, 5, -5)], BLACK);
  assert.equal(s.cells[at(s, 0, -5)], WHITE);
  assert.equal(s.cells.filter((c) => c === WHITE).length, 3);
  assert.equal(s.cells.filter((c) => c === BLACK).length, 3);
  assert.equal(game.toMove(s), WHITE);
  for (const side of [5, 6, 8]) assert.equal(newGame(game, { side }).board.size, 3 * side * (side - 1) + 1 - 7);
});

test("place: not next to a friendly bird, and reachable from one over empty points", () => {
  // White's wall along row 2 cuts the board; Black only below it.
  const s = position(row(2, -6, 4), [[0, 5]], BLACK);
  const moves = keys(game.legalMoves(s));
  assert.ok(moves.has(moveKey([at(s, -2, 5)])), "an empty point below the wall");
  assert.ok(!moves.has(moveKey([at(s, 1, 5)])), "next to Black's bird");
  assert.ok(!moves.has(moveKey([at(s, 0, -3)])), "above the wall: no open path");
  const white = keys(game.legalMoves(position(row(2, -6, 4), [[0, 5]], WHITE)));
  assert.ok(white.has(moveKey([at(s, 0, -3)])) && white.has(moveKey([at(s, -2, 5)])));
  assert.ok(!white.has(moveKey([at(s, 0, 3)])), "next to the wall");
});

test("move: a bird or a row flies over empty points to join another flock", () => {
  const s = position([[-3, 2], [-2, 2], [1, 2], [3, -3]], [[0, -4]]);
  const moves = keys(game.legalMoves(s));
  const a = at(s, -3, 2), b = at(s, -2, 2);
  // East by 2: the row lands on (-1, 2), (0, 2), next to (1, 2). Either end first.
  assert.ok(moves.has(moveKey([a, b, at(s, 0, 2)])));
  assert.ok(moves.has(moveKey([b, a, at(s, -1, 2)])));
  // East by 1 joins nothing; east by 3 would land on (1, 2).
  assert.ok(!moves.has(moveKey([a, b, at(s, -1, 2)])));
  assert.ok(!moves.has(moveKey([a, b, at(s, 1, 2)])));
  // (-2, 2) alone could reach (0, 2), but that splits it from (-3, 2).
  assert.ok(!moves.has(moveKey([b, at(s, 0, 2)])));
  // The search sees one of the two forms.
  const search = keys(generate(s, false));
  assert.ok(search.has(moveKey([a, b, at(s, 0, 2)])) !== search.has(moveKey([b, a, at(s, -1, 2)])));

  game.applyMove(s, [b, a, at(s, -1, 2)]);
  for (const [q, r] of [[-1, 2], [0, 2], [1, 2]]) assert.equal(s.cells[at(s, q, r)], WHITE);
  assert.equal(s.cells[a], 0);
  assert.equal(s.cells[b], 0);
  assert.equal(game.toMove(s), BLACK);
});

test("move: a part of a flock may move if the flock stays whole and grows", () => {
  // A line of three, (-1, 2), (0, 2), (1, 2), and a bird at (-1, 4).
  // (1, 2) steps to (0, 3): still next to (0, 2), and now next to (-1, 4).
  // The middle bird cannot leave without splitting the line.
  const s = position([[-1, 2], [0, 2], [1, 2], [-1, 4]], [[0, -4]]);
  const moves = game.legalMoves(s);
  assert.ok(keys(moves).has(moveKey([at(s, 1, 2), at(s, 0, 3)])));
  assert.ok(!moves.some((m) => Array.isArray(m) && m.length === 2 && m[0] === at(s, 0, 2)));
});

test("uniting all your birds wins, even if the move separates the opponent", () => {
  // White's row 3 has a gap at (0, 3); (0, 5) flies there and closes it.
  const s = position([...row(3, -6, 3).filter(([q]) => q !== 0), [0, 5]], [[-2, -2], [-3, 5]]);
  const fill = [at(s, 0, 5), at(s, 0, 3)];
  assert.ok(keys(game.legalMoves(s)).has(moveKey(fill)), "joins both halves");
  game.applyMove(s, fill);
  assert.deepEqual(game.outcome(s), { winner: WHITE });
  assert.deepEqual(game.legalMoves(s), []);
});

test("separating the opponent: the mover keeps one region, the rest are removed", () => {
  const s = position([...row(3, -6, 3).filter(([q]) => q !== 0), [0, 5], [-4, -1]], [[-2, -2], [2, -2], [-3, 5]]);
  game.applyMove(s, [at(s, 0, 5), at(s, 0, 3)]);
  assert.equal(game.outcome(s), null);
  assert.equal(s.phase, "choose");
  assert.equal(game.toMove(s), WHITE, "the choice is White's");
  // Any black bird may be clicked; the search sees one per region.
  assert.equal(game.legalMoves(s).length, 3);
  assert.equal(generate(s, false).length, 2);
  const before = game.clone(s);
  const info = game.applyMove(s, [at(s, 2, -2)]);
  assert.deepEqual(info.removed, [at(s, -3, 5)]);
  assert.equal(s.cells[at(s, -2, -2)], BLACK);
  assert.equal(s.cells[at(s, -3, 5)], 0);
  assert.equal(game.outcome(s), null);
  assert.equal(game.toMove(s), BLACK);
  assert.equal(describeMove(game, before, [at(before, 2, -2)], info), `keeps ${s.board.cells[at(s, 2, -2)].tags.name} ×1`);
});

test("a choice that leaves the opponent one flock loses at once", () => {
  const s = position([...row(3, -6, 3).filter(([q]) => q !== 0), [0, 5], [-4, -1]], [[-2, -2], [2, -2], [-3, 5]]);
  game.applyMove(s, [at(s, 0, 5), at(s, 0, 3)]);
  game.applyMove(s, [at(s, -3, 5)]);
  assert.deepEqual(game.outcome(s), { winner: BLACK });
});

test("passing: forced or optional, and two passes in a row draw", () => {
  const s = newGame(game, {});
  assert.ok(!game.legalMoves(s).includes("pass"), "no pass with a shared region to place in");
  game.applyMove(s, "pass");   // applied directly, as after a forced pass
  game.applyMove(s, "pass");
  assert.deepEqual(game.outcome(s), { winner: 0 });

  // Black's wall on row 3 and a black bird walled in by White above it:
  // no flock can move, and every placement (below the wall) is out of
  // White's reach, so Black may pass.
  const around = [[1, -3], [1, -4], [0, -4], [-1, -3], [-1, -2], [0, -2]];
  const t = position([...row(2, -6, 4), ...around], [...row(3, -6, 3), [0, -3]], BLACK);
  const moves = game.legalMoves(t);
  assert.ok(moves.includes("pass"));
  assert.ok(moves.some((m) => Array.isArray(m) && m.length === 1));
  assert.ok(!moves.some((m) => Array.isArray(m) && m.length > 1));
});

test("log text for rows", () => {
  const s = position([[-3, 2], [-2, 2], [1, 2]], [[0, -4]]);
  const n = (q, r) => s.board.cells[at(s, q, r)].tags.name;
  const move = [at(s, -2, 2), at(s, -3, 2), at(s, -1, 2)];
  assert.equal(describeMove(game, s, move, null), `${n(-2, 2)}:${n(-3, 2)}–${n(0, 2)}:${n(-1, 2)}`);
});

// Brute force: every row of p's birds, every direction and distance over
// empty points; legal if the old flock's other birds and the moved ones end
// in one flock larger than the old one.
function bruteFlights(s, p) {
  const { board, cells } = s;
  const flockAt = (cs, id) => {
    const seen = new Set([id]), stack = [id];
    while (stack.length) for (const n of board.neighbours[stack.pop()]) if (cs[n] === p && !seen.has(n)) { seen.add(n); stack.push(n); }
    return seen;
  };
  const out = new Set();
  for (let a = 0; a < cells.length; a++) {
    if (cells[a] !== p) continue;
    for (let d = 0; d < 6; d++) {
      const rowCells = [a];
      for (;;) {
        const old = flockAt(cells, a);
        for (let dir = 0; dir < 6; dir++) {
          for (let n = 1; ; n++) {
            const to = rowCells.map((id) => { for (let i = 0; i < n && id >= 0; i++) id = board.step(id, dir); return id; });
            const path = rowCells.flatMap((id) => { const ps = []; for (let i = 0; i < n; i++) ps.push(id = board.step(id, dir)); return ps; });
            if (path.some((id) => id < 0 || (cells[id] && !rowCells.includes(id)))) break;
            const cs = cells.slice();
            for (const id of rowCells) cs[id] = 0;
            for (const id of to) cs[id] = p;
            const now = flockAt(cs, to[0]);
            const rest = [...old].filter((id) => !rowCells.includes(id));
            if (now.size > old.size && rest.every((id) => now.has(id))) out.add([...rowCells].sort((x, y) => x - y).join(",") + ">" + to.slice().sort((x, y) => x - y).join(","));
          }
        }
        const next = board.step(rowCells[rowCells.length - 1], d);
        if (next < 0 || cells[next] !== p) break;
        rowCells.push(next);
      }
    }
  }
  return out;
}

test("flock moves match a brute-force search on random positions", async () => {
  const { flights } = internals;
  const { seededRng } = await import("../common/rng.js");
  for (let seed = 1; seed <= 6; seed++) {
    const rng = seededRng(seed);
    const s = newGame(game, {});
    for (let ply = 0; ply < 200 && !game.outcome(s); ply++) {
      if (s.phase === "play" && ply % 5 === 0) {
        const fast = new Set(flights(s, s.turn).map(({ row, to }) =>
          [...row].sort((x, y) => x - y).join(",") + ">" + [...to].sort((x, y) => x - y).join(",")));
        assert.deepEqual(fast, bruteFlights(s, s.turn), `seed ${seed} ply ${ply}`);
      }
      const moves = game.legalMoves(s);
      game.applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
  }
});
