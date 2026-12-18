import { socketUrl, type Socket } from "@/lib/socket";

export type Seat = { name: string; connected: boolean };
export type RoomView = { hostConnected: boolean; players: Seat[] };

export async function createRoom(): Promise<{ code: string; hostToken: string }> {
  return request("/rooms", { method: "POST" });
}

export async function joinRoom(
  code: string,
  name: string,
): Promise<{ name: string; sessionToken: string }> {
  return request(`/rooms/${code}/players`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function whenBound(socket: Socket, token: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const send = () => {
      socket.timeout(4000).emit("session:bind", { token }, (error: Error | null, ack?: { ok: boolean; error?: string }) => {
        if (error || !ack?.ok) reject(new Error(ack?.error ?? "Could not enter the room."));
        else resolve();
      });
    };
    if (socket.connected) send();
    else socket.once("connect", send);
  });
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${socketUrl()}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Request failed.");
  return body;
}
