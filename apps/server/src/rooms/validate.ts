import { HttpError } from "../http/errors.js";

export function playerName(input: unknown): string {
  if (typeof input !== "string")
    throw new HttpError(400, "Name must be a string.");
  const name = input.trim();
  if ([...name].length < 1 || [...name].length > 14) {
    throw new HttpError(400, "Name must be 1 to 14 characters.");
  }
  if (/[\u0000-\u001F]/.test(name)) {
    throw new HttpError(400, "Name has invalid characters.");
  }
  return name;
}

export function nameKey(name: string): string {
  return name.toLowerCase();
}
