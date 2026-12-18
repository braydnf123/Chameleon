export type ServerConfig = {
  port: number;
  clientOrigin: string;
  databaseUrl: string | null;
  reconnectGraceMs: number;
  roomTtlMs: number;
};

export function loadConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const rawPort = env.API_PORT ?? env.PORT ?? "4000";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(
      `PORT must be an integer from 0 to 65535. Received ${rawPort}.`,
    );
  }

  const rawOrigin = env.CLIENT_ORIGIN ?? "http://localhost:3000";
  let origin: URL;
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error(
      `CLIENT_ORIGIN must be an http or https URL. Received ${rawOrigin}.`,
    );
  }
  if (origin.protocol !== "http:" && origin.protocol !== "https:") {
    throw new Error(
      `CLIENT_ORIGIN must be an http or https URL. Received ${rawOrigin}.`,
    );
  }

  const databaseUrl = env.DATABASE_URL?.trim() || null;
  if (
    databaseUrl &&
    databaseUrl !== "memory" &&
    !/^postgres(ql)?:\/\//.test(databaseUrl)
  ) {
    throw new Error("DATABASE_URL must be a postgres connection string or memory.");
  }

  return {
    port,
    clientOrigin: origin.origin,
    databaseUrl,
    reconnectGraceMs: duration(env.RECONNECT_GRACE_MS, 20_000),
    roomTtlMs: duration(env.ROOM_TTL_MS, 15 * 60 * 1000),
  };
}

function duration(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error("Timing values must be non-negative integers.");
  }
  return value;
}
