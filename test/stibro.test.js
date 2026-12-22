import { test } from "node:test";
import assert from "node:assert/strict";
import game, { internals } from "../games/stibro/game.js";
import { components } from "../common/board/graph.js";
import { newGame } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const { BLACK, WHITE, buildBoard, legal, legalCells, play, winningCells, winningLoop } = internals;

const AROUND = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const at = (s, [q, r]) => s.board.at(q, r);

// Steps from a set of cells to every cell.
function distances(board, from) {
  const dist = new Array(board.size).fill(Infinity);
  const queue = [...from];
  for (const c of from) dist[c] = 0;
  for (const c of queue) for (const n of board.neighbours[c]) if (dist[n] === Infinity) { dist[n] = dist[c] + 1; queue.push(n); }
  return dist;
}

// The rule read straight off the rules sheet: does p have a free group?
function hasFreeGroup(board, cells, p) {
  const inner = (q) => components(board, (id) => cells[id] === q).filter((g) => g.every((id) => board.neighbours[id].length === 6));
  const theirs = inner(3 - p);
  return inner(p).some((g) => {
    const dist = distances(board, g);
    return theirs.some((h) => h.every((id) => dist[id] > 2));
  });
}

function loopByFlood(board, cells, p) {
  const rim = board.cells.filter((c) => board.neighbours[c.id].length < 6 && cells[c.id] !== p).map((c) => c.id);
  const seen = new Set(rim);
  for (const c of seen) for (const n of board.neighbours[c]) if (cells[n] !== p) seen.add(n);
  return cells.some((v, id) => v !== p && !seen.has(id));
}

// A position by rows of the rules sheet's diagrams (B, W, x: barred, .), read
// into a state by placing the stones without regard to turns.
function diagram(rows) {
  const size = (rows.length + 1) / 2;
  const board = buildBoard(size);
  const s = game.initialState(board, { size });
  const text = rows.join("").replace(/ /g, "");
  assert.equal(text.length, board.size);
  const barred = [];
  [...text].forEach((ch, id) => {
    if (ch === "x") barred.push(id);
    if (ch !== "B" && ch !== "W") return;
    const p = ch === "B" ? BLACK : WHITE;
    s.cells[id] = p;
    s.placed++;
  });
  // Groups by hand, as play() would have joined them.
  for (const p of [BLACK, WHITE]) {
    for (const g of components(board, (id) => s.cells[id] === p)) {
      for (const id of g) s.parent[id] = g[0];
      s.edge[g[0]] = g.some((id) => board.rim[id]) ? 1 : 0;
    }
  }
  return { s, barred };
}

const barredFor = (s, p) => {
  const open = new Set(legalCells(s, p));
  return [...s.cells.keys()].filter((id) => !s.cells[id] && !open.has(id));
};

test("rules sheet, example 1: White may not bring the only free groups together", () => {
  const { s, barred } = diagram([
    ". . . .",
    ". . . . .",
    ". B W B . .",
    ". B . x . . .",
    ". . x W . .",
    ". . . . .",
    ". . . .",
  ]);
  assert.equal(barred.length, 2);
  assert.deepEqual(barredFor(s, WHITE), barred);
});

test("rules sheet, example 2: with several free groups White may play anywhere", () => {
  const { s } = diagram([
    ". . . .",
    ". . . . .",
    ". B W B . .",
    ". B . . . B .",
    ". . . W . .",
    ". W . . .",
    ". . . .",
  ]);
  assert.deepEqual(barredFor(s, WHITE), []);
});

test("rules sheet, example 3: Black may not join the only free group to the edge", () => {
  const { s, barred } = diagram([
    "x x . .",
    "x B . . .",
    "x B . . . .",
    ". . W . . W .",
    ". W . . W .",
    "W B B . .",
    ". . . .",
  ]);
  assert.equal(barred.length, 4);
  assert.deepEqual(barredFor(s, BLACK), barred);
});

test("opening moves: off the edge, then two cells away from Black's stone", () => {
  const s = newGame(game, { size: 7 });
  assert.equal(game.legalMoves(s).length, 91);
  game.applyMove(s, [at(s, [0, 0])]);
  assert.equal(game.legalMoves(s).filter(Array.isArray).length, 91 - 19);
  // On the smallest board White has a reply wherever Black opens.
  for (const [x] of game.legalMoves(newGame(game, { size: 5 }))) {
    const t = newGame(game, { size: 5 });
    game.applyMove(t, [x]);
    assert.ok(game.legalMoves(t).filter(Array.isArray).length);
  }
  // From the third stone on, the edge is open.
  game.applyMove(s, [at(s, [3, 0])]);
  assert.ok(legal(s, at(s, [0, -6]), BLACK));
});

test("random games agree with the rules read literally, and end in a loop", () => {
  const rng = seededRng(11);
  let barred = 0;
  for (let g = 0; g < 40; g++) {
    const s = newGame(game, { size: 5 + (g % 2) });
    const { board } = s;
    while (s.winner === null) {
      const p = s.turn, open = legalCells(s, p);
      assert.ok(open.length, "no legal move");
      if (s.placed) {
        for (let x = 0; x < board.size; x++) {
          if (s.cells[x]) continue;
          const cells = [...s.cells];
          cells[x] = p;
          const ok = hasFreeGroup(board, cells, BLACK) && hasFreeGroup(board, cells, WHITE);
          assert.equal(open.includes(x), ok);
          if (!ok) barred++;
        }
      }
      const x = open[Math.floor(rng() * open.length)];
      play(s, x);
      assert.equal(s.winner === p, loopByFlood(board, [...s.cells], p));
    }
  }
  assert.ok(barred > 100, `${barred} barred placements`);
});

test("there is a legal move even when each player leaves the other the fewest", () => {
  const rng = seededRng(5);
  for (let g = 0; g < 6; g++) {
    const s = newGame(game, { size: 5 });
    while (s.winner === null) {
      const open = legalCells(s, s.turn);
      assert.ok(open.length);
      let best = null;
      for (const x of open) {
        const t = game.clone(s);
        const won = play(t, x);
        const score = (won ? 1000 : legalCells(t, t.turn).length) + rng();
        if (!best || score < best.score) best = { x, score };
      }
      play(s, best.x);
    }
  }
});

// Plays Black's stones in turn, White answering in a far corner.
function blackLoop(s, blacks, whites) {
  blacks.forEach((c, i) => {
    assert.ok(legal(s, at(s, c), BLACK));
    game.applyMove(s, [at(s, c)]);
    if (s.winner === null && i < whites.length) {
      assert.ok(legal(s, at(s, whites[i]), WHITE));
      game.applyMove(s, [at(s, whites[i])]);
    }
  });
}
const FAR = [[4, 0], [4, 1], [3, 2], [5, -1], [5, -3], [4, -4], [2, 4]];

test("a loop round an empty cell wins, round one's own stone alone does not", () => {
  let s = newGame(game, { size: 7 });
  const west = AROUND.map(([q, r]) => [q - 3, r]);
  blackLoop(s, west, FAR);
  assert.equal(s.winner, BLACK);
  assert.deepEqual(winningLoop(s).sort((a, b) => a - b), west.map((c) => at(s, c)).sort((a, b) => a - b));
  // Its centre filled first.
  s = newGame(game, { size: 7 });
  blackLoop(s, [[-3, 0], ...west], FAR);
  assert.equal(s.winner, null);
});

test("a loop round an enemy stone wins, and the marked loop leaves out spurs", () => {
  const s = newGame(game, { size: 7 });
  const west = AROUND.map(([q, r]) => [q - 3, r]);
  blackLoop(s, [[-1, -1], ...west], [[4, 0], [-3, 0], ...FAR.slice(1)]);
  assert.equal(s.winner, BLACK);
  assert.equal(winningLoop(s).length, 6);
});

test("a stone may not close a loop if it leaves no free group", () => {
  // Five stones round the centre, the gap at (1, 0) two steps from White's
  // only group off the edge.
  const five = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  const s = newGame(game, { size: 7 });
  blackLoop(s, five, [[3, 0], [-6, 0], [-6, 1], [-6, 2], [-6, 3]]);
  const gap = at(s, [1, 0]);
  assert.equal(s.turn, BLACK);
  assert.ok(loopByFlood(s.board, Object.assign([...s.cells], { [gap]: BLACK }), BLACK));
  assert.equal(legal(s, gap, BLACK), false);
  assert.deepEqual(winningCells(s, BLACK), []);
  // With another free group of Black's, the same stone wins.
  game.applyMove(s, [at(s, [-4, -1])]);
  game.applyMove(s, [at(s, [-6, 4])]);
  assert.deepEqual(winningCells(s, BLACK), [gap]);
});

test("the swap recolors Black's opening stone, and play goes on", () => {
  const s = newGame(game, { size: 7 });
  game.applyMove(s, [at(s, [0, 0])]);
  game.applyMove(s, "swap");
  assert.equal(s.cells[at(s, [0, 0])], WHITE);
  assert.equal(game.toMove(s), BLACK);
  assert.equal(game.legalMoves(s).length, 91 - 19);
  game.applyMove(s, [at(s, [3, 0])]);
  assert.equal(game.legalMoves(s).filter((m) => m === "swap").length, 0);
});

test("the AI takes a win, and blocks a single threat", () => {
  const s = newGame(game, { size: 7 });
  const west = AROUND.map(([q, r]) => [q - 3, r]);
  blackLoop(s, west.slice(0, 5), FAR);
  assert.equal(game.toMove(s), BLACK);
  assert.deepEqual(game.aiMove(s), [at(s, west[5])]);
  game.applyMove(s, [at(s, [0, 5])]);
  assert.deepEqual(game.aiMove(s), [at(s, west[5])]);
});
