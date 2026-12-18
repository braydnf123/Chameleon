# Room and game events

HTTP creates a room and a player. Sockets only bind a token that HTTP already issued. The server applies `packages/game` and sends each socket its own view.

## HTTP

| Method | Path | Who | Result |
| --- | --- | --- | --- |
| `POST` | `/rooms` | host screen | `{ code, hostToken }` |
| `POST` | `/rooms/:code/players` | phone | `{ name, sessionToken }` |
| `GET` | `/rooms/:code` | anyone | `{ code, status, players }` |
| `GET` | `/sessions/current` | bearer token | host or player session |

## Socket, client to server

Every call can ack `{ ok: true }` or `{ ok: false, error }`. The server fills in the player name from the bound session. A client cannot act as someone else.

| Event | Who | Body | Engine action |
| --- | --- | --- | --- |
| `session:bind` | host or player | `{ token }` | join `room:{code}` |
| `room:leave` | player | none | delete the player, unless a game is in progress |
| `room:close` | host | none | close the room and drop the game |
| `game:start` | host | none | `startGame` with the connected roster, 3 to 8 |
| `game:question` | jury | `{ text }` | `submitQuestion` |
| `game:question-vote` | jury | `{ index }` | `voteQuestion` (0-based) |
| `game:response` | target or chameleon | `{ text }` | `submitResponse` |
| `game:response-vote` | jury | `{ index }` | `voteResponse` (0 or 1) |
| `game:end-discussion` | host | none | `endDiscussion` |
| `game:continue` | host | none | `continue` |
| `game:quit` | host | none | `quit` |

`client:ping` still acks `{ ok: true, at }`. Any other body is rejected by the game engine.

## Socket, server to client

| Event | Payload |
| --- | --- |
| `server:hello` | `{ socketId }` |
| `room:state` | `{ code, role, name, hostConnected, players }` to the socket that bound |
| `room:players` | `{ hostConnected, players: [{ name, connected }] }` to the room |
| `room:closed` | `{ code }` |
| `game:view` | Host receives the public board. A player in the match receives that board plus `role`, `you`, `yourQuestion`, `yourResponse`, and `yourVote`. `null` means no game. `{ spectator: true }` means a game is running and this player is not in it. |

The board hides the chameleon until the scoreboard. Question text is hidden until the vote. Response text is hidden until discussion, and even then the cards are shuffled and unlabeled. The clock is `deadline` (epoch ms) or `null`. The phone and the TV render that same deadline. The server advances the phase when the deadline passes, or sooner when every required player has submitted.

A reconnect sends `session:bind` again. The server replaces the old socket and emits the current `game:view`. During a match the server keeps a disconnected player past the reconnect grace, so a vote cannot stall because their row was deleted. More than 20 game events from one socket in a second are rejected with "Slow down."

The host and player pages keep the token in `sessionStorage` for that tab. A reload binds the same session. A full restart loads `games.state` for lobby rooms and continues the match. The next shuffle uses a new random source; deadlines stay the absolute times already stored.
