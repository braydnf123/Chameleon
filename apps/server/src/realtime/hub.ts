import type { Server, Socket } from "socket.io";
import { GameError, type Action } from "@chameleon/game";
import type { Sql } from "../db/sql.js";
import { log } from "../log.js";
import { findSession, tokenHash } from "../rooms/store.js";
import { GameTable, type GamePayload } from "./table.js";

export type PlayerSeat = { name: string; connected: boolean };
export type RoomView = { hostConnected: boolean; players: PlayerSeat[] };
export type Ack = { ok: true } | { ok: false; error: string };

type Seat = {
  socketId: string | null;
  role: "host" | "player";
  name: string | null;
  playerId: string | null;
  roomId: string;
  code: string;
  disconnectedAt: number | null;
};

export class RoomHub {
  private readonly seats = new Map<string, Seat>();
  private readonly bySocket = new Map<string, string>();
  private readonly quietSince = new Map<string, number>();
  private readonly games: GameTable;
  private readonly pace = new Map<string, number[]>();

  constructor(
    private readonly io: Server,
    private readonly sql: Sql,
    private readonly graceMs: number,
    private readonly ttlMs: number,
    games?: GameTable,
  ) {
    this.games = games ?? new GameTable();
  }

  attach(socket: Socket) {
    socket.on("session:bind", (...args: unknown[]) => {
      void this.bind(socket, args);
    });
    socket.on("room:leave", (...args: unknown[]) => {
      void this.leave(socket, args);
    });
    socket.on("room:close", (...args: unknown[]) => {
      void this.close(socket, args);
    });
    socket.on("game:start", (...args: unknown[]) => {
      void this.startGame(socket, args);
    });
    socket.on("game:question", (...args: unknown[]) => {
      void this.play(socket, args, "question");
    });
    socket.on("game:question-vote", (...args: unknown[]) => {
      void this.play(socket, args, "question-vote");
    });
    socket.on("game:response", (...args: unknown[]) => {
      void this.play(socket, args, "response");
    });
    socket.on("game:response-vote", (...args: unknown[]) => {
      void this.play(socket, args, "response-vote");
    });
    socket.on("game:end-discussion", (...args: unknown[]) => {
      void this.play(socket, args, "end-discussion");
    });
    socket.on("game:continue", (...args: unknown[]) => {
      void this.play(socket, args, "continue");
    });
    socket.on("game:quit", (...args: unknown[]) => {
      void this.play(socket, args, "quit");
    });
    socket.on("disconnect", () => {
      void this.markDisconnected(socket.id);
    });
  }

  tick(now = Date.now()) {
    for (const code of this.games.tick(now)) {
      this.pushGame(code);
      void this.save(code);
    }
  }

  async reloadGames() {
    this.games.clearAll();
    const rows = await this.sql.query<{ code: string; state: unknown }>(
      `SELECT r.code, g.state
       FROM games g
       JOIN rooms r ON r.id = g.room_id
       WHERE r.status = 'lobby' AND g.state IS NOT NULL`,
    );
    for (const row of rows) {
      const value =
        typeof row.state === "string" ? JSON.parse(row.state) : row.state;
      if (!this.games.restore(row.code, value)) {
        log.error("skipped game state", { code: row.code });
      }
    }
  }

  async refresh(code: string) {
    await this.publish(code);
  }

  async sweep(now = Date.now()) {
    for (const [hash, seat] of [...this.seats]) {
      if (
        seat.role === "player" &&
        seat.playerId &&
        seat.disconnectedAt !== null &&
        now - seat.disconnectedAt >= this.graceMs &&
        !this.games.blocksLeave(seat.code)
      ) {
        await this.sql.query("DELETE FROM players WHERE id = $1", [
          seat.playerId,
        ]);
        this.seats.delete(hash);
        log.info("player expired", { code: seat.code });
        await this.publish(seat.code);
      }
    }
    for (const [roomId, since] of [...this.quietSince]) {
      if (this.connected(roomId)) {
        this.quietSince.delete(roomId);
        continue;
      }
      if (now - since < this.ttlMs) continue;
      const seat = [...this.seats.values()].find(
        (item) => item.roomId === roomId,
      );
      const code = seat?.code;
      if (!code) {
        this.quietSince.delete(roomId);
        continue;
      }
      await this.expire(roomId, code);
    }
  }

  private async bind(socket: Socket, args: unknown[]) {
    const ack = takeAck(args);
    const token = readToken(args);
    if (!token) {
      ack({ ok: false, error: "A session token is required." });
      return;
    }
    if (this.bySocket.has(socket.id)) {
      ack({ ok: false, error: "This connection is already in a room." });
      return;
    }
    const session = await findSession(this.sql, token);
    if (!session) {
      ack({ ok: false, error: "Session not found." });
      return;
    }
    if (session.status !== "lobby") {
      ack({ ok: false, error: "Room is closed." });
      return;
    }
    const hash = tokenHash(token);
    const previous = this.seats.get(hash);
    if (previous?.socketId && previous.socketId !== socket.id) {
      this.io.sockets.sockets.get(previous.socketId)?.disconnect(true);
    }
    const seat: Seat = {
      socketId: socket.id,
      role: session.role,
      name: session.name,
      playerId: session.playerId,
      roomId: session.roomId,
      code: session.code,
      disconnectedAt: null,
    };
    this.seats.set(hash, seat);
    this.bySocket.set(socket.id, hash);
    this.quietSince.delete(session.roomId);
    await socket.join(channel(session.code));
    const view = await this.view(session.code);
    socket.emit("room:state", {
      code: session.code,
      role: session.role,
      name: session.name,
      ...view,
    });
    this.io.to(channel(session.code)).emit("room:players", view);
    this.pushGame(session.code);
    ack({ ok: true });
  }

  private async leave(socket: Socket, args: unknown[]) {
    const ack = takeAck(args);
    const seat = this.seatFor(socket.id);
    if (!seat || seat.role !== "player" || !seat.playerId) {
      ack({ ok: false, error: "Only a player can leave." });
      return;
    }
    if (this.games.blocksLeave(seat.code)) {
      ack({ ok: false, error: "You can leave after this game." });
      return;
    }
    await this.sql.query("DELETE FROM players WHERE id = $1", [seat.playerId]);
    this.drop(socket.id);
    await socket.leave(channel(seat.code));
    await this.publish(seat.code);
    this.markQuiet(seat.roomId);
    ack({ ok: true });
  }

  private async close(socket: Socket, args: unknown[]) {
    const ack = takeAck(args);
    const seat = this.seatFor(socket.id);
    if (!seat || seat.role !== "host") {
      ack({ ok: false, error: "Only the host can close the room." });
      return;
    }
    ack({ ok: true });
    await this.expire(seat.roomId, seat.code);
  }

  private async markDisconnected(socketId: string) {
    const hash = this.bySocket.get(socketId);
    const seat = hash ? this.seats.get(hash) : undefined;
    if (!seat || seat.socketId !== socketId) return;
    seat.socketId = null;
    seat.disconnectedAt = Date.now();
    this.bySocket.delete(socketId);
    this.markQuiet(seat.roomId);
    await this.publish(seat.code);
  }

  private async expire(roomId: string, code: string) {
    await this.sql.query("UPDATE rooms SET status = 'closed' WHERE id = $1", [
      roomId,
    ]);
    await this.sql.query("DELETE FROM sessions WHERE room_id = $1", [roomId]);
    const socketIds: string[] = [];
    for (const [hash, seat] of [...this.seats]) {
      if (seat.roomId !== roomId) continue;
      if (seat.socketId) socketIds.push(seat.socketId);
      this.bySocket.delete(seat.socketId ?? "");
      this.seats.delete(hash);
    }
    this.quietSince.delete(roomId);
    this.games.clear(code);
    await this.save(code);
    this.io.to(channel(code)).emit("room:closed", { code });
    log.info("room closed", { code });
    setImmediate(() => {
      for (const socketId of socketIds) {
        this.io.sockets.sockets.get(socketId)?.disconnect(true);
      }
    });
  }

  private async publish(code: string) {
    const view = await this.view(code);
    this.io.to(channel(code)).emit("room:players", view);
  }

  private async view(code: string): Promise<RoomView> {
    const players = await this.sql.query<{ id: string; name: string }>(
      `SELECT p.id, p.name
       FROM players p
       JOIN rooms r ON r.id = p.room_id
       WHERE r.code = $1
       ORDER BY p.created_at`,
      [code],
    );
    const here = [...this.seats.values()].filter((seat) => seat.code === code);
    const online = new Set(
      here
        .filter((seat) => seat.socketId && seat.playerId)
        .map((seat) => seat.playerId),
    );
    return {
      hostConnected: here.some((seat) => seat.role === "host" && seat.socketId),
      players: players.map((player) => ({
        name: player.name,
        connected: online.has(player.id),
      })),
    };
  }

  private async startGame(socket: Socket, args: unknown[]) {
    const ack = takeAck(args);
    const seat = this.seatFor(socket.id);
    if (!seat || seat.role !== "host") {
      ack({ ok: false, error: "Only the host can start." });
      return;
    }
    if (!this.allow(socket.id)) {
      ack({ ok: false, error: "Slow down." });
      return;
    }
    try {
      const room = await this.view(seat.code);
      if (room.players.length < 3 || room.players.length > 8) {
        throw new GameError("A game needs 3 to 8 players.");
      }
      if (room.players.some((player) => !player.connected)) {
        throw new GameError("Wait until every player is connected.");
      }
      const game = this.games.start(
        seat.code,
        room.players.map((player) => player.name),
        Date.now(),
      );
      log.info("game started", { code: seat.code, round: game.round });
      await this.save(seat.code);
      this.pushGame(seat.code);
      ack({ ok: true });
    } catch (error) {
      ack(failure(error));
    }
  }

  private async play(socket: Socket, args: unknown[], kind: PlayKind) {
    const ack = takeAck(args);
    const seat = this.seatFor(socket.id);
    if (!seat) {
      ack({ ok: false, error: "Join a room first." });
      return;
    }
    if (!this.allow(socket.id)) {
      ack({ ok: false, error: "Slow down." });
      return;
    }
    try {
      const action = toAction(kind, seat, readBody(args));
      const game = this.games.act(seat.code, action, Date.now());
      log.info("game moved", { code: seat.code, phase: game.phase });
      await this.save(seat.code);
      this.pushGame(seat.code);
      ack({ ok: true });
    } catch (error) {
      ack(failure(error));
    }
  }

  private allow(socketId: string): boolean {
    const now = Date.now();
    const recent = (this.pace.get(socketId) ?? []).filter(
      (at) => now - at < 1_000,
    );
    if (recent.length >= 20) {
      this.pace.set(socketId, recent);
      return false;
    }
    recent.push(now);
    this.pace.set(socketId, recent);
    return true;
  }

  private async save(code: string) {
    const game = this.games.current(code) ?? null;
    await this.sql.query(
      `UPDATE games AS g SET state = $2
       FROM rooms AS r
       WHERE g.room_id = r.id AND r.code = $1`,
      [code, game ? JSON.stringify(game) : null],
    );
  }

  private pushGame(code: string) {
    for (const seat of this.seats.values()) {
      if (seat.code !== code || !seat.socketId) continue;
      const payload: GamePayload = this.games.payload(
        code,
        seat.role,
        seat.name,
      );
      this.io.sockets.sockets.get(seat.socketId)?.emit("game:view", payload);
    }
  }

  private seatFor(socketId: string): Seat | undefined {
    const hash = this.bySocket.get(socketId);
    return hash ? this.seats.get(hash) : undefined;
  }

  private drop(socketId: string) {
    const hash = this.bySocket.get(socketId);
    if (!hash) return;
    this.seats.delete(hash);
    this.bySocket.delete(socketId);
  }

  private connected(roomId: string): boolean {
    return [...this.seats.values()].some(
      (seat) => seat.roomId === roomId && seat.socketId,
    );
  }

  private markQuiet(roomId: string) {
    if (!this.connected(roomId) && !this.quietSince.has(roomId)) {
      this.quietSince.set(roomId, Date.now());
    }
  }
}

type PlayKind =
  | "question"
  | "question-vote"
  | "response"
  | "response-vote"
  | "end-discussion"
  | "continue"
  | "quit";

function toAction(
  kind: PlayKind,
  seat: Seat,
  body: Record<string, unknown>,
): Action {
  if (kind === "end-discussion" || kind === "continue" || kind === "quit") {
    if (seat.role !== "host") throw new GameError("Only the host can do that.");
    if (kind === "end-discussion") return { type: "endDiscussion" };
    if (kind === "continue") return { type: "continue" };
    return { type: "quit" };
  }
  if (seat.role !== "player" || !seat.name) {
    throw new GameError("Only a player can do that.");
  }
  if (kind === "question") {
    if (typeof body.text !== "string") {
      throw new GameError("Question must be a string.");
    }
    return { type: "submitQuestion", player: seat.name, text: body.text };
  }
  if (kind === "response") {
    if (typeof body.text !== "string") {
      throw new GameError("Response must be a string.");
    }
    return { type: "submitResponse", player: seat.name, text: body.text };
  }
  if (typeof body.index !== "number") {
    throw new GameError("That vote is not on the ballot.");
  }
  return kind === "question-vote"
    ? { type: "voteQuestion", player: seat.name, index: body.index }
    : { type: "voteResponse", player: seat.name, index: body.index };
}

function failure(error: unknown): Ack {
  if (error instanceof GameError) return { ok: false, error: error.message };
  log.error("game", {
    error: error instanceof Error ? error.message : "unknown",
  });
  return { ok: false, error: "Internal error." };
}

function channel(code: string): string {
  return `room:${code}`;
}

function takeAck(args: unknown[]): (ack: Ack) => void {
  const fn = [...args].reverse().find((arg) => typeof arg === "function") as
    ((ack: Ack) => void) | undefined;
  return fn ?? (() => undefined);
}

function readBody(args: unknown[]): Record<string, unknown> {
  const body = args.find((arg) => typeof arg === "object" && arg !== null);
  if (!body || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}

function readToken(args: unknown[]): string | null {
  const body = args.find((arg) => typeof arg !== "function");
  if (!body || typeof body !== "object") return null;
  const token = (body as { token?: unknown }).token;
  if (typeof token !== "string" || token.length < 20 || token.length > 200)
    return null;
  return token;
}
