import pg from "pg";

export type Sql = {
  query<T>(text: string, params?: unknown[]): Promise<T[]>;
  exec(text: string): Promise<void>;
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

export function postgresConfig(connectionString: string): pg.PoolConfig {
  let host = "";
  try {
    host = new URL(connectionString).hostname;
  } catch {
    host = "";
  }
  const local = host === "localhost" || host === "127.0.0.1";
  const disabled = /(?:\?|&)sslmode=disable(?:&|$)/.test(connectionString);
  if (local || disabled) return { connectionString };
  return { connectionString, ssl: { rejectUnauthorized: false } };
}

export function createPostgres(connectionString: string): Sql {
  const pool = new pg.Pool(postgresConfig(connectionString));
  return {
    async query<T>(text: string, params: unknown[] = []) {
      const result = await pool.query(text, params);
      return result.rows as T[];
    },
    async exec(text: string) {
      await pool.query(text);
    },
    async tx(fn) {
      const client = await pool.connect();
      const scoped = clientSql(client);
      try {
        await client.query("BEGIN");
        const value = await fn(scoped);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function clientSql(client: pg.PoolClient): Sql {
  return {
    async query<T>(text: string, params: unknown[] = []) {
      const result = await client.query(text, params);
      return result.rows as T[];
    },
    exec: (text) => client.query(text).then(() => undefined),
    tx: () => Promise.reject(new Error("Nested transactions are not used.")),
    close: () => Promise.resolve(),
  };
}
