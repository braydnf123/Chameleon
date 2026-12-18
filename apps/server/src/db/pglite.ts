import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./sql.js";

export async function createMemoryDb(): Promise<Sql> {
  const db = new PGlite();
  return {
    async query<T>(text: string, params: unknown[] = []) {
      const result = await db.query<T>(text, params);
      return result.rows;
    },
    async exec(text: string) {
      await db.exec(text);
    },
    async tx(fn) {
      return db.transaction(async (tx) =>
        fn({
          async query<T>(text: string, params: unknown[] = []) {
            const result = await tx.query<T>(text, params);
            return result.rows;
          },
          async exec(text: string) {
            await tx.exec(text);
          },
          tx: () =>
            Promise.reject(new Error("Nested transactions are not used.")),
          close: () => Promise.resolve(),
        }),
      );
    },
    close: () => db.close(),
  };
}
