"use client";

import { useEffect, useState } from "react";
import { connectSocket } from "@/lib/socket";

type Status = "connecting" | "connected" | "disconnected";

export function ConnectionStatus() {
  const [status, setStatus] = useState<Status>("connecting");

  useEffect(() => {
    const socket = connectSocket();

    const onConnect = () => setStatus("connected");
    const onDisconnect = () => setStatus("disconnected");

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.close();
    };
  }, []);

  return (
    <p className="live">
      {status === "connected"
        ? "LIVE"
        : status === "connecting"
          ? "LINKING"
          : "OFFLINE"}
    </p>
  );
}
