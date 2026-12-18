import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "./sql.js";

async function migrationsDir(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../migrations"),
    join(here, "../migrations"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("Migrations folder not found.");
}

export async function migrate(sql: Sql, dir?: string): Promise<string[]> {
  const folder = dir ?? (await migrationsDir());
  await sql.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const applied = new Set(
    (await sql.query<{ id: string }>("SELECT id FROM schema_migrations")).map(
      (row) => row.id,
    ),
  );
  const files = (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const body = await readFile(join(folder, file), "utf8");
    await sql.exec(body);
    await sql.query("INSERT INTO schema_migrations (id) VALUES ($1)", [file]);
    ran.push(file);
  }
  return ran;
}
