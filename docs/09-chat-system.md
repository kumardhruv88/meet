# 09 — Chat System

Goal: chat that feels **instant, never loses a message, and is built for watching**: spoilers, timestamps, on-video reactions.

## 1. Delivery pipeline

```mermaid
sequenceDiagram
  participant A as Sender
  participant GW as WS Gateway
  participant RA as Room Actor
  participant Q as Persist queue
  participant PG as Postgres
  participant B as Others
  A->>A: optimistic render (status: sending, clientId)
  A->>GW: chat.send {clientId, text}
  GW->>RA: validate (zod, length, rate-limit, slow mode, muted?, filter)
  RA->>Q: enqueue persist
  RA-->>B: chat.message (seq N)
  RA-->>A: ack {clientId → messageId, seq N}
  Q->>PG: INSERT … ON CONFLICT (room_id, client_id) DO NOTHING
```

- **As built (step 3.1): persist, then fan out.** The gateway inserts the message (idempotent on `(room_id, client_id)`) and then publishes `chat.message` as a sequenced room event. One indexed insert costs a few milliseconds, and nothing anyone has seen can be lost. A retried send returns the stored row and is published again; clients dedupe on the message id. The queue below is the plan if insert latency ever becomes the bottleneck.
- **Fan-out first, persist right after.** The message reaches viewers in under 100 ms. Persistence is a durable queue (Redis Stream consumer group) with retries. If the write fails permanently, the message is marked `failed` and the sender can retry.
- **Exactly-once display:** clients dedupe on `messageId` and `clientId`. Server inserts are idempotent on `(room_id, client_id)`.
- **Ordering:** the room-level `seq` defines display order. Clients buffer out-of-order events for 300 ms, then request a gap fill.
- **Reconnect:** `resume {lastSeq}` replays missed events. Longer gaps load from REST history (`/messages?cursor=`).
- **Offline queue:** messages typed while disconnected are kept in IndexedDB and flushed on reconnect, keeping their order.

## 2. Features & implementation

| Feature                  | Implementation                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rich text                | Minimal markdown (bold, italic, code, links) parsed client-side with a safe renderer; **no raw HTML**                                                                                                                                                                                                                                                  |
| Mentions                 | `@username` resolved against room members; `@everyone` limited to hosts/co-hosts                                                                                                                                                                                                                                                                       |
| Spoilers                 | `                                                                                                                                                                                                                                                                                                                                                      |     | text |     | `syntax or a toggle. Blurred (CSS`filter: blur`) until tapped; screen readers announce "spoiler, activate to reveal" |
| Timestamp links          | Messages carry `mediaTs` + `mediaId`. Text like `1:02:13` is auto-linked. Clicking it seeks (if you have control) or shows "jump to" for yourself in Sync Mode                                                                                                                                                                                         |
| Reactions on messages    | Toggle emoji; aggregated counts updated with `chat.reactions` events                                                                                                                                                                                                                                                                                   |
| On-video reaction bursts | `reaction.burst` is not persisted as a message. Stored as `(mediaId, mediaTs, emoji)` to render a "reaction heatmap" on the seek bar                                                                                                                                                                                                                   |
| Replies & threads        | `replyTo` shows a quote. Threads open in the side panel; thread replies don't flood the main chat                                                                                                                                                                                                                                                      |
| GIFs & stickers          | Tenor API via backend proxy `GET /v1/rooms/{slug}/gifs` (hides the key, caches 1 h, `contentfilter=medium`). Clients send only a `gifId`; the server looks it up and stores Tenor https URLs only                                                                                                                                                      |
| Attachments              | Images only in v1 (JPEG/PNG/WebP/GIF, ≤ 10 MB, ≤ 4 per message). `POST /v1/rooms/{slug}/attachments` (multipart) re-encodes to WebP with sharp (metadata stripped, ≤ 2048 px, 320 px thumbnail), then `chat.send {attachmentIds}` binds them. Unsent uploads are swept after 24 h; deleting a message deletes its files                                |
| Polls                    | `chat.send {poll}` (2–10 options), `chat.vote {messageId, option \| null}` over WS, live results via `chat.poll`                                                                                                                                                                                                                                       |
| Edit / delete            | Edit window 15 min, "edited" label; delete → tombstone for everyone                                                                                                                                                                                                                                                                                    |
| Typing                   | Throttled 3 s, aggregated ("Priya and 2 others are typing")                                                                                                                                                                                                                                                                                            |
| Read state               | Per-user `last_read_id` per room (UUID v7 ids are time-ordered), so it scales; `PUT /v1/rooms/{slug}/read`, unread count comes with the first history page                                                                                                                                                                                             |
| Search                   | Postgres full-text (`tsvector`) at launch; Meilisearch when needed                                                                                                                                                                                                                                                                                     |
| Chat overlay             | In focus mode, the last 5 messages float over video with transparency, then fade out                                                                                                                                                                                                                                                                   |
| Link previews            | Unfurled after the message is sent (`chat.preview` event): OpenGraph/Twitter/title, https images only, 24 h cache. SSRF guard: http(s) on ports 80/443, no credentials, every resolved address must be public (checked in the socket lookup, so redirects and DNS rebinding are covered), 3 redirects, 2 s, 512 KB. Links in spoilers are not unfurled |

## 3. Moderation

- **Profanity filter**: per-room toggle; open-source wordlists (en, hi, Hinglish) with leetspeak normalization; mask rather than block.
- **Slow mode**: 5/10/30/60 s per user.
- **Mute** (time-boxed), **kick**, **ban**, **delete any message** for hosts and co-hosts.
- **Block** (user-level): hides a blocked user's messages and cam across all rooms.
- **Report** → moderation queue; automatic temporary mute after N reports from distinct users in public rooms.
- **Link safety**: Google Safe Browsing API (free) check before unfurling; suspicious links are shown as plain text.
- **Flood protection**: token bucket (10 msgs / 10 s), duplicate-message suppression, maximum mentions per message.

As built (step 3.4):

- Room settings `slowModeSeconds` (hosts and co-hosts exempt) and `profanityFilter` are enforced by the server; changes are announced with `chat.settings`.
- The profanity filter masks whole words (first letter kept) after normalizing case, leetspeak and stretched letters, so "class" or "Scunthorpe" are never touched. It covers English, Hinglish and Devanagari Hindi.
- Chat mute: `PUT /v1/rooms/{slug}/members/{userId}/chat-mute {minutes | null}` (outranking moderators only), audited, announced with `chat.muted`.
- Reports: `POST …/messages/{id}/report {reason}` (one per person per message), a queue at `GET …/reports` and `DELETE …/reports/{messageId}` for hosts. Reports from 3 different people within an hour mute the author for 10 minutes (never hosts or co-hosts).
- Block uses the existing user-level block; blocked people's messages are hidden in chat.
- The same text again within 30 s is refused, and so are messages with more than 10 mentions. A client message id that belongs to someone else is refused rather than treated as a retry.

## 4. Security

- All rendering is escape-by-default (React), with the markdown renderer allowlisting node types. No `dangerouslySetInnerHTML`.
- Attachments are served from R2's public domain (`STORAGE_PUBLIC_URL`, cookieless) in production, or by the API at `/v1/files/*` in development, with `Content-Disposition: inline` and `X-Content-Type-Options: nosniff`. Every served file is a WebP the server encoded itself, never the uploaded bytes.
- Message bodies are not end-to-end encrypted in v1 (needed for moderation and search). They are encrypted in transit (TLS) and at rest (disk encryption). Optional E2EE DMs are a P2 item using MLS.

## 5. Performance

- Virtualized list; only about 40 DOM rows mounted.
- Batched rendering: incoming messages are coalesced per animation frame.
- Room with 50 users chatting at peak (~20 msg/s) costs under 2 ms of main-thread time per frame (perf test in CI).
