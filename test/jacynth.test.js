import { test } from "node:test";
import assert from "node:assert/strict";
import game from "../games/jacynth/game.js";
import { CELLS, districts, mayClaim, openCells } from "../games/jacynth/city.js";
import { DECK } from "../common/decktet/deck.js";
import { CHANCE, newGame, sampleChance } from "../common/engine.js";
import { seededRng } from "../common/rng.js";

const card = (id) => DECK.findIndex((c) => c.id === id);
const cell = (name) => (Number(name[1]) - 1) * 6 + "abcdef".indexOf(name[0]);

// A city from { cell: card } and { cell: player }.
function city(cards, tokens = {}) {
  const out = { cards: new Int8Array(CELLS).fill(-1), tokens: new Int8Array(CELLS) };
  for (const [at, id] of Object.entries(cards)) out.cards[cell(at)] = card(id);
  for (const [at, p] of Object.entries(tokens)) out.tokens[cell(at)] = p;
  return out;
}
const survey = ({ cards, tokens }) => districts(cards, tokens);

function dealt(options, rng) {
  const s = newGame(game, options);
  while (s.phase === "deal") game.applyMove(s, sampleChance(game, s, rng));
  return s;
}

test("the starting layouts", () => {
  const at = (start) => {
    const s = dealt({ start }, seededRng(1));
    assert.deepEqual(s.hands.map((h) => h.length), [0, 3, 3]);
    return Array.from(s.cards).flatMap((c, i) => (c < 0 ? [] : [s.board.cells[i].tags.name])).sort();
  };
  assert.deepEqual(at("razeway"), ["a6", "b5", "c4", "d3", "e2", "f1"]);
  assert.deepEqual(at("towers"), ["b2", "b5", "e2", "e5"]);
  assert.deepEqual(at("oldcity"), ["a4", "b2", "c6", "d1", "e5", "f3"]);
});

test("a district joins cards of a suit along edges, not diagonals or gaps", () => {
  const { size, at } = survey(city({ a1: "sailor", b1: "mill", b2: "cave", c3: "sea", e1: "origin" }));
  assert.equal(size[at[cell("a1") * 2]], 3);           // Waves: Sailor, Mill, Cave
  assert.equal(size[at[cell("a1") * 2 + 1]], 2);       // Leaves: Sailor, Mill
  assert.equal(size[at[cell("c3") * 2]], 1);
  assert.equal(size[at[cell("e1") * 2]], 1);
});

test("a lone number card is worth two points, a lone Crown one", () => {
  assert.equal(survey(city({ a1: "sailor" }, { a1: 1 })).scores[1], 2);
  assert.equal(survey(city({ a1: "sea" }, { a1: 1 })).scores[1], 1);
});

test("the highest ranked card with a token controls a joined district", () => {
  // The booklet's example: 8 of Moons and Suns against the Crown of Moons.
  const s = city({ a1: "diplomat", b1: "forest", c1: "huntress", a2: "castle" }, { a1: 1, c1: 2 });
  assert.deepEqual(survey(s).scores, [0, 2, 3]);       // Suns to 1, Moons to 2
});

test("two tokens in a district do not add up", () => {
  const s = city({ a1: "ace-of-moons", b1: "author", c1: "journey" }, { a1: 1, b1: 1, c1: 2 });
  const { owner, at } = survey(s);
  assert.equal(owner[at[cell("a1") * 2]], 2);          // 3 beats 2 and Ace
});

test("a card in any district of the opponent's cannot be claimed", () => {
  const s = city({ a1: "huntress", b1: "diplomat", c1: "bard", d1: "author" }, { a1: 2 });
  const d = survey(s);
  const may = (at, p) => mayClaim(s.cards, s.tokens, d, cell(at), p);
  assert.equal(may("b1", 1), false);                   // its Suns are open, its Moons are not
  assert.equal(may("c1", 1), true);
  assert.equal(may("b1", 2), true);                    // in one's own district
  assert.equal(may("a1", 2), false);                   // has a token
  assert.equal(may("f6", 1), false);
});

test("a turn is a card, a token or none, and a draw", () => {
  const rng = seededRng(2);
  const s = dealt({}, rng);
  assert.equal(game.toMove(s), 1);
  assert.equal(game.legalMoves(s).length, 3 * openCells(s.cards).length);
  game.applyMove(s, game.legalMoves(s)[0]);
  assert.equal(s.phase, "token");
  game.applyMove(s, [s.fresh]);
  assert.deepEqual(s.left, [0, 3, 4]);
  assert.equal(game.toMove(s), CHANCE);
  game.applyMove(s, sampleChance(game, s, rng));
  assert.equal(s.hands[1].length, 3);
  assert.equal(game.toMove(s), 2);
});

test("the city fills with the whole deck, with equal turns", () => {
  for (const start of ["razeway", "towers", "oldcity"]) {
    const rng = seededRng(4);
    const s = dealt({ start }, rng);
    const plays = [0, 0, 0];
    while (!game.outcome(s)) {
      if (s.phase === "play") plays[s.turn]++;
      const legal = game.legalMoves(s);
      game.applyMove(s, legal[Math.floor(rng() * legal.length)]);
      assert.ok(s.left[1] >= 0 && s.left[2] >= 0);
    }
    assert.equal(new Set(s.cards).size, 36);
    assert.equal(plays[1], plays[2]);
  }
});

test("draws stay out of the log", () => {
  const s = dealt({}, seededRng(2));
  assert.equal(game.moveText({ ...s, phase: "draw" }, "draw:3"), "");
});

test("the AI allows for the card in the opponent's hand", () => {
  // With one card each and no tokens left, the opponent's reply is forced.
  let mattered = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seededRng(seed);
    const s = dealt({}, rng);
    while (s.phase !== "play" || s.deck.length || s.hands[1].length + s.hands[2].length > 2) {
      const legal = game.legalMoves(s);
      game.applyMove(s, legal[Math.floor(rng() * legal.length)]);
    }
    if (s.left[1] || s.left[2]) continue;
    const lead = (move) => {
      const end = game.clone(s);
      game.applyMove(end, move);
      game.applyMove(end, game.legalMoves(end)[0]);
      const { scores } = districts(end.cards, end.tokens);
      return scores[1] - scores[2];
    };
    const leads = game.legalMoves(s).map(lead);
    if (leads[0] !== leads.at(-1)) mattered++;
    assert.equal(lead(game.aiMove(s, { timeMs: Infinity, iterations: 20, rng })), Math.max(...leads));
  }
  assert.ok(mattered > 3);
});

test("the AI beats random play", () => {
  for (const seed of [1, 2, 3, 4]) {
    const rng = seededRng(seed);
    const s = dealt({}, rng);
    const me = 1 + (seed % 2);
    while (!game.outcome(s)) {
      const legal = game.legalMoves(s);
      game.applyMove(s, game.toMove(s) === me ? game.aiMove(s, { timeMs: Infinity, iterations: 80, rng })
        : legal[Math.floor(rng() * legal.length)]);
    }
    assert.equal(game.outcome(s).winner, me);
  }
});
