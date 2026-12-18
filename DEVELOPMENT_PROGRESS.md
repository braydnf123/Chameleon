# Chameleon development progress

Status: Phase 8 prepared. Not production-ready. No live URL.
Last updated: 2026-12-16.

Original files are the source of the game and must not be overwritten or deleted without approval:

- `readme.txt`
- `player_class.py`
- `chameleon.py`
- `chameleon.html`

## Completed

- Inventoried the repository. No CSS, image, or JavaScript files exist outside `chameleon.html`.
- Mapped the round flow implemented in `chameleon.py` and `chameleon.html`.
- Recorded conflicts between `readme.txt` and the implemented game.
- Proposed a Jackbox-style host/player split that keeps the implemented rules.
- Locked scoring, timers, player count, and simultaneous writing with the project owner.
- Phase 1: npm workspaces, Next.js host and player routes, Express plus Socket.IO, env examples, ESLint, Prettier, and Node's test runner. No game rules.
- Phase 2: host and player screens ported from `chameleon.html` with sample data. Buttons only change the local screen.

## Phase 1

Built:

- `apps/web` — Next.js 16. `/` is the host screen. `/play` is the player screen. Both open a Socket.IO connection and show `Server: connected`.
- `apps/server` — Express on port 4000. `GET /health` returns `{ ok: true }`. A socket gets `server:hello` and can ack `client:ping`.
- `packages/game` — empty rules package. `RULES_STATUS` is `"pending"` until Phase 5.
- Root scripts: `dev:web`, `dev:server`, `test`, `lint`, `typecheck`, `format`.
- Env examples: `apps/server/.env.example`, `apps/web/.env.example`. Local copies are gitignored.

Verified on 2026-12-16:

- `npm test`: 4 server tests and 1 game test passed.
- `npm run typecheck` and `npm run lint` passed.
- `GET http://localhost:4000/health` returned `{ ok: true }`.
- Browser: host and player screens each connected and showed a socket id.

Decisions:

- One npm workspace. Shared TypeScript, ESLint, and Prettier live at the root. The Next.js app keeps the module settings `create-next-app` generated.
- Tests use `node:test` through `tsx`. No Jest or Vitest.
- Live rooms stay in memory later. PostgreSQL is still Phase 3. Redis is still deferred.
- `next.config.ts` turns off Next's generated agent-rules file.

## Locked rules (2026-12-15)

- Scoring matches `chameleon.py` and the HTML rules modal. A correct jury guess gives each juror 500 points. A miss gives the target and the chameleon 1000 points each. `readme.txt` (100 / 300 / 1000) is retired.
- The game ends when at least one player reaches 3000. If several cross 3000 in the same round, the highest score wins. A tie at that score is a shared win.
- Jury only writes questions and votes. The target and chameleon do not vote.
- Player count is 3 to 8. Names stay unique, max 14 characters. Questions max 140. Responses max 200.
- Question writing is simultaneous. Response writing is simultaneous. A player cannot see another player's text until the server locks that step.
- Server timers: 60 seconds for questions, 120 seconds for responses, 60 seconds for discussion.

Assumed until you say otherwise. The prototype never specified these edges:

- When the question clock ends, only non-empty submissions are on the ballot. If nobody submitted, the round scores 0 and moves on.
- When the response clock ends, a missing answer is stored as a blank and still enters the shuffled pair.
- Question ties still pick the earliest question. Response ties still pick at random.
- The host may end discussion early. When the discussion clock hits zero, the server opens jury voting on its own.
- The chameleon illustration is still missing. Phase 2 uses a placeholder until the Canva asset is exported.

## Architectural decisions

- The server is the only authority for roles, votes, timers, scores, and phase changes. Clients do not decide outcomes.
- Live rooms stay in server memory. PostgreSQL stores durable game records and enough state to recover a room after a process restart. Redis waits until more than one Socket.IO process is required.
- Do not port `numpy` or `pandas`. They are imported in `chameleon.py` and never used.
- Do not copy the Canva runtime from `chameleon.html` (font bootstrap, `/_sdk/*` scripts). Port the screen layout and CSS custom properties in Phase 2.

## Known issues in the current prototype

- `readme.txt` does not match the scoring, win total, or timers in `chameleon.py` and `chameleon.html`.
- The HTML role screen flips every card, including the chameleon, on the shared display. `showRole()` would hide a role behind a tap, but nothing calls it.
- The discussion clock is cosmetic. `START VOTING` is enabled immediately.
- Identical response strings are compared by text. The HTML branch that handles equal text marks index 0 as the chameleon after the shuffle, so the guess can be scored against the wrong card.
- Python tie-winner printing runs inside the name-building loop, so it prints partial name lists.
- Python accepts non-numeric votes and out-of-range indexes by crashing. Duplicate names are allowed. The HTML blocks empty and duplicate names and caps names at 14 characters, questions at 140, and responses at 200.
- Back controls in the HTML can leave a round and return home without clearing round state.
- `chameleon.html` references `_assets/MAHd1Oh2CB4/1`. That file is not in the project.

## Phase 2

- `/` is the TV: room code `LIME`, ready players, question, shuffled answers, a static `1:00`, then the leaderboard. The Chameleon's name appears only on the results screen.
- `/play` is the phone: join, private role card, question, question vote, the Chameleon answer layout, response vote, scores.
- Visual system matches the prototype: grape, lime, cream, Pixelify Sans, Luckiest Guy, Nunito. The missing Canva image is an SVG stand-in.
- Sample content is in `apps/web/lib/sample.ts`. Nothing on these screens is saved or scored.

Checked in the browser: host question, discuss, and results; player join stays disabled until a 4-letter code and a name; role card, both votes, rules modal, and no horizontal overflow at phone width. `npm run lint -w @chameleon/web` passed.

## Phase 3

- Postgres schema in `apps/server/migrations/001_rooms.sql`. Documented in `apps/server/SCHEMA.md`. `npm run migrate -w @chameleon/server` applies it.
- `POST /rooms` creates a lobby, a host session, and one pending `games` row. `POST /rooms/:code/players` joins a player. `GET /rooms/:code` lists names. `GET /sessions/current` reads a bearer token.
- Names are 1–14 characters, unique per room ignoring case. Rooms stop at 8 players. Room codes are 4 letters with no I or O. Tokens are stored as SHA-256 hashes.
- Errors return `{ error }` with a single handler. Requests are logged without tokens. Rounds, roles, votes, and scores are not implemented.
- Server tests: 11 passed, including migration, code collision, join, duplicate name, full room, bad JSON, and sessions. They use embedded Postgres (PGlite) and the same SQL files. Booting the server still needs a real `DATABASE_URL`.

## Phase 4

- HTTP still creates the room and joins a player. The socket only binds that session with `session:bind`. The server rejects a bad token, a closed room, a player closing the room, and a host leaving.
- `room:players` is the live list: name plus connected. Join, leave, disconnect, and reconnect all publish it. `room:close` is host-only and emits `room:closed`.
- A dropped player stays in the room for 20 seconds (`RECONNECT_GRACE_MS`), then the server removes them. A lobby with no sockets closes after 15 minutes (`ROOM_TTL_MS`).
- The host screen shows the real code and who is connected. The phone joins with a code and name, leaves, and returns to the form when the host closes the room. No round screens.

Verified on 2026-12-16:

- Server tests: 14 passed, including two players joining one room, reconnect, leave, grace removal, a bad token, and empty-room expiry. Game package test: 1 passed. Typecheck and lint passed for server and web.
- Browser, two tabs plus a second socket client: host `ZSDP` showed Cam and Ada, Ada's leave removed only Ada, and END ROOM sent both the host and Ada "room closed." Phone width did not overflow.

Decisions:

- The server owns membership. Clients cannot add themselves by socket event alone.
- `DATABASE_URL=memory` runs the API on embedded Postgres for local play. A `postgres://` URL is unchanged.
- Round, role, vote, and score logic stays out of this phase.

## Phase 5

`chameleon.py` is one script. `packages/game` is the same round, with no HTTP or React. `PYTHON_MAP` in `packages/game/src/index.ts` names each block.

- Roles: random target, then a different chameleon. Jury stays in seating order.
- Questions: jury only, 1–140 characters, hidden until voting opens. A tie keeps the earliest question. The 60s clock drops missing questions. No questions scores 0 and the round moves on.
- Responses: target and chameleon only, at most 200 characters, hidden from each other until both are locked. A missing answer is blank and still shuffled. 120 seconds.
- Discussion: 60 seconds, and the host can end it early. That opens the jury vote.
- Votes: one each, jury only, in-range indexes only. An even split picks a random response. Matching text counts as a correct guess, including when both answers are the same string.
- Score: jurors +500 on a hit, target and chameleon +1000 on a miss. First to 3000. The higher score wins if several cross together. A tie at that score is a shared win. Between rounds the host continues or quits.

Verified on 2026-12-16: 18 game tests passed. Typecheck and lint passed. The server and the screens do not call this engine yet.

Not ported: `numpy`, `pandas`, terminal printing, and the Python bug that prints a shared win once per tied name. Out-of-range votes are rejected instead of wrapping like a Python negative index.

## Phase 6

The host and the phones play the engine over the sockets in `apps/server/EVENTS.md`. HTTP still creates the room. `game:start` needs 3 to 8 connected players. Each action is acked, and the server emits `game:view` separately to the host and to each player.

- The host sees the code, the clock, the public question, shuffled unlabeled answers, the scoreboard, and the chameleon only after the round.
- A phone sees its own role. The jury writes and votes. The target and chameleon answer without seeing each other. A dropped socket shows LINKING and binds again on reconnect.
- Leaving is refused while a game is in progress. The host can end discussion, continue, quit, or close the room.

Verified on 2026-12-16: 16 server tests passed, including a three-player round, hidden answers, a missed guess, the question clock, and quit. Typecheck and lint passed. In the browser, room `QVNZ` played Ada, Ben, and Cam through a wrong jury guess (Ben and Cam at 1000) and into round 2. The host did not show the chameleon until the scoreboard. The phone did not overflow at 390px.

## Phase 7

Three defects were fixed and covered by `apps/server/src/realtime/hardening.test.ts`.

- A player who dropped during a match was deleted after the reconnect grace, so a vote could wait forever. The sweep now leaves them in place until the game ends. Lobby grace is unchanged.
- A refresh of the host created a new room, and a refresh of a phone returned to the join form. The tab keeps the token in `sessionStorage` and binds it again. A dead session clears that token.
- The live match lived only in memory. `games.state` is written after each accepted action and loaded on boot. A payload that is not a match is skipped and logged. Closing the room clears it.

Also checked, with regression tests: simultaneous jury questions stay in seat order; a forged player name is ignored; the wrong role, a duplicate, a non-string question, and an out-of-range vote are rejected; an expired response clock stores blanks once; the host can drop and rebind without seeing the chameleon; a closed room rejects the old token; room lookup does not return a token; short, lowercase, and unknown codes fail; eight players submitting together finished in under 3 seconds; more than 20 game events in a second from one socket are rejected.

Verified on 2026-12-16: 24 server tests passed, including the 8 hardening tests. Typecheck and lint passed. In the browser, a host reload stayed on room `CSEF`, and Ada's phone reload stayed in that room.

## Testing report

This is not production-ready.

Fixed and verified: mid-game disconnect, host rebind, tab recovery, match restore, unauthorized and malformed actions, duplicate submits, expired response timer, invalid room codes, token hiding, an 8-player room, and a per-socket burst limit.

Still blocking a real deployment:

- One Node process owns the sockets. A second server would not share the live room. Redis was deferred on purpose.
- `DATABASE_URL=memory` is the local default. A restart of that process keeps the match only for that process lifetime, because the embedded database dies with it. A `postgres://` database keeps `games.state`.
- Tokens live in `sessionStorage`. A new tab or a cleared browser must join again. They are not in `localStorage`.
- A corrupt `games.state` is dropped. That room returns to the lobby with its players still seated, and the round is gone.
- The 8-player check is one room on one machine. It is not a load test.
- There is no account system. Anyone with a token can bind it. Tokens are random and only their hashes are stored.
- Closed room rows stay in the database so a code is not issued twice. Nothing deletes old rooms.

## Phase 8

The production shape is one HTTPS origin, one Node process, and PostgreSQL. `Dockerfile` and `deploy/start.sh` run the API, Next.js, and a proxy. The proxy forwards `/health`, `/rooms`, `/sessions`, and `/socket.io` (including the WebSocket upgrade) to the API. `fly.toml` keeps one machine up and forces HTTPS. `render.yaml` attaches a Postgres instance and injects `DATABASE_URL`. Neither file contains a secret.

Boot changes: Postgres runs the SQL migrations on startup, remote databases use TLS, the process listens on `0.0.0.0`, and `/health` returns 503 when the database cannot be queried. The API bundle is `apps/server/dist/server.js`. Logs stay JSON on stdout and do not include tokens or the database URL. `deploy/backup.sh` writes a `pg_dump` without printing the URL.

Verified on 2026-12-16: 26 server tests passed. Typecheck and lint passed. The production bundle booted with `DATABASE_URL=memory`, applied both migrations, and `POST /rooms` returned 201. That was a local process, not a public host.

## Deployment report

There is no live URL. This is not production-ready.

No Fly, Render, Railway, or Vercel login exists on this machine, and Docker is not available to publish an image. A public game needs `fly auth login` (or a Render Blueprint) and a Postgres instance, then the steps in `DEPLOYMENT.md`. After that, `/health` must return `{"ok":true}` and a full round must be played from a host and at least two phones on the public `https` URL.

What is ready:

- One origin for the host, the phones, and secure WebSockets.
- Persistent Postgres, migrations on boot, TLS to the database, and a backup command.
- CORS locked to `CLIENT_ORIGIN`.
- JSON logs and a database health check.
- Secrets stay in the host's environment. `.env` files are gitignored.

What is still not verified on a public host: room creation through a finished round, simultaneous phones, disconnect and reconnect, and a restart that restores `games.state`.

Known limits that remain after deploy: one API process, no accounts, tokens only in the browser tab, a corrupt saved match is dropped, and closed rooms are kept so codes are not reused.

## Next recommended task

Sign in to Fly or Render and run the deploy in `DEPLOYMENT.md`. Do not call the project production-ready until a public round has been played.
