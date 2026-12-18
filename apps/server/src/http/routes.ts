import { Router } from "express";
import type { Sql } from "../db/sql.js";
import { log } from "../log.js";
import { createRoom, joinRoom, readRoom, readSession } from "../rooms/store.js";
import { playerName } from "../rooms/validate.js";
import { HttpError } from "./errors.js";

export function roomRouter(
  sql: Sql,
  hub?: { refresh(code: string): Promise<void> },
): Router {
  const router = Router();

  router.post("/rooms", async (_req, res) => {
    const room = await createRoom(sql);
    log.info("room created", { code: room.code });
    res.status(201).json(room);
  });

  router.get("/rooms/:code", async (req, res) => {
    res.json(await readRoom(sql, roomCode(req.params.code)));
  });

  router.post("/rooms/:code/players", async (req, res) => {
    const body = req.body as { name?: unknown };
    const joined = await joinRoom(
      sql,
      roomCode(req.params.code),
      playerName(body?.name),
    );
    const code = roomCode(req.params.code);
    log.info("player joined", { code });
    res.status(201).json(joined);
    await hub?.refresh(code);
  });

  router.get("/sessions/current", async (req, res) => {
    res.json(await readSession(sql, bearer(req.header("authorization"))));
  });

  return router;
}

function roomCode(value: string | string[]): string {
  const code = Array.isArray(value) ? value[0] : value;
  if (!/^[A-Z]{4}$/.test(code ?? ""))
    throw new HttpError(400, "Room code must be 4 letters.");
  return code ?? "";
}

function bearer(header: string | undefined): string {
  const match = /^Bearer\s+(\S+)$/.exec(header ?? "");
  if (!match?.[1]) throw new HttpError(401, "Missing session token.");
  return match[1];
}
