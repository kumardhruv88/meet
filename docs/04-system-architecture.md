# 04 — System Architecture

## 1. Architectural principles

1. **Separate the control plane from the media plane.** Signaling, sync, chat and games go over our WebSocket gateway. Audio and video go over WebRTC through the SFU. A slow chat burst can never stall media, and a media spike can never delay a "pause".
2. **Server-authoritative state** for anything shared (playback, games, permissions). Clients predict locally and the server decides.
3. **Stateless services, stateful edges.** API pods are stateless. Room state lives in Redis, keyed by room, with one "room owner" shard per room.
4. **Regional media, global identity.** SFU nodes run in many regions close to users; accounts, watchlists and history live in the home region.
5. **Build on proven OSS** (LiveKit, coturn, Postgres, Redis). Build ourselves only where we differentiate: sync engine, content router, cinema-audio pipeline, social layer.

## 2. High-level diagram

```mermaid
flowchart LR
  subgraph Clients
    W[Web App<br/>Next.js]
    E[Browser Extension<br/>Sync adapters]
    DA[Desktop App<br/>Tauri]
    M[Mobile<br/>React Native]
  end

  subgraph Edge
    CF[Cloudflare<br/>DNS / WAF / CDN]
    LB[Regional L4/L7 LB]
  end

  subgraph Control Plane
    API[API Service<br/>NestJS REST]
    RT[Realtime Gateway<br/>WebSocket: chat, sync, presence, games]
    AUTH[Auth Service<br/>OIDC, JWT, guest tokens]
    SYNC[Sync Engine<br/>room playback authority]
    GAME[Game Engine<br/>rule engines]
    WL[Watchlist & Catalog]
    NOTIF[Notification Worker]
    MOD[Moderation Worker]
  end

  subgraph Media Plane
    LK[LiveKit SFU cluster<br/>per region]
    TURN[coturn TURN/TLS 443]
    EGR[LiveKit Egress<br/>RTMP restream / recording]
    CB[Cloud Browser Pool<br/>Chromium containers]
  end

  subgraph Data
    PG[(PostgreSQL)]
    RD[(Redis Cluster)]
    NATS[(NATS JetStream)]
    S3[(Object Storage)]
    MS[(Meilisearch)]
  end

  W & E & DA & M --> CF --> LB
  LB --> API & RT
  W & DA & M <-->|WebRTC| LK
  W & DA & M <-->|relay| TURN --> LK
  API --> AUTH
  RT --> SYNC & GAME
  API --> WL
  API & RT --> PG & RD
  RT <--> NATS
  CB -->|publish tracks| LK
  LK --> EGR -->|RTMP| EXT[Twitch / YouTube / Kick]
  LK -->|webhooks| API
  NOTIF & MOD --> NATS
  API --> S3 & MS
```

## 3. Components

| Component               | Responsibility                                                                                    | Tech                                                                         | Scaling unit                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------- |
| **Web App**             | All UI: lobby, room, theater, chat, games, watchlist                                              | Next.js 15, React 19, LiveKit JS SDK                                         | CDN                                               |
| **Extension**           | Sync adapters for DRM sites, side panel, "Add to watchlist" button                                | MV3, TS, shared `sync-engine`                                                | n/a                                               |
| **Desktop App**         | System/app audio capture, high-quality local file playback, embedded-browser sync, game streaming | Tauri 2 (Rust) + WebView; native capture (WASAPI loopback, ScreenCaptureKit) | n/a                                               |
| **API Service**         | REST: users, rooms, invites, watchlists, schedules, uploads, LiveKit token minting                | NestJS, Prisma, zod                                                          | Horizontal pods                                   |
| **Auth Service**        | OIDC (Google/Apple), magic link, phone OTP, guest tokens, sessions, refresh                       | NestJS + Ory Kratos or Auth.js; JWT (ES256)                                  | Horizontal                                        |
| **Realtime Gateway**    | WebSocket termination; routes events to room shards; presence; chat fan-out                       | Node (uWebSockets.js), Redis + NATS                                          | Horizontal; sticky by room via consistent hashing |
| **Sync Engine**         | Authoritative playback state per room, clock sync, drift policy, buffering barrier                | TS module inside Realtime, room-sharded                                      | Per-room actor                                    |
| **Game Engine**         | Deterministic rule engines (Ludo, cards, trivia), validates moves, hides private hands            | TS (`packages/games`)                                                        | Per-room actor                                    |
| **LiveKit SFU**         | Forward audio and video; simulcast/SVC layer selection; congestion control                        | LiveKit OSS, Go                                                              | Node per ~1–2k tracks; multi-region mesh          |
| **TURN**                | NAT traversal, UDP + TCP/TLS 443                                                                  | coturn                                                                       | Per region                                        |
| **Egress**              | Restream to Twitch/YouTube/Kick (RTMP), call recording to S3                                      | LiveKit Egress (GStreamer/Chrome)                                            | Job-based pods                                    |
| **Cloud Browser Pool**  | Ephemeral Chromium + PulseAudio containers published into rooms                                   | neko-style image + LiveKit publisher (Go/Pion)                               | Pre-warmed pool, GPU nodes optional               |
| **Watchlist & Catalog** | Titles, availability (where to watch), watchlists, progress                                       | NestJS module + TMDB / JustWatch-type data provider                          | Horizontal                                        |
| **Notification Worker** | Web push, email, reminders                                                                        | BullMQ/NATS consumers, SES, VAPID                                            | Queue-based                                       |
| **Moderation Worker**   | Profanity filter, image moderation, abuse reports                                                 | Rules + ML API                                                               | Queue-based                                       |

## 4. Key sequence flows

### 4.1 Join a room

```mermaid
sequenceDiagram
  participant C as Client
  participant API
  participant RT as Realtime GW
  participant LK as LiveKit
  C->>API: POST /rooms/{slug}/join (JWT or guest name)
  API->>API: check access, lobby, bans
  API-->>C: { livekitToken, wsTicket, roomState }
  C->>RT: WS connect ?ticket=...
  RT-->>C: snapshot (participants, playback, chat tail, game)
  C->>LK: WebRTC connect (token) — region chosen by geo-DNS
  LK-->>API: webhook participant_joined
  RT-->>C: presence.join broadcast to others
```

### 4.2 Synced play (Sync Mode)

```mermaid
sequenceDiagram
  participant H as Host ext
  participant RT as Sync Engine
  participant V as Viewer ext
  H->>RT: cmd.play {pos: 812.40, clientTs}
  RT->>RT: validate permission, set state {playing, pos 812.40, at serverT0 + 300ms}
  RT-->>H: state.update (startAt = T0+300ms)
  RT-->>V: state.update (startAt = T0+300ms)
  Note over H,V: each client converts startAt to local clock<br/>using its NTP-style offset and starts on the same instant
  V->>RT: report {pos, buffering:false} every 2s
  RT-->>V: correction (rate 1.05 for 4s) if drift 150ms–1.5s
```

## 5. Room sharding & state

- Each active room has an **owner shard** (a Realtime pod) chosen by consistent hashing on `roomId`. It holds the in-memory actor: playback state, game state, participants and permissions.
- State is snapshotted to Redis (`room:{id}:state`) on every change. If a pod dies, another picks up the room in under 2 s via the Redis lock and snapshot.
- Cross-pod fan-out: clients connected to other pods receive events through Redis pub/sub (same region) or NATS (cross region).
- LiveKit room ↔ app room: 1:1 with the same `roomId`. LiveKit webhooks keep the participant list consistent.

## 6. Multi-region

| Concern  | Strategy                                                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Media    | LiveKit in `ap-south-1` (Mumbai), `ap-southeast-1`, `eu-west`, `us-east`, `us-west`. Users connect to the nearest node; **LiveKit cascading** relays tracks between regions when participants are spread across them |
| Realtime | Room owner shard lives in the region of the room creator; remote participants go through their nearest gateway via NATS                                                                                              |
| Data     | Postgres primary per home region (India data stays in India for DPDP), read replicas; global user directory                                                                                                          |

## 7. Tech decisions log (ADRs)

| ADR | Decision                                | Alternatives                                 | Reason                                                                                                                        |
| --- | --------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 001 | LiveKit as SFU                          | mediasoup, Jitsi, Janus, Agora/Twilio (paid) | OSS, Go, SDKs for every platform, SVC, music audio presets, egress, managed fallback                                          |
| 002 | Extension-based Sync Mode for DRM sites | Screen share, cloud browser                  | Legal, native quality, zero bandwidth                                                                                         |
| 003 | Tauri for desktop                       | Electron                                     | 10× smaller binary, Rust for native capture; Electron acceptable if team skill dictates                                       |
| 004 | Node/NestJS backend                     | Go, Elixir                                   | One language across client, extension and server; shared protocol types; Go used where perf matters (cloud browser publisher) |
| 005 | Postgres + partitioned chat tables      | Cassandra/Scylla from day 1                  | Simpler ops; switch chat to Scylla past ~1B messages                                                                          |
| 006 | Server-authoritative games              | P2P/lockstep                                 | Prevents cheating (card hands), simple reconnect                                                                              |
| 007 | No DRM circumvention                    | —                                            | Legal/business (see 03)                                                                                                       |
