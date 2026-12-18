# Chameleon

Multiplayer social deduction game. The TV runs the host screen. Phones join as players. The server decides roles, votes, timers, and scores.

The original Python and HTML files at the repository root are the rules reference. Do not overwrite them.

Game rules live in `packages/game`. The server applies them and sends each socket its own view. See `apps/server/EVENTS.md`. Rooms and sessions are stored in PostgreSQL. See `apps/server/SCHEMA.md`. Production hosting is described in `DEPLOYMENT.md`.

## Layout

- `apps/web` — Next.js host (`/`) and player (`/play`) screens
- `apps/server` — Express and Socket.IO
- `packages/game` — TypeScript rules, filled in during Phase 5
- `readme.txt`, `chameleon.py`, `player_class.py`, `chameleon.html` — original game

## Requirements

Node.js 22 or newer.

## Setup

```bash
npm install
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env.local
```

`apps/server/.env` and `apps/web/.env.local` are local files and are not committed. The server also runs with the defaults in those examples if the variables are already set in the shell.

| Variable                 | App    | Purpose                                                                                       |
| ------------------------ | ------ | --------------------------------------------------------------------------------------------- |
| `PORT`                   | server | HTTP and Socket.IO port. Default `4000`.                                                      |
| `CLIENT_ORIGIN`          | server | Browser origin allowed to call the API and connect a socket. Default `http://localhost:3000`. |
| `DATABASE_URL`           | server | Postgres connection string. Required to boot the server.                                      |
| `NEXT_PUBLIC_SOCKET_URL` | web    | Socket.IO server URL. Default `http://localhost:4000`.                                        |

Create the database, then apply migrations:

```bash
npm run migrate -w @chameleon/server
```

`POST /rooms` creates a lobby, a host session, and a pending game row. `POST /rooms/:code/players` joins with `{ "name" }`. `GET /rooms/:code` lists names. `GET /sessions/current` with `Authorization: Bearer <token>` reads the host or player session. Tokens are returned once and only their hashes are stored.

`DATABASE_URL=memory` boots an embedded database and applies the migrations. A `postgres://` URL uses PostgreSQL instead.

After a socket connects, `session:bind` with `{ token }` enters the room from that session. The server emits `room:players` with who is connected. `room:leave` removes a player. `room:close` is host-only. A disconnected player stays for `RECONNECT_GRACE_MS` (20 seconds) in the lobby. During a match they stay until the game ends, so a vote cannot stall. A lobby with nobody connected closes after `ROOM_TTL_MS` (15 minutes).

The live match is saved in `games.state` and loaded again on boot. A reload of the host or player tab keeps its token in `sessionStorage` and binds the same session. More than 20 game events from one socket in a second are rejected.

## Run locally

Use two terminals:

```bash
npm run dev:server
npm run dev:web
```

- Host screen: http://localhost:3000
- Player screen: http://localhost:3000/play
- Health check: http://localhost:4000/health

Each screen should show `Server: connected` and a socket id. The server sends `server:hello` on connect. The client may send `client:ping` and receive `{ ok: true, at }` as an acknowledgement. Those two events are the communication check. They are not game actions.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run format:check
```

Tests use Node's built-in test runner through `tsx`.
