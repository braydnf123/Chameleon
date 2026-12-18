export { GameError } from "./errors.js";
export { sequenceRng, type Rng } from "./rng.js";
export { assignRoles, type Roles } from "./roles.js";
export {
  firstMaxIndex,
  JURY_POINTS,
  PAIR_POINTS,
  scoreRound,
  standings,
  WIN_POINTS,
  winners,
  type Player,
  type PointGain,
} from "./scoring.js";
export {
  act,
  DISCUSSION_MS,
  hostView,
  playerView,
  QUESTION_MS,
  RESPONSE_MS,
  startGame,
  type Action,
  type Board,
  type Game,
  type Outcome,
  type Phase,
  type Seat,
} from "./engine.js";

/**
 * `chameleon.py` is a script, not a set of functions. These are the blocks
 * the engine preserves. Timers and private prompts are the locked multiplayer
 * rules layered on that script.
 */
export const PYTHON_MAP = {
  Player: "Player",
  "role selection": "assignRoles",
  "question writing and vote": "submitQuestion, voteQuestion, firstMaxIndex",
  "response writing and shuffle": "submitResponse",
  "response vote and tie": "voteResponse",
  "plus 500 or plus 1000": "scoreRound",
  "first to 3000": "winners",
  scoreboard: "standings",
  "enter or q": "continue, quit",
} as const;

export const RULES_STATUS = "ready" as const;
