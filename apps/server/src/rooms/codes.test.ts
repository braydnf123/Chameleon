import assert from "node:assert/strict";
import test from "node:test";
import { ROOM_ALPHABET, makeRoomCode } from "./codes.js";

test("room codes are 4 letters without I or O", () => {
  for (let i = 0; i < 20; i += 1) {
    const code = makeRoomCode();
    assert.match(code, /^[A-Z]{4}$/);
    assert.equal(/[IO]/.test(code), false);
    for (const letter of code)
      assert.equal(ROOM_ALPHABET.includes(letter), true);
  }
});
