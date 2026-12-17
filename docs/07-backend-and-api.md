# 07 — Backend & API Design

## 1. Service layout: modular monolith first

For v1 we ship **one deployable backend** (`services/api`) with strict internal modules, plus LiveKit and a worker process. Modules talk through interfaces and an in-process event bus, so any module can later be split into its own service without rewriting it.

```
services/api/src/
  modules/
    auth/          OIDC, magic link, guest tokens, sessions
    users/         profiles, friends, blocks, settings
    rooms/         CRUD, roles, invites, lobby, LiveKit token minting, webhooks
    realtime/      WS gateway, room actors, presence, fan-out
    sync/          playback authority, clock sync (pure logic in packages/sync-engine)
    chat/          messages, reactions, threads, moderation hooks
    games/         game sessions (rules in packages/games)
    watchlist/     lists, items, progress, votes
    catalog/       title metadata (TMDB), where-to-watch, site registry
    schedule/      watch parties, ICS, reminders
    streaming/     Go-Live: stream keys, egress jobs (doc 17)
    uploads/       signed URLs for avatars/attachments
    notifications/ web push, email, in-app
  common/          config, logging, errors, guards, rate-limit, zod pipes
workers/           BullMQ consumers: reminders, emails, moderation, metadata refresh, cleanup
```

Framework: **NestJS 11 on Fastify**, Prisma ORM, zod for every input (shared from `packages/protocol`), Pino logging, OpenTelemetry.

## 2. Conventions

- REST under `/v1`, JSON, `camelCase`, ISO-8601 UTC timestamps, IDs are **UUIDv7** (time-sortable).
- Auth: `Authorization: Bearer <access JWT>` (15 min, ES256) + rotating refresh token in an `HttpOnly; Secure; SameSite=Lax` cookie.
- Errors follow RFC 9457 Problem Details: `{ type, title, status, detail, code, traceId }`.
- Pagination: cursor-based, `?cursor=…&limit=…` → `{ items, nextCursor }`.
- Idempotency: `Idempotency-Key` header on POSTs that create things (rooms, messages via REST, invites).
- Rate limits (Redis token bucket): auth 10/min/IP, chat 10 msg/10 s/user (slow mode lowers it), room create 20/h/user.

## 3. REST API

### Auth

| Method | Path                                 | Description                                                       |
| ------ | ------------------------------------ | ----------------------------------------------------------------- |
| POST   | `/v1/auth/oauth/{provider}/callback` | Google/Apple/GitHub OIDC login                                    |
| POST   | `/v1/auth/magic-link`                | Send email link                                                   |
| POST   | `/v1/auth/magic-link/verify`         | Exchange token → session                                          |
| POST   | `/v1/auth/guest`                     | `{displayName, roomSlug}` → guest token scoped to one room (24 h) |
| POST   | `/v1/auth/refresh`                   | Rotate refresh → new access                                       |
| POST   | `/v1/auth/logout`                    | Revoke session                                                    |

### Users & friends

| Method      | Path                                            | Description                            |
| ----------- | ----------------------------------------------- | -------------------------------------- |
| GET/PATCH   | `/v1/me`                                        | Profile, settings, connected platforms |
| GET         | `/v1/users/{username}`                          | Public profile                         |
| GET         | `/v1/friends`                                   | List with presence                     |
| POST        | `/v1/friends/requests`                          | Send request                           |
| POST        | `/v1/friends/requests/{id}/accept` · `/decline` |                                        |
| POST/DELETE | `/v1/blocks/{userId}`                           | Block/unblock                          |

### Rooms

| Method           | Path                                              | Description                                                                           |
| ---------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| POST             | `/v1/rooms`                                       | Create `{name, type: instant\|persistent, access: link\|invite\|knock}`               |
| GET              | `/v1/rooms`                                       | My rooms                                                                              |
| GET/PATCH/DELETE | `/v1/rooms/{slug}`                                | Details / settings / delete                                                           |
| POST             | `/v1/rooms/{slug}/join`                           | → `{ livekit: {url, token}, ws: {url, ticket}, snapshot }` or `{ status: 'waiting' }` |
| POST             | `/v1/rooms/{slug}/ticket`                         | → `{url, ticket}`: a fresh realtime ticket for a member who is reconnecting           |
| POST             | `/v1/rooms/{slug}/lobby/{userId}/admit` · `/deny` | Host                                                                                  |
| POST             | `/v1/rooms/{slug}/invites`                        | Invite users or create link                                                           |
| PATCH            | `/v1/rooms/{slug}/members/{userId}`               | Change role                                                                           |
| POST             | `/v1/rooms/{slug}/members/{userId}/kick` · `/ban` |                                                                                       |
| GET              | `/v1/rooms/{slug}/messages?cursor=`               | Chat history                                                                          |
| GET              | `/v1/rooms/{slug}/history`                        | What was watched                                                                      |
| POST             | `/v1/webhooks/livekit`                            | LiveKit events (signature-verified)                                                   |

### Content / catalog

| Method | Path                                        | Description                                                                                                                        |
| ------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/v1/sources/resolve?url=`                  | What a pasted link is: `youtube` (title, thumbnail), `direct` (mp4/webm/HLS), `sync` (a streaming title for the extension), or 400 |
| GET    | `/v1/sources/sites`                         | Public. Extension adapters and the kill switch (`EXTENSION_DISABLED_SITES`)                                                        |
| GET    | `/v1/catalog/search?q=&page=`               | Movies and series (TMDB, cached 1 h)                                                                                               |
| GET    | `/v1/catalog/lists/{kind}?type=&region=`    | `trending`, `popular`, `top_rated`, `now_playing`, `upcoming`, `on_air` (cached 1 h)                                               |
| GET    | `/v1/catalog/titles/{key}?region=`          | `key` = `movie-603` / `tv-1399`. Detail, cast, trailer, ratings (IMDb, RT, Metacritic, TMDB) and where to watch in `region`        |
| GET    | `/v1/discover/home?region=`                 | Hero carousel and themed rows (trending, streaming near you, local hits, top rated); failing rows are dropped                      |
| GET    | `/v1/discover/browse?genre=&type=&sort=`    | Genre browse; `sort` = `popular`, `rated`, `new`                                                                                   |
| GET    | `/v1/discover/pick?mood=&type=&maxRuntime=` | "Pick for tonight": three well-rated titles for a mood (`laugh`, `thrill`, `feel`, `wonder`, `action`, `scare`, `family`, `learn`) |

Title rows are cached in Postgres and refreshed from TMDB after 24 h (a stale row is served if TMDB is down). Ratings: IMDb from the daily dataset (one nightly run across instances, KV-locked), Rotten Tomatoes and Metacritic from OMDb (first view waits up to 2.5 s, then weekly, capped at 950 calls a day).

### Watchlist (doc 11)

| Method           | Path                                      | Description                                                                      |
| ---------------- | ----------------------------------------- | -------------------------------------------------------------------------------- |
| GET/POST         | `/v1/watchlists`                          | My lists (the default "My list" is created on first use) / create (max 20)       |
| GET              | `/v1/watchlists/default`                  | The default list with items                                                      |
| GET              | `/v1/watchlists/holding?title=`           | `{ holding: [{ listId, itemId }] }` for the Save menu                            |
| GET/PATCH/DELETE | `/v1/watchlists/{id}`                     | With items / rename / delete (not the default or a room list)                    |
| POST             | `/v1/watchlists/{id}/items`               | Add `{ titleKey }`, `{ url, label? }` or `{ mediaId, url?, label? }`; idempotent |
| PATCH/DELETE     | `/v1/watchlists/{id}/items/{itemId}`      | `status`, `rating` (1–5), `note`, `progress`, `afterId` (reorder)                |
| PUT              | `/v1/watchlists/{id}/items/{itemId}/vote` | `{ value: -1 \| 0 \| 1 }` (room lists only)                                      |
| GET              | `/v1/rooms/{slug}/watchlist`              | The room's shared "Up next" list (members only)                                  |

Room list changes are announced on the socket as `watchlist.changed { watchlistId }` (not sequenced). When a room stops or switches media, the matching item records its progress and moves to "watching".

### Recommendations (doc 19 §3)

| Method | Path                               | Description                                                                                            |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| GET    | `/v1/discover/for-you?region=`     | 20 personal picks, each with a `reason` (`because`, `friends`, `acclaimed`, `match`, `new`, `popular`) |
| GET    | `/v1/rooms/{slug}/recommendations` | Group picks for members present (mean taste + least-misery guard)                                      |
| GET    | `/v1/feedback?title=`              | My signals on a title                                                                                  |
| PUT    | `/v1/feedback`                     | `{ titleKey, signal: up \| down \| not_interested \| trailer_view \| click, on? }`                     |
| DELETE | `/v1/feedback`                     | Reset my taste profile                                                                                 |

Taste comes from feedback, the user's own lists (saved, watched, rated) and votes on room lists. Titles are embedded locally with all-MiniLM-L6-v2 (transformers.js, `RECS_EMBEDDER=minilm`, model cached in `RECS_MODEL_DIR`; falls back to a hashing embedder if the model can't load) and the vectors are cached in `title_embeddings`. Candidates are TMDB "more like" for the strongest likes plus trending and top-rated titles, ranked with the §3.4 formula (collaborative filtering = 0 for now) and diversified with MMR (λ = 0.7). Rows are cached 10 minutes per user; any feedback invalidates them.

### Schedule

| Method           | Path                       | Description                                                                          |
| ---------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| POST             | `/v1/parties`              | Schedule `{ roomSlug, name, startsAt, durationMin?, note?, titleKey? }` (not guests) |
| GET              | `/v1/parties?from&to`      | Upcoming in my rooms (default: next 60 days)                                         |
| GET              | `/v1/rooms/{slug}/parties` | Upcoming in one room                                                                 |
| GET/PATCH/DELETE | `/v1/parties/{id}`         | Detail / edit (organizer or room hosts) / cancel                                     |
| PUT              | `/v1/parties/{id}/rsvp`    | `going`, `maybe` or `no`                                                             |
| GET              | `/v1/parties/{id}/ics`     | Calendar file                                                                        |

Reminder emails go to people going or maybe a day before (for parties made more than an hour earlier) and 15 minutes before. A once-a-minute sweep runs on whichever instance takes the KV lock; a per-party compare-and-set makes each reminder go out once. Moving the start time re-arms the reminders.

### Streaming (doc 17)

| Method          | Path                      | Description                                     |
| --------------- | ------------------------- | ----------------------------------------------- |
| GET/POST/DELETE | `/v1/stream/destinations` | Saved RTMP destinations (key encrypted at rest) |
| POST            | `/v1/rooms/{slug}/live`   | Start egress `{destinationIds, layout}`         |
| DELETE          | `/v1/rooms/{slug}/live`   | Stop                                            |

### Uploads

| POST | `/v1/uploads` | → presigned PUT URL (avatar, attachment), size/type limited |
| ---- | ------------- | ----------------------------------------------------------- |

## 4. Realtime protocol (WebSocket)

Endpoint: `wss://rt.watchalong.app/v1?ticket=…` (ticket is single-use, 60 s, from `/join`; a reconnect takes a new one from `POST /v1/rooms/{slug}/ticket`).

Envelope:

```ts
type Envelope<T> = {
  t: string; // event type, e.g. "chat.send"
  id?: string; // client msg id (for ack/dedupe)
  seq?: number; // server sequence per room (monotonic)
  ts?: number; // server time
  d: T; // payload (zod-validated)
};
```

Server **acks** every client command: `{t:'ack', id, ok, error?}`. Every connection starts with a `room.snapshot` carrying the room's current `seq`. On reconnect the client applies it and, if it missed events, sends `resume {lastSeq}`; the server replays from the Redis Stream (last 500 events / 10 min) or sends a fresh snapshot. The client also sends `resume` when a gap in `seq` does not fill within a second.

Web client (`apps/web/src/realtime`): `RealtimeClient` reconnects with capped, jittered exponential backoff (0.5 s → 15 s, immediately on `online`), never after close code 4003 (removed) or a 401/403/404 from the ticket endpoint; delivers sequenced events exactly once and in order; resolves commands on their ack; keeps up to 30 commands for 30 s while offline and re-sends unacked commands with the same id after a reconnect (at-least-once); and treats 15 s of silence as a dead connection (pings every 5 s double as clock-sync samples). Events feed the Zustand room and sync stores through one dispatcher whose handlers are idempotent.

### Client → Server

| Event                                                    | Payload                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| `clock.ping`                                             | `{t0}`                                                            |
| `presence.update`                                        | `{status: active\|away, inPiP}`                                   |
| `sync.cmd`                                               | `{op: play\|pause\|seek\|rate\|load, position?, rate?, mediaId?}` |
| `sync.report`                                            | `{position, buffering, rate, mediaId, adPlaying}` (every 1–2 s)   |
| `chat.send`                                              | `{clientId, text, replyTo?, spoiler?, attachments?, mediaTs?}`    |
| `chat.edit` / `chat.delete`                              | `{messageId, text?}`                                              |
| `chat.react`                                             | `{messageId, emoji, on}`                                          |
| `chat.typing`                                            | `{}` (throttled 3 s)                                              |
| `reaction.burst`                                         | `{emoji, mediaTs}` (on-video reactions)                           |
| `hand.raise` / `hand.lower`                              | `{}`                                                              |
| `game.create` / `game.join` / `game.move` / `game.leave` | `{gameType, …}` / `{gameId, move}`                                |
| `queue.add` / `queue.vote` / `queue.remove`              |                                                                   |
| `cb.control.request` / `cb.control.release`              | cloud browser control                                             |
| `host.*`                                                 | `muteAll`, `lock`, `setPermissions`, `endForAll`                  |

### Server → Client

| Event                                                                               | Payload                                                 |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `room.snapshot`                                                                     | full room state, `seq`, `lobbyPending`                  |
| `clock.pong`                                                                        | `{t0, ts}`                                              |
| `presence.join` / `presence.leave` / `presence.update`                              |                                                         |
| `sync.state`                                                                        | `PlaybackState` (doc 05 §6.2)                           |
| `sync.correct`                                                                      | `{rate, durationMs}` or `{seek}` targeted to one client |
| `sync.members`                                                                      | per-user drift/buffering badges                         |
| `chat.message` / `chat.updated` / `chat.deleted` / `chat.reactions` / `chat.typing` |                                                         |
| `reaction.burst`                                                                    |                                                         |
| `game.state` (public) / `game.private` (to one user: your hand) / `game.event`      |                                                         |
| `room.updated` / `room.roleChanged` / `room.kicked` / `room.ended`                  |                                                         |
| `room.lobby`                                                                        | `{pending}`: moderators then fetch who over REST        |
| `live.status`                                                                       | streaming egress state                                  |
| `error`                                                                             | Problem Details                                         |

All event schemas live in `packages/protocol/src/events.ts` as zod schemas. Clients and server import the same file, and contract tests assert both sides.

## 5. Room actor model

```ts
class RoomActor {
  state: RoomState; // participants, roles, playback, queue, game, settings
  seq = 0;
  handle(cmd: ClientCommand, from: Member): Effect[] {
    authorize(cmd, from, this.state); // permission matrix (doc 12)
    const [next, events] = reduce(this.state, cmd, now()); // PURE function → unit-testable
    this.state = next;
    return events.map((e) => ({ ...e, seq: ++this.seq }));
  }
}
```

- `reduce` is pure (no I/O), so every rule (sync, permissions, games, queue) gets exhaustive unit and property tests.
- The actor runs on a single owner node per room (Redis lock `room:{id}:owner` with 10 s lease and renewal). Commands from other nodes are forwarded via Redis pub/sub.
- Snapshot persisted to Redis after each event; chat persisted to Postgres asynchronously (write-behind queue, acked on durable write).

## 6. LiveKit integration

- Tokens are minted by the `rooms` module with grants per role: guests can't publish screen share unless the host allows it; viewers in large rooms are subscribe-only.
- Track publication permissions are synced when roles change (`UpdateParticipant` server API).
- Webhooks: `participant_joined/left`, `track_published`, `egress_*`. These drive presence truth and analytics.

## 7. Background jobs (BullMQ on Redis)

| Queue        | Jobs                                                                    |
| ------------ | ----------------------------------------------------------------------- |
| `email`      | magic link, invites, reminders                                          |
| `push`       | web push fan-out                                                        |
| `reminders`  | delayed jobs at T-24h, T-15m for parties                                |
| `moderation` | image scan for attachments, report triage                               |
| `catalog`    | refresh title metadata / availability nightly                           |
| `cleanup`    | expire guest users, purge deleted messages after 30 d, close idle rooms |
