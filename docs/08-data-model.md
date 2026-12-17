# 08 — Data Model

Primary store: **PostgreSQL 16** (via Prisma). Ephemeral and real-time state: **Redis 7**. Files: **S3-compatible** (local filesystem driver in dev, Cloudflare R2 free tier in prod).

## 1. Entity-relationship overview

```mermaid
erDiagram
  USER ||--o{ SESSION : has
  USER ||--o{ FRIENDSHIP : "requests/accepts"
  USER ||--o{ ROOM_MEMBER : joins
  ROOM ||--o{ ROOM_MEMBER : has
  ROOM ||--o{ MESSAGE : contains
  MESSAGE ||--o{ MESSAGE_REACTION : has
  MESSAGE ||--o{ ATTACHMENT : has
  ROOM ||--o{ WATCH_SESSION : hosts
  WATCH_SESSION }o--|| TITLE : "plays (optional)"
  USER ||--o{ WATCHLIST : owns
  ROOM ||--o| WATCHLIST : "shared list"
  WATCHLIST ||--o{ WATCHLIST_ITEM : contains
  WATCHLIST_ITEM }o--|| TITLE : references
  WATCHLIST_ITEM ||--o{ ITEM_VOTE : has
  ROOM ||--o{ PARTY : schedules
  PARTY ||--o{ RSVP : has
  ROOM ||--o{ GAME_SESSION : runs
  USER ||--o{ STREAM_DESTINATION : saves
  USER ||--o{ REPORT : files
```

## 2. Tables

### users

| column                             | type               | notes                                        |
| ---------------------------------- | ------------------ | -------------------------------------------- |
| id                                 | uuid (v7) PK       |                                              |
| username                           | citext unique      | 3–20 chars, `[a-z0-9_]`                      |
| display_name                       | text               |                                              |
| email                              | citext unique null | null for guests                              |
| avatar_url                         | text null          |                                              |
| is_guest                           | bool               | guests expire after 24 h unless converted    |
| region                             | text               | ISO country, for catalogs and data residency |
| platforms                          | text[]             | self-declared services `{'netflix','prime'}` |
| settings                           | jsonb              | audio prefs, ducking, theme, notifications   |
| created_at, updated_at, deleted_at | timestamptz        | soft delete → hard delete after 30 d         |

### auth_identities, sessions

`auth_identities(id, user_id, provider, provider_sub, unique(provider, provider_sub))`
`sessions(id, user_id, refresh_hash, user_agent, ip_hash, expires_at, revoked_at)`

### friendships

`(id, requester_id, addressee_id, status: pending|accepted|blocked, created_at)`, unique on the pair with `least()/greatest()`.

### rooms

| column                                  | type                       | notes                                                           |
| --------------------------------------- | -------------------------- | --------------------------------------------------------------- |
| id                                      | uuid PK                    | also the LiveKit room name                                      |
| slug                                    | text unique                | `abc-defg-hij`                                                  |
| name                                    | text                       |                                                                 |
| owner_id                                | uuid FK                    |                                                                 |
| type                                    | enum `instant\|persistent` | instant rooms auto-archive 2 h after empty                      |
| access                                  | enum `link\|invite\|knock` |                                                                 |
| locked                                  | bool                       |                                                                 |
| settings                                | jsonb                      | permissions matrix, slow mode, pause-on-buffer, ducking default |
| created_at, last_active_at, archived_at |                            |                                                                 |

### room_members

`(room_id, user_id, role: host|cohost|member|guest, joined_at, muted_until, banned)` PK `(room_id, user_id)`.

### messages (partitioned by month)

> As built (step 3.1): a plain table with `(room_id, id desc)` and unique `(room_id, client_id)` indexes, plus `room_read_states(room_id, user_id, last_read_id)`. Monthly partitioning is added when volume needs it: the unique key must then include the partition key.

| column                | type                                  | notes                                         |
| --------------------- | ------------------------------------- | --------------------------------------------- |
| id                    | uuid v7                               | sortable, also the cursor                     |
| room_id               | uuid                                  | partition-local index `(room_id, id desc)`    |
| author_id             | uuid                                  |                                               |
| client_id             | text                                  | idempotency, unique `(room_id, client_id)`    |
| kind                  | enum `text\|system\|poll\|gif\|voice` |                                               |
| body                  | text                                  | ≤ 4 000 chars                                 |
| reply_to              | uuid null                             |                                               |
| thread_root           | uuid null                             |                                               |
| spoiler               | bool                                  |                                               |
| media_ts              | numeric null                          | playback position when sent (timestamp links) |
| media_id              | text null                             |                                               |
| edited_at, deleted_at |                                       |                                               |

`message_reactions(message_id, user_id, emoji, PK all three)`
`attachments(id, message_id, s3_key, mime, bytes, width, height, moderation_status)`
`polls(id, message_id, question, options jsonb, closes_at)` · `poll_votes(poll_id, user_id, option_idx)`

### titles (catalog cache)

`(id, source: tmdb|youtube|url, external_id, type: movie|series|episode|video, name, year, poster_url, runtime, genres text[], metadata jsonb, availability jsonb /* {IN: [netflix, prime]} */, refreshed_at)`

### watchlists / items / votes

`watchlists(id, owner_id null, room_id null, name, visibility: private|friends|room, created_at)` (check: exactly one of owner_id/room_id)
`watchlist_items(id, watchlist_id, title_id null, url null, added_by, status: want|watching|watched|dropped, progress jsonb /* {season, episode, position} */, rating smallint null, note, position float /* fractional ordering */, added_at, watched_at)`
`item_votes(item_id, user_id, value smallint ±1)`

### watch_sessions (history)

`(id, room_id, title_id null, media_id, mode: sync|embed|direct|screen|file|cloud, started_at, ended_at, participant_ids uuid[], peak_viewers)`

### parties (scheduled)

`(id, room_id, title_id null, starts_at, created_by, reminder_state)` · `rsvps(party_id, user_id, status)`

### game_sessions

`(id, room_id, game_type, state jsonb /* public final state */, players uuid[], winner_id null, started_at, ended_at)`. Live state stays in Redis; only results and audit are persisted.

### stream_destinations

`(id, user_id, platform: twitch|youtube|kick|custom, rtmp_url, stream_key_enc bytea /* AES-256-GCM, key from KMS/env */, label, created_at)`

### reports, audit_log

`reports(id, reporter_id, target_type, target_id, reason, details, status, created_at)`
`audit_log(id, actor_id, room_id, action, data jsonb, at)`: host actions, role changes, bans.

## 3. Redis keyspace

| Key                  | Type      | TTL              | Purpose                             |
| -------------------- | --------- | ---------------- | ----------------------------------- |
| `room:{id}:owner`    | string    | 10 s lease       | actor ownership lock                |
| `room:{id}:state`    | hash/json | 24 h after empty | snapshot                            |
| `room:{id}:events`   | stream    | MAXLEN 500       | resume/replay                       |
| `room:{id}:presence` | hash      | –                | userId → {node, status, lastSeen}   |
| `room:{id}:typing`   | zset      | 5 s              | typing indicators                   |
| `ws:ticket:{t}`      | string    | 60 s             | single-use WS auth                  |
| `rl:{scope}:{key}`   | string    | window           | rate limiting                       |
| `game:{id}`          | json      | 6 h              | live game state incl. private hands |
| `user:{id}:online`   | string    | 60 s heartbeat   | friend presence                     |

## 4. Retention & privacy

| Data                 | Retention                                                          |
| -------------------- | ------------------------------------------------------------------ |
| Instant-room chat    | 7 days after room archive, then deleted                            |
| Persistent-room chat | Until deleted by user/room; deleted messages purged after 30 d     |
| Guest accounts       | 24 h, unless converted                                             |
| Call media           | **Never stored** (SFU forwards only); call recording is opt-in, P2 |
| Quality telemetry    | 30 d raw, 13 months aggregated                                     |
| Audit log            | 1 year                                                             |

Account deletion cascades: profile → anonymize authored messages ("Deleted user") → delete watchlists, sessions, destinations within 30 days (GDPR Art. 17 / DPDP §12).

## 5. Indexes (non-PK, key ones)

- `messages (room_id, id DESC)` per partition; `messages (thread_root, id)` partial where thread_root not null
- `watchlist_items (watchlist_id, position)`; `(title_id)`
- `rooms (owner_id, last_active_at DESC)`
- `titles (source, external_id) UNIQUE`; trigram GIN on `name` (fallback search)
- `parties (starts_at)` partial where `reminder_state <> 'done'`
