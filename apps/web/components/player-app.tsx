"use client";

import { useState } from "react";
import { joinRoom } from "@/lib/api";
import { isSeat, usePlay } from "@/lib/session";
import { useTabSession } from "@/lib/tab-session";
import { ChamMark, RulesButton } from "@/components/bits";
import { PlayerRound } from "@/components/player-round";

function readPlayer(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      code?: string;
      name?: string;
      token?: string;
    };
    if (!parsed.code || !parsed.name || !parsed.token) return null;
    return parsed as { code: string; name: string; token: string };
  } catch {
    return null;
  }
}

export function PlayerApp() {
  const { raw, save, clear } = useTabSession("chameleon.player");
  const saved = readPlayer(raw);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const play = usePlay(
    saved?.token ?? null,
    () => clear(),
    () => clear(),
  );
  const ready = code.trim().length === 4 && name.trim().length > 0;

  async function join() {
    setFormError(null);
    try {
      const joined = await joinRoom(code.trim().toUpperCase(), name.trim());
      save(
        JSON.stringify({
          code: code.trim().toUpperCase(),
          name: joined.name,
          token: joined.sessionToken,
        }),
      );
    } catch (reason) {
      setFormError(
        reason instanceof Error ? reason.message : "Could not join.",
      );
    }
  }

  async function leave() {
    try {
      await play.send("room:leave");
      clear();
    } catch (reason) {
      play.setError(
        reason instanceof Error ? reason.message : "Could not leave.",
      );
    }
  }

  if (!saved) {
    return (
      <div className="game player">
        <section className="screen on home">
          <div className="title">Chameleon</div>
          <ChamMark />
          <div className="panel">
            <label className="row">
              <b>
                Room code<small>4 letters</small>
              </b>
            </label>
            <input
              className="code-input"
              value={code}
              maxLength={4}
              aria-label="Room code"
              placeholder="CODE"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
            <label className="row">
              <b>
                Your name<small>up to 14 letters</small>
              </b>
            </label>
            <input
              className="name-input"
              value={name}
              maxLength={14}
              aria-label="Your name"
              placeholder="Your name"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {(formError || play.error) && (
            <p className="sub">{formError || play.error}</p>
          )}
          <div className="foot">
            <button
              className="btn"
              type="button"
              disabled={!ready}
              onClick={() => void join()}
            >
              JOIN
            </button>
          </div>
          <RulesButton placement="corner" />
        </section>
      </div>
    );
  }

  return (
    <div className="game player">
      <p className="live">{play.live ? "LIVE" : "LINKING"}</p>
      {play.error && <p className="sub">{play.error}</p>}
      {isSeat(play.game) ? (
        <PlayerRound
          game={play.game}
          onLeave={() => void leave()}
          onSend={play.send}
        />
      ) : (
        <section className="screen on">
          <h2>
            {play.game && "spectator" in play.game
              ? "Round already started"
              : "You're in"}
          </h2>
          <p className="sub">
            {play.room.hostConnected
              ? "The host is connected."
              : "Waiting for the host."}
          </p>
          {play.error && <p className="sub">{play.error}</p>}
          <div className="cards">
            {play.room.players.map((player) => (
              <div
                className={player.connected ? "pcard done" : "pcard away"}
                key={player.name}
              >
                <div className="av">{player.name[0]}</div>
                {player.name}
              </div>
            ))}
          </div>
          <div className="foot">
            <button
              className="btn alt"
              type="button"
              onClick={() => void leave()}
            >
              LEAVE
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
