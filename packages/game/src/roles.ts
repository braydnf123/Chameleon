import { GameError } from "./errors.js";
import type { Rng } from "./rng.js";

export type Roles = {
  target: string;
  chameleon: string;
  jury: string[];
};

/**
 * Python picks a target, then keeps drawing until the chameleon is someone else.
 * Jury is everyone remaining, in seating order.
 */
export function assignRoles(names: readonly string[], rng: Rng): Roles {
  const target = names[rng.int(names.length - 1)];
  if (!target) throw new GameError("A game needs players.");
  let chameleon = target;
  for (let attempt = 0; attempt < 32 && chameleon === target; attempt += 1) {
    const drawn = names[rng.int(names.length - 1)];
    if (!drawn) throw new GameError("A game needs players.");
    chameleon = drawn;
  }
  if (chameleon === target)
    throw new GameError("Could not choose a chameleon.");
  return {
    target,
    chameleon,
    jury: names.filter((name) => name !== target && name !== chameleon),
  };
}
