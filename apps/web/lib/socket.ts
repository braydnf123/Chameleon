import { io, type Socket } from "socket.io-client";

export type { Socket };

export function socketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL?.replace(/\/$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined") return window.location.origin;
  return "http://localhost:4000";
}

export function connectSocket(): Socket {
  return io(socketUrl());
}
