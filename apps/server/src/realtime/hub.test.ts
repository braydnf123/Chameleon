import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { io as ioClient, type Socket } from "socket.io-client";
import { createServerApp, type ServerApp } from "../app.js";
import { migrate } from "../db/migrate.js";
import { createMemoryDb } from "../db/pglite.js";
import type { Sql } from "../db/sql.js";
import type { Ack, RoomView } from "./hub.js";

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
      roomTtlMs: 5_000,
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

describe("room hub", { concurrency: 1 }, () => {
  test("two players join, reconnect, and leave while the host watches", async () => {
    const sockets: Socket[] = [];
    try {
      const created = await post("/rooms");
      const room = created as { code: string; hostToken: string };
      const host = await connect();
      sockets.push(host);
      const joined = nextView(host);
      const hostAck = await emitAck(host, "session:bind", {
        token: room.hostToken,
      });
      assert.equal(hostAck.ok, true);
      assert.deepEqual((await joined).players, []);

      const [ada, ben] = await Promise.all([
        post(`/rooms/${room.code}/players`, { name: "Ada" }),
        post(`/rooms/${room.code}/players`, { name: "Ben" }),
      ]);
      const adaToken = (ada as { sessionToken: string }).sessionToken;
      const benToken = (ben as { sessionToken: string }).sessionToken;

      const adaSocket = await connect();
      const benSocket = await connect();
      sockets.push(adaSocket, benSocket);
      const waiting = waitFor(
        host,
        (view) =>
          view.players.length === 2 &&
          view.players.every((player) => player.connected),
      );
      const [adaAck, benAck] = await Promise.all([
        emitAck(adaSocket, "session:bind", { token: adaToken }),
        emitAck(benSocket, "session:bind", { token: benToken }),
      ]);
      assert.equal(adaAck.ok, true);
      assert.equal(benAck.ok, true);
      const both = await waiting;
      assert.deepEqual(both.players.map((player) => player.name).sort(), [
        "Ada",
        "Ben",
      ]);
      assert.equal(
        both.players.every((player) => player.connected),
        true,
      );

      const dropped = nextView(host);
      benSocket.disconnect();
      const away = await dropped;
      assert.equal(
        away.players.find((player) => player.name === "Ben")?.connected,
        false,
      );

      const back = nextView(host);
      const benAgain = await connect();
      sockets.push(benAgain);
      assert.equal(
        (await emitAck(benAgain, "session:bind", { token: benToken })).ok,
        true,
      );
      assert.equal(
        (await back).players.find((player) => player.name === "Ben")?.connected,
        true,
      );

      const left = nextView(host);
      assert.equal((await emitAck(benAgain, "room:leave")).ok, true);
      const remaining = await left;
      assert.deepEqual(
        remaining.players.map((player) => player.name),
        ["Ada"],
      );

      assert.equal((await emitAck(adaSocket, "room:close")).ok, false);
      const closed = once<{ code: string }>(adaSocket, "room:closed");
      assert.equal((await emitAck(host, "room:close")).ok, true);
      assert.equal((await closed).code, room.code);
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("a disconnected player is removed after the grace period", async () => {
    const created = (await post("/rooms")) as {
      code: string;
      hostToken: string;
    };
    const host = await connect();
    const player = await connect();
    try {
      assert.equal(
        (await emitAck(host, "session:bind", { token: created.hostToken })).ok,
        true,
      );
      const joined = (await post(`/rooms/${created.code}/players`, {
        name: "Ada",
      })) as {
        sessionToken: string;
      };
      const seen = waitFor(host, (view) =>
        view.players.some((seat) => seat.name === "Ada" && seat.connected),
      );
      assert.equal(
        (await emitAck(player, "session:bind", { token: joined.sessionToken }))
          .ok,
        true,
      );
      await seen;

      const away = nextView(host);
      player.disconnect();
      assert.equal((await away).players[0]?.connected, false);

      await new Promise((resolve) => setTimeout(resolve, 50));
      const removed = nextView(host);
      await server.sweep(Date.now() + 1_000);
      assert.deepEqual((await removed).players, []);
    } finally {
      host.disconnect();
      player.disconnect();
    }
  });

  test("a bad token is rejected and an empty room expires", async () => {
    const host = await connect();
    const bad = await emitAck(host, "session:bind", {
      token: "not-a-real-session-token",
    });
    assert.equal(bad.ok, false);
    host.disconnect();

    const created = (await post("/rooms")) as {
      code: string;
      hostToken: string;
    };
    const socket = await connect();
    assert.equal(
      (await emitAck(socket, "session:bind", { token: created.hostToken })).ok,
      true,
    );
    socket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await server.sweep(Date.now() + 5_000);
    const again = await connect();
    try {
      const expired = await emitAck(again, "session:bind", {
        token: created.hostToken,
      });
      assert.equal(expired.ok, false);
    } finally {
      again.disconnect();
    }
  });
});

async function post(path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  assert.equal(response.status, 201);
  return response.json();
}

function connect(): Promise<Socket> {
  const socket = ioClient(base, { transports: ["websocket"] });
  return new Promise((resolve, reject) => {
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

function emitAck(socket: Socket, event: string, body?: unknown): Promise<Ack> {
  return socket.timeout(2000).emitWithAck(event, body ?? {});
}

function nextView(socket: Socket): Promise<RoomView> {
  return once(socket, "room:players");
}

function waitFor(
  socket: Socket,
  ready: (view: RoomView) => boolean,
): Promise<RoomView> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Timed out waiting for players.")),
      2000,
    );
    const onView = (view: RoomView) => {
      if (!ready(view)) return;
      clearTimeout(timer);
      socket.off("room:players", onView);
      resolve(view);
    };
    socket.on("room:players", onView);
  });
}

function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${event}.`)),
      2000,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}
