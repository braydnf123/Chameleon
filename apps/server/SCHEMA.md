# Database schema

PostgreSQL. Apply with `npm run migrate -w @chameleon/server`. The runner records filenames in `schema_migrations`.

The live match is stored in `games.state`. `games.status` stays `pending`.

## rooms

A lobby. `code` is four letters from `ABCDEFGHJKLMNPQRSTUVWXYZ` (no I or O). `status` is `lobby` or `closed`.

## players

Someone in a room. `name` is the display name, 1–14 characters. `name_key` is the trimmed lowercase name and is unique inside the room. A room holds at most 8 players. That limit is enforced in the server, not by a database check.

## sessions

An opaque token for a host or a player. The database stores `token_hash` (SHA-256), never the token itself. A host session has no `player_id`. A player session points at one player. The raw token is returned once, at creation.

## games

One row per room, created with the room. `state` is the live match as JSON, written after every accepted action. A restart loads lobby rows that have `state`. `status` stays `pending`.
