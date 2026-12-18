import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server as HttpServer } from "node:http";
import { createServerApp, type ServerApp } from "../app.js";
import { migrate } from "../db/migrate.js";
import { createMemoryDb } from "../db/pglite.js";
import type { Sql } from "../db/sql.js";
import { createRoom } from "../rooms/store.js";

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
      reconnectGraceMs: 20_000,
      roomTtlMs: 900_000,
    },
    sql,
  );
  await new Promise<void>((resolve) =>
    server.httpServer.listen(0, "127.0.0.1", resolve),
  );
  const address = server.httpServer.address();
  if (!address || typeof address === "string")
    throw new Error("Test server did not bind.");
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.io.close();
  await closeHttp(server.httpServer);
  await sql.close();
});

test("migrate can run twice", async () => {
  assert.deepEqual(await migrate(sql), []);
});

test("a taken room code is retried", async () => {
  const planned = ["AAAA", "AAAA", "BBBB"];
  await createRoom(sql, () => planned.shift() ?? "CCCC");
  const second = await createRoom(sql, () => planned.shift() ?? "CCCC");
  assert.equal(second.code, "BBBB");
});

test("create, join, and read a session", async () => {
  const created = await post("/rooms", {});
  assert.equal(created.status, 201);
  const room = created.body as {
    code: string;
    hostToken: string;
    gameId: string;
  };
  assert.match(room.code, /^[A-Z]{4}$/);
  assert.equal(typeof room.gameId, "string");

  const empty = await get(`/rooms/${room.code}`);
  assert.deepEqual(empty.body, {
    code: room.code,
    status: "lobby",
    players: [],
  });

  const joined = await post(`/rooms/${room.code}/players`, { name: " Cam " });
  assert.equal(joined.status, 201);
  const player = joined.body as { name: string; sessionToken: string };
  assert.equal(player.name, "Cam");

  const listed = await get(`/rooms/${room.code}`);
  assert.deepEqual((listed.body as { players: string[] }).players, ["Cam"]);

  const duplicate = await post(`/rooms/${room.code}/players`, { name: "cam" });
  assert.equal(duplicate.status, 409);

  const host = await get("/sessions/current", room.hostToken);
  assert.deepEqual(host.body, { role: "host", code: room.code });
  const mine = await get("/sessions/current", player.sessionToken);
  assert.deepEqual(mine.body, { role: "player", code: room.code, name: "Cam" });
  assert.equal((await get("/sessions/current", "nope")).status, 401);
});

test("validation and a full room", async () => {
  assert.equal(
    (await post("/rooms/nope/players", { name: "Cam" })).status,
    400,
  );
  assert.equal((await get("/rooms/ZZZZ")).status, 404);
  const badJson = await fetch(`${base}/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  assert.equal(badJson.status, 400);

  const created = await post("/rooms", {});
  const { code } = created.body as { code: string };
  for (let i = 0; i < 8; i += 1) {
    const joined = await post(`/rooms/${code}/players`, { name: `P${i}` });
    assert.equal(joined.status, 201);
  }
  assert.equal(
    (await post(`/rooms/${code}/players`, { name: "Extra" })).status,
    409,
  );
  assert.equal(
    (await post(`/rooms/${code}/players`, { name: "" })).status,
    400,
  );
});

async function post(path: string, body: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "content-type":
        typeof body === "string" ? "text/plain" : "application/json",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function get(path: string, token?: string) {
  const response = await fetch(`${base}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, body: await response.json() };
}

function closeHttp(httpServer: HttpServer): Promise<void> {
  return new Promise((resolve, reject) => {
    httpServer.close((error) => (error ? reject(error) : resolve()));
  });
}
