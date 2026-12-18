import { GameError } from "./errors.js";
import type { Rng } from "./rng.js";
import { assignRoles } from "./roles.js";
import {
  firstMaxIndex,
  scoreRound,
  standings,
  winners,
  type Player,
  type PointGain,
} from "./scoring.js";

export const QUESTION_MS = 60_000;
export const RESPONSE_MS = 120_000;
export const DISCUSSION_MS = 60_000;

export type Phase =
  | "questions"
  | "questionVote"
  | "responses"
  | "discussion"
  | "responseVote"
  | "scoreboard"
  | "finished";

export type Outcome =
  | { kind: "noQuestion"; target: string; chameleon: string }
  | {
      kind: "scored";
      question: string;
      shuffled: [string, string];
      guess: string;
      tie: boolean;
      correct: boolean;
      accused: string;
      target: string;
      chameleon: string;
      targetResponse: string;
      chameleonResponse: string;
      chameleonSlot: 0 | 1;
      gains: PointGain[];
    };

export type Game = {
  players: Player[];
  round: number;
  phase: Phase;
  target: string;
  chameleon: string;
  jury: string[];
  questions: Record<string, string>;
  ballot: string[];
  questionVotes: Record<string, number>;
  selectedQuestion: string | null;
  targetResponse: string | null;
  chameleonResponse: string | null;
  shuffled: [string, string] | null;
  chameleonSlot: 0 | 1 | null;
  responseVotes: Record<string, number>;
  deadline: number | null;
  outcome: Outcome | null;
  winners: string[] | null;
  end: "win" | "quit" | null;
};

export type Action =
  | { type: "submitQuestion"; player: string; text: string }
  | { type: "voteQuestion"; player: string; index: number }
  | { type: "submitResponse"; player: string; text: string }
  | { type: "voteResponse"; player: string; index: number }
  | { type: "endDiscussion" }
  | { type: "tick" }
  | { type: "continue" }
  | { type: "quit" };

export type Board = {
  phase: Phase;
  round: number;
  players: Player[];
  target: string;
  chameleon: string | null;
  deadline: number | null;
  ballot: string[] | null;
  question: string | null;
  responses: [string, string] | null;
  outcome: Outcome | null;
  winners: string[] | null;
  end: "win" | "quit" | null;
};

export type Seat = Board & {
  you: string;
  role: "target" | "chameleon" | "jury";
  yourQuestion: string | null;
  yourResponse: string | null;
  yourVote: number | null;
};

export function startGame(
  names: readonly unknown[],
  now: number,
  rng: Rng,
): Game {
  const clock = clockOf(now);
  const roster = playersFrom(names);
  return openRound(
    roster.map((name) => ({ name, points: 0 })),
    1,
    assignRoles(roster, rng),
    clock,
  );
}

export function act(game: Game, action: Action, now: number, rng: Rng): Game {
  const clock = clockOf(now);
  const next = structuredClone(game);
  switch (action.type) {
    case "submitQuestion":
      return submitQuestion(next, action.player, action.text);
    case "voteQuestion":
      return voteQuestion(next, action.player, action.index, clock);
    case "submitResponse":
      return submitResponse(next, action.player, action.text, clock, rng);
    case "voteResponse":
      return voteResponse(next, action.player, action.index, rng);
    case "endDiscussion":
      return endDiscussion(next);
    case "tick":
      return tick(next, clock, rng);
    case "continue":
      return continueGame(next, clock, rng);
    case "quit":
      return quitGame(next);
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}

export function hostView(game: Game): Board {
  const open = game.phase === "scoreboard" || game.phase === "finished";
  const cards =
    game.phase === "discussion" || game.phase === "responseVote" || open;
  const players = (open ? standings(game.players) : game.players).map(
    (player) => ({
      ...player,
    }),
  );
  return {
    phase: game.phase,
    round: game.round,
    players,
    target: game.target,
    chameleon: open ? game.chameleon : null,
    deadline: game.deadline,
    ballot: game.phase === "questionVote" ? [...game.ballot] : null,
    question:
      game.phase === "questions" || game.phase === "questionVote"
        ? null
        : game.selectedQuestion,
    responses:
      cards && game.shuffled ? [game.shuffled[0], game.shuffled[1]] : null,
    outcome: open && game.outcome ? structuredClone(game.outcome) : null,
    winners: game.winners ? [...game.winners] : null,
    end: game.end,
  };
}

export function playerView(game: Game, player: string): Seat {
  const you = seated(game, player);
  const votePool =
    game.phase === "responseVote" ? game.responseVotes : game.questionVotes;
  const yourVote =
    game.phase === "questionVote" || game.phase === "responseVote"
      ? (votePool[you] ?? null)
      : null;
  return {
    ...hostView(game),
    you,
    role:
      you === game.target
        ? "target"
        : you === game.chameleon
          ? "chameleon"
          : "jury",
    yourQuestion: game.questions[you] ?? null,
    yourResponse:
      you === game.target
        ? game.targetResponse
        : you === game.chameleon
          ? game.chameleonResponse
          : null,
    yourVote,
  };
}

function openRound(
  players: Player[],
  round: number,
  roles: ReturnType<typeof assignRoles>,
  now: number,
): Game {
  return {
    players,
    round,
    phase: "questions",
    target: roles.target,
    chameleon: roles.chameleon,
    jury: roles.jury,
    questions: {},
    ballot: [],
    questionVotes: {},
    selectedQuestion: null,
    targetResponse: null,
    chameleonResponse: null,
    shuffled: null,
    chameleonSlot: null,
    responseVotes: {},
    deadline: now + QUESTION_MS,
    outcome: null,
    winners: null,
    end: null,
  };
}

function submitQuestion(game: Game, player: string, text: unknown): Game {
  phase(game, "questions", "Questions are not open.");
  const name = jury(game, player);
  if (Object.hasOwn(game.questions, name))
    throw new GameError("You already submitted a question.");
  game.questions[name] = questionText(text);
  return game.jury.every((seat) => Object.hasOwn(game.questions, seat))
    ? lockQuestions(game)
    : game;
}

function voteQuestion(
  game: Game,
  player: string,
  index: unknown,
  now: number,
): Game {
  phase(game, "questionVote", "Question voting is not open.");
  const name = jury(game, player);
  if (Object.hasOwn(game.questionVotes, name))
    throw new GameError("You already voted.");
  game.questionVotes[name] = choice(index, game.ballot.length);
  return game.jury.every((seat) => Object.hasOwn(game.questionVotes, seat))
    ? openResponses(game, now)
    : game;
}

function submitResponse(
  game: Game,
  player: string,
  text: unknown,
  now: number,
  rng: Rng,
): Game {
  phase(game, "responses", "Responses are not open.");
  const name = pair(game, player);
  const answer = responseText(text);
  if (name === game.target) {
    if (game.targetResponse !== null)
      throw new GameError("You already answered.");
    game.targetResponse = answer;
  } else {
    if (game.chameleonResponse !== null)
      throw new GameError("You already answered.");
    game.chameleonResponse = answer;
  }
  if (game.targetResponse !== null && game.chameleonResponse !== null) {
    return lockResponses(game, now, rng);
  }
  return game;
}

function voteResponse(
  game: Game,
  player: string,
  index: unknown,
  rng: Rng,
): Game {
  phase(game, "responseVote", "Response voting is not open.");
  const name = jury(game, player);
  if (Object.hasOwn(game.responseVotes, name))
    throw new GameError("You already voted.");
  game.responseVotes[name] = choice(index, 2);
  return game.jury.every((seat) => Object.hasOwn(game.responseVotes, seat))
    ? resolveVotes(game, rng)
    : game;
}

function endDiscussion(game: Game): Game {
  phase(game, "discussion", "Discussion is not open.");
  return openResponseVote(game);
}

function tick(game: Game, now: number, rng: Rng): Game {
  if (game.deadline === null || now < game.deadline) return game;
  if (game.phase === "questions") return lockQuestions(game);
  if (game.phase === "responses") return lockResponses(game, now, rng);
  if (game.phase === "discussion") return openResponseVote(game);
  return game;
}

function continueGame(game: Game, now: number, rng: Rng): Game {
  phase(game, "scoreboard", "The next round is not open.");
  return openRound(
    game.players,
    game.round + 1,
    assignRoles(
      game.players.map((player) => player.name),
      rng,
    ),
    now,
  );
}

function quitGame(game: Game): Game {
  phase(game, "scoreboard", "The game can only be quit between rounds.");
  return { ...game, phase: "finished", end: "quit", deadline: null };
}

function lockQuestions(game: Game): Game {
  const ballot = game.jury.flatMap((name) => {
    const text = game.questions[name];
    return text === undefined ? [] : [text];
  });
  if (ballot.length === 0) {
    return {
      ...game,
      ballot,
      phase: "scoreboard",
      deadline: null,
      outcome: {
        kind: "noQuestion",
        target: game.target,
        chameleon: game.chameleon,
      },
    };
  }
  return { ...game, ballot, phase: "questionVote", deadline: null };
}

function openResponses(game: Game, now: number): Game {
  const counts = game.ballot.map(() => 0);
  for (const index of Object.values(game.questionVotes))
    counts[index] = (counts[index] ?? 0) + 1;
  return {
    ...game,
    selectedQuestion: game.ballot[firstMaxIndex(counts)] ?? "",
    phase: "responses",
    deadline: now + RESPONSE_MS,
  };
}

function lockResponses(game: Game, now: number, rng: Rng): Game {
  const chameleonResponse = game.chameleonResponse ?? "";
  const targetResponse = game.targetResponse ?? "";
  const shuffled: [string, string] = [chameleonResponse, targetResponse];
  const swapWith = rng.int(1) as 0 | 1;
  const moved = shuffled[1];
  shuffled[1] = shuffled[swapWith];
  shuffled[swapWith] = moved;
  return {
    ...game,
    targetResponse,
    chameleonResponse,
    shuffled,
    chameleonSlot: swapWith === 0 ? 1 : 0,
    phase: "discussion",
    deadline: now + DISCUSSION_MS,
  };
}

function openResponseVote(game: Game): Game {
  return { ...game, phase: "responseVote", deadline: null };
}

function resolveVotes(game: Game, rng: Rng): Game {
  if (!game.shuffled) throw new GameError("Responses are missing.");
  const counts = [0, 0];
  for (const index of Object.values(game.responseVotes))
    counts[index] = (counts[index] ?? 0) + 1;
  const tie = counts[0] === counts[1];
  const slot = tie ? rng.int(1) : firstMaxIndex(counts);
  const guess = game.shuffled[slot] ?? "";
  const chameleonResponse = game.chameleonResponse ?? "";
  const correct = guess === chameleonResponse;
  const scored = scoreRound(game.players, game.target, game.chameleon, correct);
  const win = winners(scored.players);
  const outcome: Outcome = {
    kind: "scored",
    question: game.selectedQuestion ?? "",
    shuffled: game.shuffled,
    guess,
    tie,
    correct,
    accused: correct ? game.chameleon : game.target,
    target: game.target,
    chameleon: game.chameleon,
    targetResponse: game.targetResponse ?? "",
    chameleonResponse,
    chameleonSlot: game.chameleonSlot ?? 0,
    gains: scored.gains,
  };
  return {
    ...game,
    players: scored.players,
    outcome,
    deadline: null,
    winners: win,
    end: win ? "win" : null,
    phase: win ? "finished" : "scoreboard",
  };
}

function playersFrom(names: readonly unknown[]): string[] {
  if (names.length < 3 || names.length > 8)
    throw new GameError("A game needs 3 to 8 players.");
  const roster = names.map(personName);
  const seen = new Set<string>();
  for (const name of roster) {
    const key = name.toLowerCase();
    if (seen.has(key)) throw new GameError("Player names must be unique.");
    seen.add(key);
  }
  return roster;
}

function personName(input: unknown): string {
  if (typeof input !== "string") throw new GameError("Name must be a string.");
  const name = input.trim();
  if ([...name].length < 1 || [...name].length > 14) {
    throw new GameError("Name must be 1 to 14 characters.");
  }
  if (/[\u0000-\u001F]/.test(name))
    throw new GameError("Name has invalid characters.");
  return name;
}

function questionText(input: unknown): string {
  if (typeof input !== "string")
    throw new GameError("Question must be a string.");
  const text = input.trim();
  if ([...text].length < 1 || [...text].length > 140) {
    throw new GameError("Question must be 1 to 140 characters.");
  }
  if (/[\u0000-\u001F]/.test(text))
    throw new GameError("Question has invalid characters.");
  return text;
}

function responseText(input: unknown): string {
  if (typeof input !== "string")
    throw new GameError("Response must be a string.");
  if ([...input].length > 200)
    throw new GameError("Response must be at most 200 characters.");
  if (/[\u0000-\u001F]/.test(input))
    throw new GameError("Response has invalid characters.");
  return input;
}

function choice(index: unknown, length: number): number {
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= length
  ) {
    throw new GameError("That vote is not on the ballot.");
  }
  return index;
}

function clockOf(now: unknown): number {
  if (typeof now !== "number" || !Number.isFinite(now))
    throw new GameError("Clock time is invalid.");
  return now;
}

function phase(game: Game, expected: Phase, message: string) {
  if (game.phase !== expected) throw new GameError(message);
}

function seated(game: Game, player: unknown): string {
  if (
    typeof player !== "string" ||
    !game.players.some((seat) => seat.name === player)
  ) {
    throw new GameError("Player is not in this game.");
  }
  return player;
}

function jury(game: Game, player: unknown): string {
  const name = seated(game, player);
  if (!game.jury.includes(name))
    throw new GameError("Only the jury can do that.");
  return name;
}

function pair(game: Game, player: unknown): string {
  const name = seated(game, player);
  if (name !== game.target && name !== game.chameleon) {
    throw new GameError("Only the target and chameleon answer.");
  }
  return name;
}
