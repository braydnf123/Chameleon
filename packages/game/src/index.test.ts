import assert from "node:assert/strict";
import test from "node:test";
import { PYTHON_MAP, RULES_STATUS } from "./index.js";

test("the rules package maps the Python script and is ready", () => {
  assert.equal(RULES_STATUS, "ready");
  assert.equal(PYTHON_MAP.Player, "Player");
  assert.equal(PYTHON_MAP["first to 3000"], "winners");
});
