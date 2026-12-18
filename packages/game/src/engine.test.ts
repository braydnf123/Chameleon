import assert from "node:assert/strict";
import test from "node:test";
import { GameError } from "./errors.js";
import {
  act,
  hostView,
  playerView,
  QUESTION_MS,
  RESPONSE_MS,
  startGame,
  type Game,
} from "./engine.js";
import { sequenceRng, type Rng } from "./rng.js";

const NAMES = ["Ada", "Ben", "Cam"];

test("a correct jury guess scores 500 and keeps the chameleon hidden until the result", () => {
  const rng = sequenceRng([1, 2, 0]);
  let game = startGame(NAMES, 0, rng);
  assert.equal(game.target, "Ben");
  assert.equal(game.chameleon, "Cam");
  assert.equal(game.phase, "questions");
  assert.equal(game.deadline, QUESTION_MS);

  game = act(
    game,
    { type: "submitQuestion", player: "Ada", text: "Color?" },
    1_000,
    rng,
  );
  assert.equal(game.phase, "questionVote");
  assert.equal(hostView(game).chameleon, null);
  assert.deepEqual(playerView(game, "Ada").ballot, ["Color?"]);
  assert.equal(playerView(game, "Ben").role, "target");
  assert.equal(playerView(game, "Cam").role, "chameleon");

  game = act(
    game,
    { type: "voteQuestion", player: "Ada", index: 0 },
    2_000,
    rng,
  );
  assert.equal(game.phase, "responses");
  assert.equal(game.selectedQuestion, "Color?");
  assert.equal(game.deadline, 2_000 + RESPONSE_MS);

  game = act(
    game,
    { type: "submitResponse", player: "Ben", text: "blue" },
    3_000,
    rng,
  );
  const hidden = playerView(game, "Cam");
  assert.equal(hidden.yourResponse, null);
  assert.equal(JSON.stringify(hidden).includes("blue"), false);

  game = act(
    game,
    { type: "submitResponse", player: "Cam", text: "green" },
    4_000,
    rng,
  );
  assert.equal(game.phase, "discussion");
  assert.deepEqual(game.shuffled, ["blue", "green"]);
  assert.equal(game.chameleonSlot, 1);
  assert.equal(hostView(game).chameleon, null);

  game = act(game, { type: "endDiscussion" }, 4_500, rng);
  assert.equal(game.phase, "responseVote");
  game = act(
    game,
    { type: "voteResponse", player: "Ada", index: 1 },
    5_000,
    rng,
  );
  assert.equal(game.phase, "scoreboard");
  assert.equal(game.outcome?.kind, "scored");
  if (game.outcome?.kind === "scored") {
    assert.equal(game.outcome.correct, true);
    assert.equal(game.outcome.accused, "Cam");
    assert.equal(game.outcome.tie, false);
    assert.deepEqual(game.outcome.gains, [{ name: "Ada", points: 500 }]);
  }
  assert.equal(hostView(game).chameleon, "Cam");
  assert.equal(game.players[0]?.points, 500);
});

test("a miss scores 1000 for the target and the chameleon", () => {
  const game = played({
    vote: 0,
    targetText: "blue",
    chameleonText: "green",
    swap: 0,
  });
  assert.equal(game.outcome?.kind, "scored");
  if (game.outcome?.kind === "scored")
    assert.equal(game.outcome.correct, false);
  assert.equal(
    game.players.find((player) => player.name === "Ben")?.points,
    1000,
  );
  assert.equal(
    game.players.find((player) => player.name === "Cam")?.points,
    1000,
  );
  assert.equal(game.players.find((player) => player.name === "Ada")?.points, 0);
});

test("identical answers are scored by text, as the Python script does", () => {
  const game = played({
    vote: 0,
    targetText: "same",
    chameleonText: "same",
    swap: 0,
  });
  if (game.outcome?.kind !== "scored")
    throw new Error("expected a scored round");
  assert.equal(game.chameleonSlot, 1);
  assert.equal(game.outcome.correct, true);
  assert.equal(game.players[0]?.points, 500);
});

test("an even jury tie picks a random response", () => {
  const rng = sequenceRng([0, 1, 0, 1]);
  let game = startGame(["Ada", "Ben", "Cam", "Dee"], 0, rng);
  assert.deepEqual(game.jury, ["Cam", "Dee"]);
  game = act(
    game,
    { type: "submitQuestion", player: "Cam", text: "One?" },
    1,
    rng,
  );
  game = act(
    game,
    { type: "submitQuestion", player: "Dee", text: "Two?" },
    2,
    rng,
  );
  game = act(game, { type: "voteQuestion", player: "Cam", index: 0 }, 3, rng);
  game = act(game, { type: "voteQuestion", player: "Dee", index: 1 }, 4, rng);
  assert.equal(game.selectedQuestion, "One?");
  game = act(
    game,
    { type: "submitResponse", player: "Ada", text: "target" },
    5,
    rng,
  );
  game = act(
    game,
    { type: "submitResponse", player: "Ben", text: "cham" },
    6,
    rng,
  );
  game = act(game, { type: "endDiscussion" }, 7, rng);
  game = act(game, { type: "voteResponse", player: "Cam", index: 0 }, 8, rng);
  game = act(game, { type: "voteResponse", player: "Dee", index: 1 }, 9, rng);
  if (game.outcome?.kind !== "scored")
    throw new Error("expected a scored round");
  assert.equal(game.outcome.tie, true);
  assert.equal(game.outcome.guess, "cham");
  assert.equal(game.outcome.correct, true);
});

test("the question clock drops missing questions, and no questions score nothing", () => {
  const rng = sequenceRng([0, 1]);
  let game = startGame(["Ada", "Ben", "Cam", "Dee"], 0, rng);
  game = act(
    game,
    { type: "submitQuestion", player: "Cam", text: "  One?  " },
    10,
    rng,
  );
  assert.equal(game.phase, "questions");
  assert.equal(playerView(game, "Dee").yourQuestion, null);
  assert.equal(JSON.stringify(playerView(game, "Dee")).includes("One?"), false);

  game = act(game, { type: "tick" }, QUESTION_MS - 1, rng);
  assert.equal(game.phase, "questions");
  game = act(game, { type: "tick" }, QUESTION_MS, rng);
  assert.deepEqual(game.ballot, ["One?"]);
  assert.equal(game.phase, "questionVote");

  const skipped = act(
    startGame(NAMES, 0, sequenceRng([1, 2])),
    { type: "tick" },
    QUESTION_MS,
    sequenceRng([]),
  );
  assert.equal(skipped.phase, "scoreboard");
  assert.equal(skipped.outcome?.kind, "noQuestion");
  assert.equal(
    skipped.players.every((player) => player.points === 0),
    true,
  );
});

test("a missing answer is a blank card, and the host can end discussion early", () => {
  const rng = sequenceRng([1, 2, 1]);
  let game = startGame(NAMES, 0, rng);
  game = act(
    game,
    { type: "submitQuestion", player: "Ada", text: "Color?" },
    0,
    rng,
  );
  game = act(game, { type: "voteQuestion", player: "Ada", index: 0 }, 0, rng);
  game = act(game, { type: "tick" }, RESPONSE_MS, rng);
  assert.equal(game.phase, "discussion");
  assert.deepEqual(game.shuffled, ["", ""]);
  game = act(game, { type: "endDiscussion" }, 1, rng);
  assert.equal(game.phase, "responseVote");
  assert.equal(game.deadline, null);
});

test("the discussion clock opens voting, and six correct rounds reach 3000", () => {
  let game = played({
    vote: 1,
    targetText: "blue",
    chameleonText: "green",
    swap: 1,
  });
  assert.equal(game.phase, "discussion");
  game = act(game, { type: "tick" }, (game.deadline ?? 0) - 1, sequenceRng([]));
  assert.equal(game.phase, "discussion");
  game = act(game, { type: "tick" }, game.deadline ?? 0, sequenceRng([]));
  assert.equal(game.phase, "responseVote");

  let won = startGame(NAMES, 0, sequenceRng([1, 2, 0]));
  for (let round = 0; round < 6; round += 1) {
    const rng = round === 0 ? sequenceRng([0]) : sequenceRng([1, 2, 0]);
    if (round > 0) won = act(won, { type: "continue" }, round, rng);
    won = act(
      won,
      { type: "submitQuestion", player: "Ada", text: "Color?" },
      round,
      rng,
    );
    won = act(
      won,
      { type: "voteQuestion", player: "Ada", index: 0 },
      round,
      rng,
    );
    won = act(
      won,
      { type: "submitResponse", player: "Ben", text: "blue" },
      round,
      rng,
    );
    won = act(
      won,
      { type: "submitResponse", player: "Cam", text: "green" },
      round,
      rng,
    );
    won = act(won, { type: "endDiscussion" }, round, rng);
    won = act(
      won,
      { type: "voteResponse", player: "Ada", index: 1 },
      round,
      rng,
    );
  }
  assert.equal(won.phase, "finished");
  assert.equal(won.end, "win");
  assert.deepEqual(won.winners, ["Ada"]);
  assert.throws(
    () => act(won, { type: "continue" }, 10, sequenceRng([1, 2])),
    /next round is not open/,
  );
});

test("the host can quit only between rounds", () => {
  let game = played({
    vote: 1,
    targetText: "blue",
    chameleonText: "green",
    swap: 0,
  });
  const during = startGame(NAMES, 0, sequenceRng([1, 2]));
  assert.throws(
    () => act(during, { type: "quit" }, 0, sequenceRng([])),
    /between rounds/,
  );
  game = act(game, { type: "quit" }, 0, sequenceRng([]));
  assert.equal(game.phase, "finished");
  assert.equal(game.end, "quit");
  assert.equal(game.winners, null);
});

test("illegal actions are rejected and do not change the round", () => {
  const rng = sequenceRng([1, 2]);
  const game = startGame(NAMES, 0, rng);
  const reject = (run: () => void) => {
    assert.throws(run, GameError);
    assert.equal(game.phase, "questions");
    assert.deepEqual(game.questions, {});
  };
  reject(() => startGame(["Ada", "Ben"], 0, sequenceRng([0, 1])));
  reject(() =>
    startGame(
      Array.from({ length: 9 }, (_, index) => `P${index}`),
      0,
      rng,
    ),
  );
  reject(() => startGame(["Ada", "Ben", "cam", "Cam"], 0, rng));
  reject(() =>
    act(game, { type: "submitQuestion", player: "Ben", text: "Nope" }, 0, rng),
  );
  reject(() =>
    act(game, { type: "submitQuestion", player: "Ada", text: " " }, 0, rng),
  );
  reject(() =>
    act(
      game,
      { type: "submitQuestion", player: "Ada", text: "q".repeat(141) },
      0,
      rng,
    ),
  );
  reject(() =>
    act(game, { type: "voteQuestion", player: "Ada", index: 0 }, 0, rng),
  );
  reject(() =>
    act(game, { type: "submitResponse", player: "Ada", text: "nope" }, 0, rng),
  );
  reject(() => act(game, { type: "endDiscussion" }, 0, rng));
  reject(() => act(game, { type: "quit" }, 0, rng));

  const room = startGame(["Ada", "Ben", "Cam", "Dee"], 0, sequenceRng([0, 1]));
  const asked = act(
    room,
    { type: "submitQuestion", player: "Cam", text: "One?" },
    0,
    rng,
  );
  assert.equal(asked.phase, "questions");
  assert.throws(
    () =>
      act(
        asked,
        { type: "submitQuestion", player: "Cam", text: "Again" },
        0,
        rng,
      ),
    /already submitted/,
  );
  let voting = act(
    game,
    { type: "submitQuestion", player: "Ada", text: "Color?" },
    0,
    rng,
  );
  assert.throws(
    () =>
      act(voting, { type: "voteQuestion", player: "Cam", index: 0 }, 0, rng),
    /Only the jury/,
  );
  assert.throws(
    () =>
      act(voting, { type: "voteQuestion", player: "Ada", index: 1 }, 0, rng),
    /not on the ballot/,
  );
  voting = act(
    voting,
    { type: "voteQuestion", player: "Ada", index: 0 },
    0,
    rng,
  );
  assert.throws(
    () =>
      act(
        voting,
        { type: "submitResponse", player: "Ben", text: "x".repeat(201) },
        0,
        rng,
      ),
    /at most 200/,
  );
});

function played(input: {
  vote: 0 | 1;
  targetText: string;
  chameleonText: string;
  swap: 0 | 1;
}): Game {
  const rng: Rng = sequenceRng([1, 2, input.swap]);
  let game = startGame(NAMES, 0, rng);
  game = act(
    game,
    { type: "submitQuestion", player: "Ada", text: "Color?" },
    0,
    rng,
  );
  game = act(game, { type: "voteQuestion", player: "Ada", index: 0 }, 0, rng);
  game = act(
    game,
    { type: "submitResponse", player: "Ben", text: input.targetText },
    0,
    rng,
  );
  game = act(
    game,
    { type: "submitResponse", player: "Cam", text: input.chameleonText },
    0,
    rng,
  );
  if (input.vote === 1 && input.swap === 1) return game;
  game = act(game, { type: "endDiscussion" }, 0, rng);
  return act(
    game,
    { type: "voteResponse", player: "Ada", index: input.vote },
    0,
    rng,
  );
}
