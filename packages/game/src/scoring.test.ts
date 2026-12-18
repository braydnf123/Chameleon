import assert from "node:assert/strict";
import test from "node:test";
import { firstMaxIndex, scoreRound, standings, winners } from "./scoring.js";

test("a tied vote keeps the earliest slot, matching list.index(max)", () => {
  assert.equal(firstMaxIndex([2, 2, 1]), 0);
  assert.equal(firstMaxIndex([1, 3, 3]), 1);
  assert.equal(firstMaxIndex([0, 0, 4]), 2);
});

test("a correct guess gives each juror 500 and nobody else", () => {
  const scored = scoreRound(
    [
      { name: "Ada", points: 0 },
      { name: "Ben", points: 100 },
      { name: "Cam", points: 0 },
    ],
    "Ben",
    "Cam",
    true,
  );
  assert.deepEqual(scored.gains, [{ name: "Ada", points: 500 }]);
  assert.equal(scored.players[0]?.points, 500);
  assert.equal(scored.players[1]?.points, 100);
  assert.equal(scored.players[2]?.points, 0);
});

test("a miss gives the target and the chameleon 1000 each", () => {
  const scored = scoreRound(
    [
      { name: "Ada", points: 0 },
      { name: "Ben", points: 0 },
      { name: "Cam", points: 0 },
    ],
    "Ben",
    "Cam",
    false,
  );
  assert.deepEqual(scored.gains, [
    { name: "Ben", points: 1000 },
    { name: "Cam", points: 1000 },
  ]);
});

test("3000 ends the game, a higher score beats a lower one, and a tie shares", () => {
  assert.equal(
    winners([
      { name: "Ada", points: 2500 },
      { name: "Ben", points: 2000 },
    ]),
    null,
  );
  assert.deepEqual(
    winners([
      { name: "Ada", points: 3000 },
      { name: "Ben", points: 4000 },
      { name: "Cam", points: 3000 },
    ]),
    ["Ben"],
  );
  assert.deepEqual(
    winners([
      { name: "Ada", points: 3000 },
      { name: "Ben", points: 1000 },
      { name: "Cam", points: 3000 },
    ]),
    ["Ada", "Cam"],
  );
});

test("standings sort by points and keep seating order when points match", () => {
  assert.deepEqual(
    standings([
      { name: "Ada", points: 500 },
      { name: "Ben", points: 1000 },
      { name: "Cam", points: 500 },
    ]).map((player) => player.name),
    ["Ben", "Ada", "Cam"],
  );
});
