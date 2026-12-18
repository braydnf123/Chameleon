import { randomInt } from "node:crypto";

export const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export function makeRoomCode(): string {
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    code += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
  }
  return code;
}
