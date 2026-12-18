"use client";

import { useEffect, useState } from "react";
import { createRoom } from "@/lib/api";
import { isBoard, usePlay } from "@/lib/session";
import { useTabSession } from "@/lib/tab-session";
import { ChamMark, RulesButton } from "@/components/bits";
import { HostRound } from "@/components/host-round";

let opening: Promise<{ code: string; hostToken: string }> | null = null;

function readHost(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { code?: string; hostToken?: string };
    if (!parsed.code || !parsed.hostToken) return null;
    return { code: parsed.code, hostToken: parsed.hostToken };
  } catch {
    return null;
  }
}

export function HostApp() {
  const { raw, save, clear } = useTabSession("chameleon.host");
  const saved = readHost(raw);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const play = usePlay(saved?.hostToken ?? null, undefined, () => {
    opening = null;
    clear();
  });
  const code = saved?.code ?? null;

  useEffect(() => {
    if (sessionStorage.getItem("chameleon.host")) return;
    let ignore = false;
    opening ??= createRoom().catch((reason: unknown) => {
      opening = null;
      throw reason;
    });
    void opening
      .then((room) => {
        if (ignore || sessionStorage.getItem("chameleon.host")) return;
        save(JSON.stringify({ code: room.code, hostToken: room.hostToken }));
      })
      .catch((reason: unknown) => {
        if (ignore) return;
        setSetupError(
          reason instanceof Error ? reason.message : "Could not open a room.",
        );
      });
    return () => {
      ignore = true;
    };
  }, [raw, save]);

  async function start() {
    setBusy(true);
    play.setError(null);
    try {
      await play.send("game:start");
    } catch (reason) {
      play.setError(
        reason instanceof Error ? reason.message : "Could not start.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function closeRoom() {
    try {
      await play.send("room:close");
    } catch (reason) {
      play.setError(
        reason instanceof Error ? reason.message : "Could not close.",
      );
    }
  }

  const error = setupError ?? play.error;
  const ready =
    play.room.players.length >= 3 &&
    play.room.players.length <= 8 &&
    play.room.players.every((player) => player.connected);

  return (
    <div className="game host">
      <p className="live">{play.live ? "LIVE" : "LINKING"}</p>
      {isBoard(play.game) ? (
        <HostRound code={code ?? "····"} game={play.game} onSend={play.send} />
      ) : (
        <section className="screen on home">
          <div className="title">Chameleon</div>
          <ChamMark />
          <p className="sub">Join at this room</p>
          <div className="codeboard">{code ?? "····"}</div>
          {error && <p className="sub">{error}</p>}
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
          {play.room.players.length === 0 && (
            <p className="sub">Waiting for players</p>
          )}
          <div className="foot">
            <button
              className="btn"
              type="button"
              disabled={!play.live || !ready || busy}
              onClick={() => void start()}
            >
              START
            </button>
            <button
              className="btn alt"
              type="button"
              disabled={!play.live}
              onClick={() => void closeRoom()}
            >
              END ROOM
            </button>
          </div>
          <RulesButton />
        </section>
      )}
    </div>
  );
}
