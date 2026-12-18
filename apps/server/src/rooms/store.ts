import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Sql } from "../db/sql.js";
import { HttpError, isUniqueViolation } from "../http/errors.js";
import { makeRoomCode } from "./codes.js";
import { nameKey } from "./validate.js";

const MAX_PLAYERS = 8;

export type CreatedRoom = {
  roomId: string;
  code: string;
  hostToken: string;
  gameId: string;
};

export type JoinedPlayer = {
  playerId: string;
  name: string;
  sessionToken: string;
};

export type PublicRoom = {
  code: string;
  status: string;
  players: string[];
};

export type CurrentSession =
  | { role: "host"; code: string }
  | { role: "player"; code: string; name: string };

function token(): string {
  return randomBytes(32).toString("base64url");
}

export function tokenHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export type BoundSession = {
  role: "host" | "player";
  roomId: string;
  code: string;
  status: string;
  playerId: string | null;
  name: string | null;
};

export async function findSession(
  sql: Sql,
  rawToken: string,
): Promise<BoundSession | null> {
  const rows = await sql.query<{
    role: "host" | "player";
    room_id: string;
    code: string;
    status: string;
    player_id: string | null;
    name: string | null;
  }>(
    `SELECT s.role, r.id AS room_id, r.code, r.status, s.player_id, p.name
     FROM sessions s
     JOIN rooms r ON r.id = s.room_id
     LEFT JOIN players p ON p.id = s.player_id
     WHERE s.token_hash = $1`,
    [tokenHash(rawToken)],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    role: row.role,
    roomId: row.room_id,
    code: row.code,
    status: row.status,
    playerId: row.player_id,
    name: row.name,
  };
}

export async function createRoom(
  sql: Sql,
  nextCode: () => string = makeRoomCode,
): Promise<CreatedRoom> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = nextCode();
    const hostToken = token();
    try {
      return await sql.tx(async (db) => {
        const roomId = randomUUID();
        const gameId = randomUUID();
        await db.query("INSERT INTO rooms (id, code) VALUES ($1, $2)", [
          roomId,
          code,
        ]);
        await db.query(
          "INSERT INTO sessions (id, room_id, role, token_hash) VALUES ($1, $2, 'host', $3)",
          [randomUUID(), roomId, tokenHash(hostToken)],
        );
        await db.query("INSERT INTO games (id, room_id) VALUES ($1, $2)", [
          gameId,
          roomId,
        ]);
        return { roomId, code, hostToken, gameId };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new HttpError(500, "Could not allocate a room code.");
}

export async function joinRoom(
  sql: Sql,
  code: string,
  name: string,
): Promise<JoinedPlayer> {
  const sessionToken = token();
  try {
    return await sql.tx(async (db) => {
      const rooms = await db.query<{ id: string; status: string }>(
        "SELECT id, status FROM rooms WHERE code = $1 FOR UPDATE",
        [code],
      );
      const room = rooms[0];
      if (!room) throw new HttpError(404, "Room not found.");
      if (room.status !== "lobby") throw new HttpError(409, "Room is closed.");
      const counts = await db.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM players WHERE room_id = $1",
        [room.id],
      );
      if ((counts[0]?.count ?? 0) >= MAX_PLAYERS)
        throw new HttpError(409, "Room is full.");
      const playerId = randomUUID();
      await db.query(
        "INSERT INTO players (id, room_id, name, name_key) VALUES ($1, $2, $3, $4)",
        [playerId, room.id, name, nameKey(name)],
      );
      await db.query(
        "INSERT INTO sessions (id, room_id, player_id, role, token_hash) VALUES ($1, $2, $3, 'player', $4)",
        [randomUUID(), room.id, playerId, tokenHash(sessionToken)],
      );
      return { playerId, name, sessionToken };
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new HttpError(409, "That name is already in the room.");
    throw error;
  }
}

export async function readRoom(sql: Sql, code: string): Promise<PublicRoom> {
  const rooms = await sql.query<{ status: string }>(
    "SELECT status FROM rooms WHERE code = $1",
    [code],
  );
  const room = rooms[0];
  if (!room) throw new HttpError(404, "Room not found.");
  const players = await sql.query<{ name: string }>(
    `SELECT p.name
     FROM players p
     JOIN rooms r ON r.id = p.room_id
     WHERE r.code = $1
     ORDER BY p.created_at`,
    [code],
  );
  return {
    code,
    status: room.status,
    players: players.map((player) => player.name),
  };
}

export async function readSession(
  sql: Sql,
  rawToken: string,
): Promise<CurrentSession> {
  const row = await findSession(sql, rawToken);
  if (!row) throw new HttpError(401, "Session not found.");
  if (row.role === "host") return { role: "host", code: row.code };
  return { role: "player", code: row.code, name: row.name ?? "" };
}
