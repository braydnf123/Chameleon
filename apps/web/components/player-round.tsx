"use client";

import { useState } from "react";
import type { Seat } from "@chameleon/game";
import { Clock } from "@/components/clock";
import { TopBar } from "@/components/bits";

export function PlayerRound({
  game,
  onLeave,
  onSend,
}: {
  game: Seat;
  onLeave: () => void;
  onSend: (event: string, body?: unknown) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const role =
    game.role === "chameleon"
      ? "You are the Chameleon"
      : game.role === "target"
        ? "You are the Target"
        : "You are on the jury";

  async function send(event: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await onSend(event, body);
      setText("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not do that.");
    } finally {
      setBusy(false);
    }
  }

  const scored = game.outcome?.kind === "scored" ? game.outcome : null;
  const writingQuestion =
    game.phase === "questions" && game.role === "jury" && !game.yourQuestion;
  const writingResponse =
    game.phase === "responses" &&
    (game.role === "target" || game.role === "chameleon") &&
    !game.yourResponse;

  return (
    <section className="screen on">
      <TopBar step={game.you} onBack={onLeave} />
      <p className="sub">{role}</p>
      {game.role !== "target" && <p className="sub">Target: {game.target}</p>}
      <h2>{title(game)}</h2>
      <Clock deadline={game.deadline} />
      {game.question && <div className="qbig">{game.question}</div>}
      {game.yourQuestion && game.phase === "questions" && (
        <p className="sub">Submitted.</p>
      )}
      {writingQuestion && (
        <form
          className="write"
          onSubmit={(event) => {
            event.preventDefault();
            void send("game:question", { text });
          }}
        >
          <textarea
            aria-label="Your question"
            maxLength={140}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            className="btn"
            type="submit"
            disabled={busy || text.trim().length === 0}
          >
            SEND
          </button>
        </form>
      )}
      {game.phase === "questionVote" && game.role === "jury" && (
        <div className="qlist">
          {game.ballot?.map((prompt, index) => (
            <button
              className={game.yourVote === index ? "q-opt sel" : "q-opt"}
              type="button"
              key={`${index}-${prompt}`}
              disabled={busy || game.yourVote !== null}
              onClick={() => void send("game:question-vote", { index })}
            >
              <span className="n">{index + 1}</span>
              {prompt}
            </button>
          ))}
        </div>
      )}
      {writingResponse && (
        <form
          className="write"
          onSubmit={(event) => {
            event.preventDefault();
            void send("game:response", { text });
          }}
        >
          <textarea
            aria-label="Your answer"
            maxLength={200}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button className="btn" type="submit" disabled={busy}>
            SEND
          </button>
        </form>
      )}
      {game.yourResponse !== null && game.phase === "responses" && (
        <p className="sub">Submitted.</p>
      )}
      {game.responses &&
        (game.phase === "discussion" || game.phase === "responseVote") && (
          <div className="rescards">
            {game.responses.map((prompt, index) =>
              game.phase === "responseVote" && game.role === "jury" ? (
                <button
                  className={
                    game.yourVote === index ? "rescard sel" : "rescard"
                  }
                  type="button"
                  key={index}
                  disabled={busy || game.yourVote !== null}
                  onClick={() => void send("game:response-vote", { index })}
                >
                  <span className="lab">{index + 1}</span>
                  {prompt || "(blank)"}
                </button>
              ) : (
                <div className="rescard" key={index}>
                  <span className="lab">{index + 1}</span>
                  {prompt || "(blank)"}
                </div>
              ),
            )}
          </div>
        )}
      {scored && (
        <div className="facts">
          <div className="fact">
            {scored.correct ? "The jury was right." : "The jury was wrong."} The
            Chameleon was <b>{scored.chameleon}</b>.
          </div>
        </div>
      )}
      {game.outcome?.kind === "noQuestion" && (
        <p className="sub">Nobody wrote a question.</p>
      )}
      {game.winners && (
        <p className="sub">{game.winners.join(" and ")} wins.</p>
      )}
      {error && <p className="sub">{error}</p>}
    </section>
  );
}

function title(game: Seat): string {
  if (game.phase === "questions" && game.role !== "jury")
    return "The jury is writing";
  if (game.phase === "questions") return "Write a question";
  if (game.phase === "questionVote" && game.role === "jury")
    return "Vote for a question";
  if (game.phase === "questionVote") return "The jury is voting";
  if (game.phase === "responses" && game.role === "jury")
    return "Wait for the answers";
  if (game.phase === "responses") return "Write your answer";
  if (game.phase === "discussion") return "Discuss";
  if (game.phase === "responseVote" && game.role === "jury")
    return "Which answer is the Chameleon?";
  if (game.phase === "responseVote") return "The jury is voting";
  if (game.winners) return "Game over";
  return "Scores";
}
