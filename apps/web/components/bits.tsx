"use client";

import { useState } from "react";
import { sample } from "@/lib/sample";

export function ChamMark({ className = "cham" }: { className?: string }) {
  return (
    // The supplied clipart is shown as-is so its proportions stay intact.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src="/chameleon.jpg"
      alt="A cartoon chameleon"
    />
  );
}

export function TopBar({
  step,
  onBack,
}: {
  step: string;
  onBack?: () => void;
}) {
  return (
    <div className="topbar">
      {onBack ? (
        <button
          className="back"
          type="button"
          aria-label="Back"
          onClick={onBack}
        >
          <svg viewBox="0 0 24 24">
            <path
              d="M15 4L7 12l8 8"
              stroke="#fff"
              strokeWidth="4"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : (
        <span className="spacer" />
      )}
      <span className="step">{step}</span>
      <span className="spacer" />
    </div>
  );
}

export function RulesButton({
  placement = "inline",
}: {
  placement?: "inline" | "corner";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={placement === "corner" ? "rwrap corner" : "rwrap"}>
        <button className="rules" type="button" onClick={() => setOpen(true)}>
          <span>RULES</span>
        </button>
      </div>
      <div
        className={open ? "modal on" : "modal"}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className="panel">
          <h3>How to play</h3>
          <ol>
            <li>
              One player is the <b>Target</b>. Another is the secret{" "}
              <b>Chameleon</b>. Everyone else is the <b>Jury</b>.
            </li>
            <li>
              The jury has 60 seconds to write questions, then votes. A tie
              keeps the earliest question.
            </li>
            <li>
              The Target and Chameleon have 120 seconds to answer at the same
              time. Answers are shuffled.
            </li>
            <li>
              The room discusses for 60 seconds. Each juror votes for the
              Chameleon&apos;s answer.
            </li>
            <li>
              Jury guesses right: each juror scores <b>500</b>. Jury guesses
              wrong: Target and Chameleon score <b>1000</b> each.
            </li>
            <li>
              First to <b>3000</b> wins.
            </li>
          </ol>
          <button className="btn" type="button" onClick={() => setOpen(false)}>
            GOT IT
          </button>
        </div>
      </div>
    </>
  );
}

export function Scoreboard() {
  return (
    <div className="board">
      {sample.players.map((player, index) => (
        <div className="rank" key={player.name}>
          <span className="pos">{index + 1}</span>
          <span className="nm">
            {player.name}
            {player.gain > 0 && (
              <span className="gain">+{player.gain} THIS ROUND</span>
            )}
            <span className="bar">
              <i
                style={{
                  width: `${Math.min(100, (player.points / sample.goal) * 100)}%`,
                }}
              />
            </span>
          </span>
          <span className="pts">{player.points}</span>
        </div>
      ))}
    </div>
  );
}
