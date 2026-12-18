import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { io as ioClient, type Socket } from "socket.io-client";
import type { Board, Seat } from "@chameleon/game";
import { createServerApp, type ServerApp } from "../app.js";
import { migrate } from "../db/migrate.js";
import { createMemoryDb } from "../db/pglite.js";
import type { Sql } from "../db/sql.js";
import type { Ack } from "./hub.js";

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

describe("a full round", { concurrency: 1 }, () => {
  test("three phones and a host play, and each sees only their view", async () => {
    const sockets: Socket[] = [];
    try {
      const room = (await post("/rooms")) as {
        code: string;
        hostToken: string;
      };
      const host = await connect();
      sockets.push(host);
      assert.equal(
        (await emitAck(host, "session:bind", { token: room.hostToken })).ok,
        true,
      );
      assert.equal((await emitAck(host, "game:start")).ok, false);

      const ada = await join(room.code, "Ada");
      const ben = await join(room.code, "Ben");
      sockets.push(ada.socket, ben.socket);
      const early = await emitAck(host, "game:start");
      assert.equal(early.ok, false);

      const cam = await join(room.code, "Cam");
      sockets.push(cam.socket);
      const seats = [ada, ben, cam];
      const opening = seats.map((seat) => waitFor(seat.socket, isSeatView));
      const board = waitFor(
        host,
        boardWhere((view) => view.phase === "questions"),
      );
      assert.equal((await emitAck(host, "game:start")).ok, true);
      const hostView = await board;
      const views = await Promise.all(opening);
      assert.equal(hostView.chameleon, null);
      assert.equal("role" in hostView, false);
      assert.equal(hostView.ballot, null);
      const chameleon = views.find((view) => view.role === "chameleon");
      const target = views.find((view) => view.role === "target");
      const jury = views.filter((view) => view.role === "jury");
      assert.ok(chameleon && target && jury.length === 1);
      assert.equal(
        JSON.stringify(hostView).includes(`"chameleon":"${chameleon.you}"`),
        false,
      );

      const leaked = { value: false };
      const chameleonSocket = seats.find(
        (seat) => seat.name === chameleon.you,
      )?.socket;
      assert.ok(chameleonSocket);
      chameleonSocket.on("game:view", (view: Seat) => {
        if (
          view.phase === "responses" &&
          JSON.stringify(view).includes("TARGET-ONLY")
        ) {
          leaked.value = true;
        }
      });

      const voting = waitFor(
        host,
        boardWhere((view) => view.phase === "questionVote"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury[0]!.you), "game:question", {
            text: "Color?",
          })
        ).ok,
        true,
      );
      const voteBoard = await voting;
      assert.deepEqual(voteBoard.ballot, ["Color?"]);
      assert.equal(voteBoard.question, null);

      const writing = waitFor(
        host,
        boardWhere((view) => view.phase === "responses"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury[0]!.you), "game:question-vote", {
            index: 0,
          })
        ).ok,
        true,
      );
      assert.equal((await writing).question, "Color?");
      assert.equal(
        (
          await emitAck(socketFor(seats, target.you), "game:question", {
            text: "Nope",
          })
        ).ok,
        false,
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, target.you), "game:response", {
            text: "TARGET-ONLY",
          })
        ).ok,
        true,
      );
      const talking = waitFor(
        host,
        boardWhere((view) => view.phase === "discussion"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, chameleon.you), "game:response", {
            text: "CHAMELEON-ONLY",
          })
        ).ok,
        true,
      );
      const discussion = await talking;
      assert.equal(discussion.chameleon, null);
      assert.ok(discussion.responses?.includes("TARGET-ONLY"));
      assert.equal(leaked.value, false);
      assert.equal(
        (await emitAck(socketFor(seats, jury[0]!.you), "room:leave")).ok,
        false,
      );

      const guessing = waitFor(
        host,
        boardWhere((view) => view.phase === "responseVote"),
      );
      assert.equal((await emitAck(host, "game:end-discussion")).ok, true);
      await guessing;
      const scored = waitFor(
        host,
        boardWhere((view) => view.phase === "scoreboard"),
      );
      assert.equal(
        (
          await emitAck(socketFor(seats, jury[0]!.you), "game:response-vote", {
            index: 0,
          })
        ).ok,
        true,
      );
      const result = await scored;
      assert.equal(result.outcome?.kind, "scored");
      assert.equal(typeof result.chameleon, "string");
      assert.equal(
        result.players.some((player) => player.points > 0),
        true,
      );

      const again = waitFor(
        host,
        boardWhere((view) => view.round === 2),
      );
      assert.equal((await emitAck(host, "game:continue")).ok, true);
      assert.equal((await again).phase, "questions");
      assert.equal((await emitAck(host, "game:quit")).ok, false);
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  test("the question clock ends an empty round", async () => {
    const sockets: Socket[] = [];
    try {
      const room = (await post("/rooms")) as {
        code: string;
        hostToken: string;
      };
      const host = await connect();
      sockets.push(host);
      await emitAck(host, "session:bind", { token: room.hostToken });
      for (const name of ["Ada", "Ben", "Cam"]) {
        const seat = await join(room.code, name);
        sockets.push(seat.socket);
      }
      const started = waitFor(
        host,
        boardWhere((view) => view.phase === "questions"),
      );
      assert.equal((await emitAck(host, "game:start")).ok, true);
      await started;
      const skipped = waitFor(
        host,
        boardWhere((view) => view.outcome?.kind === "noQuestion"),
      );
      server.tick(Date.now() + 60_000);
      const view = await skipped;
      assert.equal(view.phase, "scoreboard");
      assert.equal(
        view.players.every((player) => player.points === 0),
        true,
      );
      const done = waitFor(
        host,
        boardWhere((view) => view.phase === "finished"),
      );
      assert.equal((await emitAck(host, "game:quit")).ok, true);
      assert.equal((await done).end, "quit");
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });
});

async function join(code: string, name: string) {
  const body = (await post(`/rooms/${code}/players`, { name })) as {
    sessionToken: string;
    name: string;
  };
  const socket = await connect();
  assert.equal(
    (await emitAck(socket, "session:bind", { token: body.sessionToken })).ok,
    true,
  );
  return { socket, name: body.name };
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
