import assert from "node:assert/strict";
import test from "node:test";
import { playerName } from "./validate.js";

test("playerName trims and accepts a short name", () => {
  assert.equal(playerName("  Cam  "), "Cam");
});

test("playerName rejects an empty or oversized name", () => {
  assert.throws(() => playerName("   "), /1 to 14/);
  assert.throws(() => playerName("x".repeat(15)), /1 to 14/);
  assert.throws(() => playerName(4), /string/);
});
