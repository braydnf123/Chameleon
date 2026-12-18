import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server as HttpServer } from "node:http";
import { io as ioClient, type Socket } from "socket.io-client";
import { createServerApp, type ServerApp } from "./app.js";
import { loadConfig } from "./config.js";
import { postgresConfig } from "./db/sql.js";

let server: ServerApp;
let baseUrl: string;

before(async () => {
  server = createServerApp({
    port: 0,
    clientOrigin: "http://localhost:3000",
    databaseUrl: null,
    reconnectGraceMs: 20_000,
    roomTtlMs: 900_000,
  });
  await listen(server.httpServer);
  const address = server.httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not bind to a port.");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.io.close();
  await new Promise<void>((resolve, reject) => {
    server.httpServer.close((error) => (error ? reject(error) : resolve()));
  });
});

test("loadConfig uses local defaults", () => {
  assert.deepEqual(loadConfig({}), {
    port: 4000,
    clientOrigin: "http://localhost:3000",
    databaseUrl: null,
    reconnectGraceMs: 20_000,
    roomTtlMs: 900_000,
  });
});

test("API_PORT overrides PORT", () => {
  assert.equal(loadConfig({ API_PORT: "8080", PORT: "4000" }).port, 8080);
});

test("remote postgres turns on TLS", () => {
  const local = postgresConfig(
    "postgres://user:password@localhost:5432/chameleon",
  );
  assert.equal("ssl" in local, false);
  const remote = postgresConfig(
    "postgres://user:password@db.example.com:5432/chameleon",
  );
  assert.deepEqual(remote.ssl, { rejectUnauthorized: false });
});

test("loadConfig rejects a bad port", () => {
  assert.throws(() => loadConfig({ PORT: "nope" }), /PORT/);
});

test("GET /health returns ok", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test("a socket receives hello and a ping ack", async () => {
  const socket = ioClient(baseUrl, { transports: ["websocket"] });
  try {
    const hello = await once<{ socketId: string }>(socket, "server:hello");
    assert.equal(hello.socketId, socket.id);
    const reply = await socket.timeout(2000).emitWithAck("client:ping");
    assert.equal(reply.ok, true);
    assert.equal(typeof reply.at, "number");
  } finally {
    socket.close();
  }
});

function listen(httpServer: HttpServer): Promise<void> {
  return new Promise((resolve) => {
    httpServer.listen(0, "127.0.0.1", resolve);
  });
}

function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.once(event, resolve);
    socket.once("connect_error", reject);
  });
}
