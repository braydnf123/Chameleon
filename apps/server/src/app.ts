import cors from "cors";
import express from "express";
import { createServer, type Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { ServerConfig } from "./config.js";
import type { Sql } from "./db/sql.js";
import { handleError } from "./http/handle-error.js";
import { roomRouter } from "./http/routes.js";
import { log } from "./log.js";
import { RoomHub } from "./realtime/hub.js";

export type ServerApp = {
  httpServer: HttpServer;
  io: Server;
  sweep: (now?: number) => Promise<void>;
  tick: (now?: number) => void;
  reloadGames: () => Promise<void>;
};

type PingReply = { ok: true; at: number };

export function createServerApp(config: ServerConfig, sql?: Sql): ServerApp {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.clientOrigin }));
  app.use((req, res, next) => {
    const started = Date.now();
    res.on("finish", () => {
      log.info("http", {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Date.now() - started,
      });
    });
    next();
  });
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "16kb" }));
  app.get("/health", (_req, res) => {
    if (!sql) {
      res.json({ ok: true });
      return;
    }
    void sql.query("SELECT 1").then(
      () => {
        if (!res.headersSent) res.json({ ok: true });
      },
      () => {
        log.error("health", { detail: "database unreachable" });
        if (!res.headersSent) res.status(503).json({ ok: false });
      },
    );
  });
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: config.clientOrigin },
  });
  let sweep: (now?: number) => Promise<void> = async () => undefined;
  let tick: (now?: number) => void = () => undefined;
  let reloadGames: () => Promise<void> = async () => undefined;
  if (sql) {
    const hub = new RoomHub(io, sql, config.reconnectGraceMs, config.roomTtlMs);
    app.use(roomRouter(sql, hub));
    io.on("connection", (socket) => hub.attach(socket));
    const sweepTimer = setInterval(() => {
      void hub.sweep();
    }, 5_000);
    const gameTimer = setInterval(() => hub.tick(), 1_000);
    sweepTimer.unref();
    gameTimer.unref();
    httpServer.on("close", () => {
      clearInterval(sweepTimer);
      clearInterval(gameTimer);
    });
    sweep = (now) => hub.sweep(now);
    tick = (now) => hub.tick(now);
    reloadGames = () => hub.reloadGames();
  }
  app.use(handleError);

  io.on("connection", (socket) => {
    socket.emit("server:hello", { socketId: socket.id });

    socket.on("client:ping", (...args: unknown[]) => {
      const ack = args.find((arg) => typeof arg === "function") as
        ((reply: PingReply) => void) | undefined;
      ack?.({ ok: true, at: Date.now() });
    });
  });

  return { httpServer, io, sweep, tick, reloadGames };
}
