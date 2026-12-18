import { randomInt } from "node:crypto";
import {
  act,
  GameError,
  hostView,
  playerView,
  startGame,
  type Action,
  type Board,
  type Game,
  type Rng,
  type Seat,
} from "@chameleon/game";

export type Spectator = { spectator: true };
export type GamePayload = Board | Seat | Spectator | null;

export const liveRng: Rng = {
  int(maxInclusive: number) {
    return randomInt(0, maxInclusive + 1);
  },
};

export class GameTable {
  private readonly matches = new Map<string, Game>();

  constructor(private readonly rng: Rng = liveRng) {}

  blocksLeave(code: string): boolean {
    const game = this.matches.get(code);
    return game !== undefined && game.phase !== "finished";
  }

  clear(code: string) {
    this.matches.delete(code);
  }

  clearAll() {
    this.matches.clear();
  }

  current(code: string): Game | undefined {
    return this.matches.get(code);
  }

  restore(code: string, value: unknown): boolean {
    if (!isGame(value)) return false;
    this.matches.set(code, value);
    return true;
  }

  start(code: string, names: readonly string[], now: number): Game {
    if (this.matches.has(code)) {
      throw new GameError("The game has already started.");
    }
    const game = startGame(names, now, this.rng);
    this.matches.set(code, game);
    return game;
  }

  act(code: string, action: Action, now: number): Game {
    const game = this.matches.get(code);
    if (!game) throw new GameError("The game has not started.");
    const next = act(game, action, now, this.rng);
    this.matches.set(code, next);
    return next;
  }

  /** Room codes whose deadline just moved the phase. */
  tick(now: number): string[] {
    const changed: string[] = [];
    for (const [code, game] of this.matches) {
      if (game.deadline === null || now < game.deadline) continue;
      this.matches.set(code, act(game, { type: "tick" }, now, this.rng));
      changed.push(code);
    }
    return changed;
  }

  payload(
    code: string,
    role: "host" | "player",
    name: string | null,
  ): GamePayload {
    const game = this.matches.get(code);
    if (!game) return null;
    if (role === "host") return hostView(game);
    if (!name) return { spectator: true };
    try {
      return playerView(game, name);
    } catch (error) {
      if (error instanceof GameError) return { spectator: true };
      throw error;
    }
  }
}

const PHASES = new Set([
  "questions",
  "questionVote",
  "responses",
  "discussion",
  "responseVote",
  "scoreboard",
  "finished",
]);

function isGame(value: unknown): value is Game {
  if (!value || typeof value !== "object") return false;
  const game = value as Game;
  return (
    typeof game.phase === "string" &&
    PHASES.has(game.phase) &&
    Array.isArray(game.players) &&
    typeof game.target === "string" &&
    typeof game.chameleon === "string"
  );
}
