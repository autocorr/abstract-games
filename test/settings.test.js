import { test } from "node:test";
import assert from "node:assert/strict";
import { encodePlayers, decodePlayers, hashFor } from "../common/ui/settings.js";

const game = { players: { 1: { name: "Black" }, 2: { name: "White" } } };

test("encodePlayers: null for the default players, else a letter per player", () => {
  assert.equal(encodePlayers(game, { 1: "human", 2: "ai" }), null);
  assert.equal(encodePlayers(game, { 1: "human", 2: "human" }), "hh");
  assert.equal(encodePlayers(game, { 1: "ai", 2: "human" }), "ah");
  const allHuman = { ...game, defaultPlayers: { 1: "human", 2: "human" } };
  assert.equal(encodePlayers(allHuman, { 1: "human", 2: "human" }), null);
  assert.equal(encodePlayers(allHuman, { 1: "human", 2: "ai" }), "ha");
});

test("decodePlayers reads a code and ignores a garbled one", () => {
  assert.deepEqual(decodePlayers(game, "hh"), { 1: "human", 2: "human" });
  assert.deepEqual(decodePlayers(game, "ah"), { 1: "ai", 2: "human" });
  for (const bad of [null, "", "h", "hhh", "hx"]) assert.equal(decodePlayers(game, bad), null);
});

test("hashFor: options, players when not the default, the line, and at while reviewing", () => {
  const options = { size: 5 };
  const moves = [[3], [7, 8], "pass"];
  assert.equal(hashFor(game, { options, players: { 1: "human", 2: "ai" }, moves }), "#size=5&moves=3.7-8.pass");
  assert.equal(hashFor(game, { options, players: { 1: "human", 2: "human" }, moves, cursor: 1 }),
    "#size=5&players=hh&moves=3.7-8.pass&at=1");
  assert.equal(hashFor(game, { options: {}, players: { 1: "human", 2: "human" }, moves: [] }), "#players=hh&moves=");
});
