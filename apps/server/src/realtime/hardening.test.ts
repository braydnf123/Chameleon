import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { io as ioClient, type Socket } from "socket.io-client";
import type { Board, Seat } from "@chameleon/game";
import { createServerApp, type ServerApp } from "../app.js";
import { migrate } from "../db/migrate.js";
import { createMemoryDb } from "../db/pglite.js";
import type { Sql } from "../db/sql.js";

let sql: Sql;
let server: ServerApp;
let base: string;

before(async () => {
  sql = await createMemoryDb();
  await migrate(sql);
  server = createServerApp(
    {
      port: 0,
      clientOrigin: "http://localhost:3000",
      databaseUrl: null,
      reconnectGraceMs: 1_000,
      roomTtlMs: 60_000,
    },
    sql,
  );
  await new Promise<void>((resolve) =>
    server.httpServer.listen(0, "127.0.0.1", resolve),
  );
  const address = server.httpServer.address();
  if (!address || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.io.disconnectSockets(true);
  server.io.close();
  server.httpServer.closeAllConnections();
  await new Promise<void>((resolve) =>
    server.httpServer.close(() => resolve()),
  );
  await sql.close();
});

describe("hardening", { concurrency: 1 }, () => {
  test("a disconnected juror stays seated through grace and can still vote", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const ada = await join(room.code, "Ada");
      const ben = await join(room.code, "Ben");
      const cam = await join(room.code, "Cam");
      const dee = await join(room.code, "Dee");
      sockets.push(ada.socket, ben.socket, cam.socket, dee.socket);
      const seats = [ada, ben, cam, dee];
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const views = await Promise.all(opening);
      const jury = views.filter((view) => view.role === "jury");
      assert.equal(jury.length, 2, "expected two jurors");
      const juror = socketFor(seats, jury[0]!.you);
      const other = socketFor(seats, jury[1]!.you);
      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      assert.equal(
        (await emitAck(other, "game:question", { text: "Still here?" })).ok,
        true,
        "other juror question",
      );
      const away = once<{ players: { name: string; connected: boolean }[] }>(
        other,
        "room:players",
      );
      juror.disconnect();
      const listed = await away;
      assert.equal(
        listed.players.find((player) => player.name === jury[0]!.you)?.connected,
        false,
        "juror disconnected",
      );
      await server.sweep(Date.now() + 5_000);
      const rebound = await connect();
      sockets.push(rebound);
      const backPromise = waitFor(rebound, isSeatView);
      assert.equal(
        (
          await emitAck(rebound, "session:bind", {
            token: tokenOf(seats, jury[0]!.you),
          })
        ).ok,
        true,
        "rebind",
      );
      const back = await backPromise;
      assert.equal(back.you, jury[0]!.you, "rebound name");
      assert.equal(back.role, "jury", "rebound role");
      assert.equal(
        (await emitAck(rebound, "game:question", { text: "I came back." })).ok,
        true,
        "rebound question",
      );
      const board = await voting;
      assert.equal(board.ballot?.length, 2, "both questions stayed on the ballot");
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("the host can drop and rebind without revealing the chameleon", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const players = await Promise.all(
        ["Ada", "Ben", "Cam"].map((name) => join(room.code, name)),
      );
      sockets.push(...players.map((player) => player.socket));
      const board = waitFor(
        host,
        boardWhere((view) => view.phase === "questions"),
      );
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      assert.equal((await board).chameleon, null, "chameleon hidden before drop");
      host.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 100));
      const listed = once<{ hostConnected: boolean }>(
        players[0]!.socket,
        "room:players",
      );
      const again = await connect();
      sockets.push(again);
      const pending = once<Board>(again, "game:view");
      assert.equal(
        (await emitAck(again, "session:bind", { token: room.hostToken })).ok,
        true,
        "host rebind",
      );
      const restored = await pending;
      assert.equal(restored.chameleon, null, "chameleon still hidden");
      assert.equal("role" in restored, false, "host has no role");
      assert.equal((await listed).hostConnected, true, "host reconnected");
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("rejects the wrong role, a forged name, duplicates, and a bad vote", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const ada = await join(room.code, "Ada");
      const ben = await join(room.code, "Ben");
      const cam = await join(room.code, "Cam");
      const dee = await join(room.code, "Dee");
      sockets.push(ada.socket, ben.socket, cam.socket, dee.socket);
      const seats = [ada, ben, cam, dee];
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      assert.equal((await emitAck(ada.socket, "game:start")).ok, false, "player start");
      assert.equal((await emitAck(host, "game:start")).ok, true, "host start");
      const views = await Promise.all(opening);
      const jury = views.filter((view) => view.role === "jury");
      const target = views.find((view) => view.role === "target");
      assert.ok(target, "target seated");
      const juror = socketFor(seats, jury[0]!.you);
      const targetSocket = socketFor(seats, target.you);
      assert.match(
        (await emitAck(targetSocket, "game:question", { text: "Nope" })).error ?? "",
        /jury|not open|Only a player/i,
        "target cannot ask",
      );
      assert.match(
        (await emitAck(host, "game:question", { text: "Host" })).error ?? "",
        /Only a player/i,
        "host cannot ask",
      );
      assert.match(
        (await emitAck(juror, "game:question", { text: 5 })).error ?? "",
        /string/i,
        "question must be a string",
      );
      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      assert.equal(
        (
          await emitAck(juror, "game:question", {
            text: "Real question?",
            player: target.you,
          })
        ).ok,
        true,
        "forged player field is ignored",
      );
      assert.equal(
        (await emitAck(juror, "game:question", { text: "Again" })).ok,
        false,
        "duplicate question",
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury[1]!.you), "game:question", {
            text: "Second question?",
          })
        ).ok,
        true,
        "second juror",
      );
      await voting;
      assert.match(
        (await emitAck(juror, "game:question-vote", { index: 99 })).error ?? "",
        /ballot|vote/i,
        "index 99",
      );
      assert.match(
        (await emitAck(juror, "game:question-vote", { index: "0" })).error ?? "",
        /ballot|vote/i,
        "string index",
      );
      assert.equal(
        (await emitAck(juror, "game:end-discussion")).ok,
        false,
        "player cannot end discussion",
      );
      const voted = waitFor(
        host,
        boardWhere((view) => view.phase === "responses"),
      );
      assert.equal(
        (await emitAck(juror, "game:question-vote", { index: 0 })).ok,
        true,
        "legal vote",
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury[1]!.you), "game:question-vote", {
            index: 0,
          })
        ).ok,
        true,
        "second vote",
      );
      await voted;
      assert.equal(
        (await emitAck(juror, "game:question-vote", { index: 0 })).ok,
        false,
        "vote after the phase",
      );
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("two jurors submit at once and both questions stay in seat order", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const names = ["Ada", "Ben", "Cam", "Dee"];
      const seats = await Promise.all(names.map((name) => join(room.code, name)));
      sockets.push(...seats.map((seat) => seat.socket));
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const views = await Promise.all(opening);
      const jury = views
        .filter((view) => view.role === "jury")
        .map((view) => view.you);
      assert.equal(jury.length, 2, "two jurors");
      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      const acks = await Promise.all(
        jury.map((name, index) =>
          emitAck(socketFor(seats, name), "game:question", {
            text: `Q-${name}-${index}`,
          }),
        ),
      );
      assert.equal(
        acks.every((ack) => ack.ok),
        true,
        `parallel questions: ${acks.map((ack) => ack.error).join(", ")}`,
      );
      const board = await voting;
      assert.equal(board.ballot?.length, 2, "both landed");
      const ordered = names.filter((name) => jury.includes(name));
      assert.deepEqual(
        board.ballot,
        ordered.map((name) => `Q-${name}-${jury.indexOf(name)}`),
        "ballot follows seating, not arrival",
      );
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("an expired response clock stores blanks once and a second tick does not rescore", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const seats = await Promise.all(
        ["Ada", "Ben", "Cam"].map((name) => join(room.code, name)),
      );
      sockets.push(...seats.map((seat) => seat.socket));
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const views = await Promise.all(opening);
      const jury = views.find((view) => view.role === "jury");
      assert.ok(jury, "one juror");
      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury.you), "game:question", {
            text: "Anything?",
          })
        ).ok,
        true,
      );
      await voting;
      const responses = waitFor(
        host,
        boardWhere((view) => view.phase === "responses"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury.you), "game:question-vote", {
            index: 0,
          })
        ).ok,
        true,
      );
      await responses;
      const discussion = waitFor(
        host,
        boardWhere((view) => view.phase === "discussion"),
      );
      server.tick(Date.now() + 120_000);
      const board = await discussion;
      assert.deepEqual(board.responses, ["", ""], "missing answers are blank");
      const extra = new Promise<Board | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 150);
        host.once("game:view", (view: Board) => {
          clearTimeout(timer);
          resolve(view);
        });
      });
      server.tick(Date.now());
      assert.equal(await extra, null, "a second tick did not advance the discussion");
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("a restart restores the match and a bad payload is skipped", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const seats = await Promise.all(
        ["Ada", "Ben", "Cam"].map((name) => join(room.code, name)),
      );
      sockets.push(...seats.map((seat) => seat.socket));
      const opening = waitFor(
        host,
        boardWhere((view) => view.phase === "questions"),
      );
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const before = await opening;
      const rows = await sql.query<{ state: unknown }>(
        `SELECT g.state FROM games g
         JOIN rooms r ON r.id = g.room_id
         WHERE r.code = $1`,
        [room.code],
      );
      const state = rows[0]?.state;
      const parsed =
        typeof state === "string"
          ? (JSON.parse(state) as { phase?: string })
          : (state as { phase?: string });
      assert.equal(parsed?.phase, "questions", "state was saved");
      await server.reloadGames();
      host.disconnect();
      const again = await connect();
      sockets.push(again);
      const pending = once<Board>(again, "game:view");
      assert.equal(
        (await emitAck(again, "session:bind", { token: room.hostToken })).ok,
        true,
        "rebind after reload",
      );
      const restored = await pending;
      assert.equal(restored.phase, "questions", "match restored");
      assert.equal(restored.round, before.round, "same round");
      assert.equal(restored.chameleon, null, "restored host view stays public");
      await sql.query(
        `UPDATE games SET state = $1 WHERE room_id = (
           SELECT id FROM rooms WHERE code = $2
         )`,
        [JSON.stringify({ phase: "nope" }), room.code],
      );
      await server.reloadGames();
      again.disconnect();
      const skipped = await connect();
      sockets.push(skipped);
      const empty = once<unknown>(skipped, "game:view");
      assert.equal(
        (await emitAck(skipped, "session:bind", { token: room.hostToken })).ok,
        true,
        "bind after a bad save",
      );
      assert.equal(await empty, null, "a bad save is skipped");
      assert.equal((await emitAck(skipped, "room:close")).ok, true, "close");
      const leftover = await sql.query<{ state: unknown }>(
        `SELECT g.state FROM games g
         JOIN rooms r ON r.id = g.room_id
         WHERE r.code = $1`,
        [room.code],
      );
      assert.equal(leftover[0]?.state ?? null, null, "close clears state");
      const rejected = await connect();
      sockets.push(rejected);
      assert.equal(
        (await emitAck(rejected, "session:bind", { token: room.hostToken })).ok,
        false,
        "closed room rejects the old token",
      );
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("eight players submit together", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const names = ["Ada", "Ben", "Cam", "Dee", "Eve", "Fay", "Gus", "Hal"];
      const seats = await Promise.all(names.map((name) => join(room.code, name)));
      sockets.push(...seats.map((seat) => seat.socket));
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      const started = Date.now();
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const views = await Promise.all(opening);
      const jury = views.filter((view) => view.role === "jury");
      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      const acks = await Promise.all(
        jury.map((view) =>
          emitAck(socketFor(seats, view.you), "game:question", {
            text: `From ${view.you}`,
          }),
        ),
      );
      assert.equal(
        acks.every((ack) => ack.ok),
        true,
        `eight-room questions: ${acks.map((ack) => ack.error).join(", ")}`,
      );
      const board = await voting;
      assert.equal(board.ballot?.length, jury.length, "every juror landed");
      assert.ok(Date.now() - started < 3_000, "eight players finished within 3s");
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("a burst of game events is limited and bad room codes stay rejected", async () => {
    const sockets: Socket[] = [];
    try {
      const room = await openRoom();
      const host = await bind(room.hostToken);
      sockets.push(host);
      const short = await fetch(`${base}/rooms/nope`);
      assert.equal(short.status, 400, "short code");
      const lower = await fetch(`${base}/rooms/abcd`);
      assert.equal(lower.status, 400, "lowercase code");
      const missing = await fetch(`${base}/rooms/ZZZZ`);
      assert.equal(missing.status, 404, "unknown code");
      const listed = (await (await fetch(`${base}/rooms/${room.code}`)).json()) as {
        players: unknown;
        hostToken?: string;
      };
      assert.equal(listed.hostToken, undefined, "room lookup hides the token");
      const seats = await Promise.all(
        ["Ada", "Ben", "Cam"].map((name) => join(room.code, name)),
      );
      sockets.push(...seats.map((seat) => seat.socket));
      assert.equal((await emitAck(host, "game:start")).ok, true, "start");
      const burst = await Promise.all(
        Array.from({ length: 25 }, () =>
          emitAck(seats[0]!.socket, "game:question", { text: "spam" }),
        ),
      );
      assert.equal(
        burst.some((ack) => ack.error === "Slow down."),
        true,
        "burst was limited",
      );
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });
});

async function openRoom() {
  return (await post("/rooms")) as { code: string; hostToken: string };
}

async function bind(token: string) {
  const socket = await connect();
  const ack = await emitAck(socket, "session:bind", { token });
  assert.equal(ack.ok, true, ack.error ?? "bind");
  return socket;
}

async function join(code: string, name: string) {
  const body = (await post(`/rooms/${code}/players`, { name })) as {
    sessionToken: string;
    name: string;
  };
  const socket = await bind(body.sessionToken);
  return { socket, name: body.name, token: body.sessionToken };
}

function tokenOf(seats: { name: string; token: string }[], name: string) {
  const found = seats.find((seat) => seat.name === name);
  if (!found) throw new Error(`missing token for ${name}`);
  return found.token;
}

function socketFor(seats: { socket: Socket; name: string }[], name: string) {
  const found = seats.find((seat) => seat.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found.socket;
}

async function post(path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  assert.equal(response.status, 201, `${path} ${response.status}`);
  return response.json();
}

function connect(): Promise<Socket> {
  const socket = ioClient(base, { transports: ["websocket"] });
  return new Promise((resolve, reject) => {
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

function emitAck(
  socket: Socket,
  event: string,
  body?: unknown,
): Promise<{ ok: boolean; error?: string }> {
  return socket.timeout(2000).emitWithAck(event, body ?? {});
}

function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${event}.`)),
      1000,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function waitFor<T>(
  socket: Socket,
  ready: (view: unknown) => view is T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Timed out waiting for the game.")),
      2000,
    );
    const onView = (view: unknown) => {
      if (!ready(view)) return;
      clearTimeout(timer);
      socket.off("game:view", onView);
      resolve(view);
    };
    socket.on("game:view", onView);
  });
}

function isSeatView(view: unknown): view is Seat {
  return !!view && typeof view === "object" && "role" in view;
}

function boardWhere(check: (view: Board) => boolean) {
  return (view: unknown): view is Board =>
    !!view &&
    typeof view === "object" &&
    "phase" in view &&
    !("role" in view) &&
    check(view as Board);
}
