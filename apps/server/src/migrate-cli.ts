import { migrate } from "./db/migrate.js";
import { createPostgres } from "./db/sql.js";
import { loadConfig } from "./config.js";
import { log } from "./log.js";

const { databaseUrl } = loadConfig(process.env);
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
const sql = createPostgres(databaseUrl);
const applied = await migrate(sql);
log.info("migrations applied", {
  count: applied.length,
  files: applied.join(",") || "none",
});
await sql.close();
