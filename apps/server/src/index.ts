import { createServerApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createMemoryDb } from "./db/pglite.js";
import { createPostgres } from "./db/sql.js";
import { log } from "./log.js";

const config = loadConfig(process.env);
if (!config.databaseUrl) throw new Error("DATABASE_URL is required.");
const sql =
  config.databaseUrl === "memory"
    ? await createMemoryDb()
    : createPostgres(config.databaseUrl);
const applied = await migrate(sql);
if (applied.length > 0) log.info("migrated", { files: applied.join(",") });
const { httpServer, io, reloadGames } = createServerApp(config, sql);
await reloadGames();

httpServer.listen(config.port, "0.0.0.0", () => {
  log.info("server listening", { port: config.port });
});

function shutdown() {
  io.close();
  httpServer.close(() => {
    void sql.close();
  });
}

process.on("unhandledRejection", (error) => {
  log.error("unhandled", {
    detail: error instanceof Error ? error.message : "unknown",
  });
});
process.on("uncaughtException", (error) => {
  log.error("uncaught", { detail: error.message });
  shutdown();
  process.exit(1);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
