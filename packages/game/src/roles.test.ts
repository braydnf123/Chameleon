import assert from "node:assert/strict";
import test from "node:test";
import { GameError } from "./errors.js";
import { sequenceRng } from "./rng.js";
import { assignRoles } from "./roles.js";

test("roles follow the Python draw: target, then a different chameleon", () => {
  const roles = assignRoles(
    ["Ada", "Ben", "Cam", "Dee"],
    sequenceRng([0, 0, 2]),
  );
  assert.deepEqual(roles, {
    target: "Ada",
    chameleon: "Cam",
    jury: ["Ben", "Dee"],
  });
});

test("a draw that misses the target once still leaves seating order", () => {
  const roles = assignRoles(["Ada", "Ben", "Cam"], sequenceRng([1, 2]));
  assert.equal(roles.target, "Ben");
  assert.equal(roles.chameleon, "Cam");
  assert.deepEqual(roles.jury, ["Ada"]);
});

test("a stuck draw does not loop forever", () => {
  assert.throws(
    () => assignRoles(["Ada", "Ben"], sequenceRng(Array(40).fill(0))),
    GameError,
  );
});
