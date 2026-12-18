"use client";

import { useEffect, useRef, useState } from "react";
import type { Board, Seat } from "@chameleon/game";
import { whenBound, type RoomView } from "@/lib/api";
import { connectSocket, type Socket } from "@/lib/socket";

export type Spectator = { spectator: true };
export type GameView = Board | Seat | Spectator | null;

export function isSeat(view: GameView): view is Seat {
  return !!view && "role" in view;
}

export function isBoard(view: GameView): view is Board {
  return !!view && "phase" in view && !("role" in view);
}

export function usePlay(
  token: string | null,
  onClosed?: () => void,
  onRejected?: () => void,
) {
  const socketRef = useRef<Socket | null>(null);
  const closedRef = useRef(onClosed);
  const rejectedRef = useRef(onRejected);
  useEffect(() => {
    closedRef.current = onClosed;
    rejectedRef.current = onRejected;
  }, [onClosed, onRejected]);
  const [live, setLive] = useState(false);
  const [room, setRoom] = useState<RoomView>({
    hostConnected: false,
    players: [],
  });
  const [game, setGame] = useState<GameView>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const current = connectSocket();
    socketRef.current = current;
    const enter = () => {
      void whenBound(current, token).catch((reason: unknown) => {
        const message =
          reason instanceof Error ? reason.message : "Could not enter the room.";
        setError(message);
        if (/Session not found|Room is closed/.test(message)) {
          rejectedRef.current?.();
        }
      });
    };
    current.on("connect", () => {
      setLive(true);
      enter();
    });
    current.on("disconnect", () => setLive(false));
    current.on("room:players", (next: RoomView) => setRoom(next));
    current.on("room:closed", () => {
      setGame(null);
      setError("The host closed the room.");
      closedRef.current?.();
    });
    current.on("game:view", (next: GameView) => {
      setGame(next);
      setError(null);
    });
    return () => {
      socketRef.current = null;
      current.close();
    };
  }, [token]);

  async function send(event: string, body?: unknown) {
    const socket = socketRef.current;
    if (!socket) throw new Error("Not connected.");
    const ack = (await socket.timeout(4000).emitWithAck(event, body ?? {})) as {
      ok?: boolean;
      error?: string;
    };
    if (!ack?.ok) throw new Error(ack?.error ?? "The room rejected that.");
  }

  return { live, room, game, error, setError, send };
}
