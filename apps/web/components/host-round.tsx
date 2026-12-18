"use client";

import { useState } from "react";
import type { Board } from "@chameleon/game";
import { Clock } from "@/components/clock";

export function HostRound({
  code,
  game,
  onSend,
}: {
  code: string;
  game: Board;
  onSend: (event: string, body?: unknown) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scoresRound, setScoresRound] = useState<number | null>(null);
  const roundOver = game.phase === "scoreboard" || game.phase === "finished";
  const showingScores = roundOver && scoresRound === game.round;

  async function send(event: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await onSend(event, body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not do that.");
    } finally {
      setBusy(false);
    }
  }

  if (roundOver && !showingScores) {
    return (
      <section className="screen on">
        <p className="sub">
          Room {code} · Round {game.round}
        </p>
        <p className="result-line">{resultLine(game)}</p>
        {error && <p className="sub">{error}</p>}
        <div className="foot">
          <button
            className="btn"
            type="button"
            onClick={() => setScoresRound(game.round)}
          >
            Next
          </button>
        </div>
      </section>
    );
  }

  if (showingScores) {
    const canContinue = game.phase === "scoreboard" && !game.winners;
    return (
      <section className="screen on">
        <p className="sub">
          Room {code} · Round {game.round}
        </p>
        <h2>{game.winners ? "Scores" : heading(game.phase)}</h2>
        {game.winners && (
          <p className="sub">{game.winners.join(" and ")} wins.</p>
        )}
        <ScoreList players={game.players} />
        {error && <p className="sub">{error}</p>}
        {game.phase === "scoreboard" && (
          <div className="foot">
            {canContinue && (
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={() => void send("game:continue")}
              >
                Next Round
              </button>
            )}
            <button
              className="btn alt"
              type="button"
              disabled={busy}
              onClick={() => void send("game:quit")}
            >
              Quit
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="screen on">
      <p className="sub">
        Room {code} · Round {game.round}
      </p>
      <h2>{heading(game.phase)}</h2>
      <Clock deadline={game.deadline} />
      {game.question && <div className="qbig">{game.question}</div>}
      {game.phase === "questionVote" && (
        <div className="qlist">
          {game.ballot?.map((text) => (
            <div className="q-opt" key={text}>
              {text}
            </div>
          ))}
        </div>
      )}
      {game.responses && (
        <div className="rescards">
          {game.responses.map((text, index) => (
            <div className="rescard" key={index}>
              <span className="lab">{index + 1}</span>
              {text || "(blank)"}
            </div>
          ))}
        </div>
      )}
      {game.phase === "discussion" && (
        <div className="foot">
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => void send("game:end-discussion")}
          >
            END DISCUSSION
          </button>
        </div>
      )}
      {error && <p className="sub">{error}</p>}
    </section>
  );
}

function ScoreList({ players }: { players: Board["players"] }) {
  return (
    <div className="board">
      {players.map((player, index) => (
        <div className="rank" key={player.name}>
          <div className="pos">{index + 1}</div>
          <div className="nm">{player.name}</div>
          <div className="pts">{player.points}</div>
        </div>
      ))}
    </div>
  );
}

function resultLine(game: Board): string {
  if (game.outcome?.kind === "scored") {
    return `The jury picked “${game.outcome.guess}”.`;
  }
  if (game.outcome?.kind === "noQuestion") {
    return "Nobody wrote a question. No points this round.";
  }
  return "The round is over.";
}

function heading(phase: Board["phase"]): string {
  if (phase === "questions") return "The jury is writing";
  if (phase === "questionVote") return "The jury is choosing a question";
  if (phase === "responses") return "Answers are being written";
  if (phase === "discussion") return "Discuss";
  if (phase === "responseVote") return "The jury is voting";
  if (phase === "finished") return "Game over";
  return "Scores";
}
