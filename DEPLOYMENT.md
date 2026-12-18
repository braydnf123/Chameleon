# Deployment

One public HTTPS origin serves the host screen, the phones, and the Socket.IO API. One Node process owns the live rooms. PostgreSQL stores rooms, sessions, and the match in `games.state`. Do not run a second API process against the same rooms. The sockets are not shared.

The image is `Dockerfile`. `deploy/start.sh` starts the API on `API_PORT` (4000), Next.js on `WEB_PORT` (3000), and `deploy/proxy.mjs` on `PORT` (the public port). The proxy sends `/health`, `/rooms`, `/sessions`, and `/socket.io` to the API, including WebSocket upgrades. Everything else goes to Next.js.

TLS stops at the host. Browsers use `https://` and the socket client uses `wss://` on that same origin. Leave `NEXT_PUBLIC_SOCKET_URL` unset in that setup. Set it only when the API is on a different origin, and set `CLIENT_ORIGIN` to the exact web origin (`https://host`, no path).

## Environment

Set these on the host. Do not commit them.

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | `postgres://` URL for the managed database. Required. |
| `CLIENT_ORIGIN` | Public `https` origin. On Fly and Render the start script fills this from the platform URL when it is unset. |
| `PORT` | Public proxy port. Fly uses `8080`. Render sets this. |
| `API_PORT` | API listen port inside the machine. Default `4000`. |
| `NODE_ENV` | `production` |

`DATABASE_URL=memory` is for local development only. That database disappears when the process exits.

Remote Postgres connections turn TLS on. `sslmode=disable` or a `localhost` host does not.

## First deploy

Apply the schema by booting the API. Startup runs `apps/server/migrations` and records filenames in `schema_migrations`. A second boot skips files that already ran. Logs are one JSON object per line and do not include tokens or the database URL.

### Fly

```bash
fly auth login
fly postgres create --name chameleon-db --region sjc
fly apps create chameleon
fly postgres attach chameleon-db --app chameleon
fly deploy
```

`fly.toml` keeps one machine running (`auto_stop_machines = "off"`, `min_machines_running = 1`) and redirects HTTP to HTTPS. `fly postgres attach` sets `DATABASE_URL`. Change the `app` name in `fly.toml` if `chameleon` is taken. The live URL is `https://<app-name>.fly.dev`.

### Render

`render.yaml` describes one web service and a Postgres instance. In the Render dashboard, create a Blueprint from this repo. Render injects `DATABASE_URL` and `RENDER_EXTERNAL_URL`. The service plan is a paid always-on instance. A free instance that sleeps will drop live games.

## Checks after deploy

```bash
curl -fsS https://<your-host>/health
```

`{"ok":true}` means the process can query Postgres. Then open the host screen, join three phones, and play one round through the scoreboard.

## Backups

Turn on the host's automated Postgres backups (Fly Postgres or Render Postgres). For a manual copy, from a machine that has `pg_dump` and `DATABASE_URL` set in the environment:

```bash
sh deploy/backup.sh
```

That writes `backups/chameleon-<timestamp>.dump` and does not print the URL. `backups/` is gitignored. Restore with `pg_restore --dbname="$DATABASE_URL" --clean --if-exists <file>`. Restoring does not rebuild a live match that was only in a crashed process if that match was never written. Accepted actions are written to `games.state` before the clients are told.

## Logs and errors

The API and the proxy write JSON logs to stdout. Use the host's log viewer (`fly logs`, or Render's logs). A database outage makes `/health` return 503 with `{"ok":false}`. Uncaught errors are logged as `uncaught` or `unhandled` and the process exits so the host can restart it. There is no third-party error tracker. Add a log drain on the host if you want alerts.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Host screen stuck on LINKING | `CLIENT_ORIGIN` matches the site the browser opened. The socket path is `/socket.io` on that same origin. |
| `{"ok":false}` from `/health` | `DATABASE_URL`, the database is up, and the security group allows the app. |
| Phones cannot join | The room code is four letters. The API log for `POST /rooms/:code/players` has the status. |
| Game vanished after a restart | `DATABASE_URL` must be Postgres, not `memory`. A corrupt `games.state` is skipped and logged as `skipped game state`. |
| Second server does not see the room | Expected. Run one API process. |

## Local production build

```bash
npm run build -w @chameleon/server
npm run build -w @chameleon/web
```

The API bundle is `apps/server/dist/server.js`. Tests still run from TypeScript and do not need that bundle.
