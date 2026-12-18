<div align="center">

# 🎬 WatchAlong

### Press play once. Everyone is in the same second.

Watch movies, shows and YouTube together in perfect sync on a video call,<br/>
with live chat, party games, cinema-quality screen share and Go Live streaming.

[![Live demo](https://img.shields.io/badge/Live%20demo-watchalong--kohl.vercel.app-e11d48?style=for-the-badge&logo=vercel&logoColor=white)](https://watchalong-kohl.vercel.app)

[![CI](https://github.com/kumardhruv88/meet/actions/workflows/ci.yml/badge.svg)](https://github.com/kumardhruv88/meet/actions/workflows/ci.yml)
[![Security](https://github.com/kumardhruv88/meet/actions/workflows/security.yml/badge.svg)](https://github.com/kumardhruv88/meet/actions/workflows/security.yml)
[![Load & chaos](https://github.com/kumardhruv88/meet/actions/workflows/load.yml/badge.svg)](https://github.com/kumardhruv88/meet/actions/workflows/load.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![Next.js](https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![NestJS](https://img.shields.io/badge/NestJS-e0234e?logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![LiveKit](https://img.shields.io/badge/LiveKit-WebRTC-ff6352)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-dc382d?logo=redis&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma_7-2d3748?logo=prisma&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_v4-06b6d4?logo=tailwindcss&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri_2-24c8db?logo=tauri&logoColor=white)

</div>

---

## Contents

- [Why WatchAlong](#-why-watchalong)
- [Features](#-features)
- [How it works for users](#-how-it-works-for-users)
- [System architecture](#-system-architecture)
- [Key workflows](#-key-workflows)
- [Data model](#-data-model)
- [Monorepo layout](#-monorepo-layout)
- [Tech stack](#-tech-stack)
- [Deployment](#-deployment)
- [CI/CD and quality gates](#-cicd-and-quality-gates)
- [Getting started](#-getting-started)
- [Documentation](#-documentation)

---

## 💡 Why WatchAlong

Zoom and Google Meet are built for slides and talking faces. They fall short when a group wants to **watch a film together**:

| Problem in meeting tools                           | What WatchAlong does                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Screen share stutters on action scenes             | Motion-tuned encoding (high frame rate, VP9/H.264) for shared content                |
| Movie audio sounds thin, mono and "underwater"     | Stereo Opus at up to 256 kbps with echo cancellation, noise suppression and AGC off  |
| Netflix, Disney+ and Prime show a **black screen** | **Sync Mode**: everyone plays from their own account; only play/pause/seek is shared |
| Playback drifts apart between viewers              | A clock-synced sync engine keeps everyone within tens of milliseconds                |
| Chat is an afterthought                            | Real-time chat with reactions, replies, GIFs, spoiler tags and moderation            |
| Nothing to do before or after the movie            | Party games, shared watchlists, scheduled watch parties and recommendations          |

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### 🎥 Watch together

- **Sync Mode** for YouTube, MP4 and HLS: play, pause and seek in lockstep
- **Screen share with audio** for any site, tuned for movies
- **Host controls**: lobby, admit/deny, mute, kick, roles
- **End-to-end encrypted rooms** (key lives only in the link `#fragment`)
- QoE telemetry: freezes, audio concealment, RTT and sync drift

</td>
<td width="50%" valign="top">

### 💬 Talk and react

- HD video call powered by LiveKit (WebRTC SFU)
- Live chat: reactions, replies, GIFs, mentions, spoiler tags
- Rate limits, slow mode and moderation tools
- Push notifications for invites and watch parties
- English and Hindi (next-intl)

</td>
</tr>
<tr>
<td valign="top">

### 🎲 Play

- Server-authoritative party games: **Ludo**, **Colour Clash**, **Teen Patti**, **Rummy**
- Bots fill empty seats
- Pure TypeScript rule engines with property-based tests

</td>
<td valign="top">

### 🔴 Go Live

- Stream a room or a game to viewers inside WatchAlong
- **Multistream** to Twitch, YouTube and Kick (stream keys encrypted at rest)
- Unified stream chat (Twitch) next to the room chat
- Tauri desktop studio: record, clip buffer and direct RTMP

</td>
</tr>
<tr>
<td valign="top">

### 🍿 Discover

- Cinematic discover page with TMDB, IMDb, Rotten Tomatoes and Metacritic ratings
- Personal and shared watchlists
- Scheduled watch parties with RSVPs
- Recommender: embeddings + implicit ALS collaborative filtering

</td>
<td valign="top">

### 🛡️ Production-grade

- RFC 9457 problem details, request IDs and structured logs
- Prometheus metrics, OpenTelemetry traces, Sentry errors
- CSP, HSTS, Trivy, ZAP, CodeQL, gitleaks in CI
- k6 load tests and Toxiproxy chaos tests

</td>
</tr>
</table>

---

## 🧭 How it works for users

```mermaid
flowchart LR
    A([Open WatchAlong]) --> B{Signed in?}
    B -- No --> C[Continue as guest<br/>or email link / Google / GitHub]
    B -- Yes --> D[Home]
    C --> D
    D --> E[Start a room]
    D --> F[Join with a code or link]
    D --> G[Discover titles<br/>and watchlists]
    G --> E
    F --> H{Lobby on?}
    H -- Yes --> I[Wait for the host<br/>to admit you]
    H -- No --> J
    I --> J[[Room]]
    E --> J
    J --> K[🎥 Video call]
    J --> L[▶️ Watch in sync<br/>or share a screen]
    J --> M[💬 Chat and react]
    J --> N[🎲 Play a game]
    J --> O[🔴 Go Live / multistream]
```

### Choosing how to share content

```mermaid
flowchart TD
    U[Host pastes a link<br/>or picks a source] --> Q{What is it?}
    Q -- YouTube / MP4 / HLS --> S1[Sync Mode<br/>everyone streams it themselves,<br/>only playback state is shared]
    Q -- Netflix / Prime / Disney+ --> S2[Sync Mode via extension<br/>each viewer uses their own account,<br/>no DRM black screen]
    Q -- Any other site or app --> S3[Screen share<br/>motion-tuned video + stereo audio<br/>through the SFU]
    Q -- A game --> S4[Go Live<br/>to the room and to Twitch / YouTube / Kick]
```

---

## 🏗️ System architecture

```mermaid
flowchart TB
    subgraph Clients["👥 Clients"]
        WEB["Web app<br/>Next.js 16 · React 19"]
        EXT["Browser extension<br/>MV3 sync for streaming sites"]
        DESK["Desktop studio<br/>Tauri 2 · FFmpeg"]
    end

    subgraph Edge["Vercel"]
        NEXT["Next.js<br/>SSR · i18n · security headers"]
    end

    subgraph Render["Render (Singapore)"]
        API["WatchAlong API<br/>NestJS · Fastify"]
        WS["Realtime gateway<br/>WebSocket"]
        KV[("Key Value<br/>Redis-compatible")]
    end

    subgraph Managed["Managed services"]
        PG[("Neon Postgres")]
        R2[("Cloudflare R2<br/>files · backups")]
        LK["LiveKit Cloud<br/>WebRTC SFU · Egress"]
    end

    subgraph External["External APIs"]
        TMDB["TMDB · OMDb"]
        STREAM["Twitch · YouTube · Kick<br/>RTMP"]
    end

    WEB --> NEXT
    WEB -- "REST (JWT)" --> API
    WEB -- "WebSocket" --> WS
    WEB <-- "WebRTC media" --> LK
    EXT -- "sync events" --> WS
    DESK -- "RTMP / WebRTC" --> LK

    API --- WS
    API --> PG
    API --> KV
    WS --> KV
    API --> R2
    API -- "room tokens · egress" --> LK
    API --> TMDB
    LK -- "multistream" --> STREAM
```

### Inside the API

```mermaid
flowchart LR
    subgraph API["services/api (NestJS)"]
        direction TB
        AUTH[auth<br/>guest · magic link · OAuth · JWT]
        USERS[users]
        ROOMS[rooms<br/>lobby · roles · moderation]
        RT[realtime gateway<br/>presence · sync · fan-out]
        CHAT[chat]
        GAMES[games]
        LIVE[live<br/>Go Live · multistream]
        CAT[catalog<br/>TMDB · ratings]
        WL[watchlist]
        PARTY[parties]
        RECS[recs<br/>embeddings · ALS]
        PUSH[push]
        STORE[storage<br/>R2]
        TEL[telemetry<br/>QoE]
        OBS[observability<br/>metrics · traces]
    end

    RT <--> BUS{{RoomBus<br/>Redis pub/sub}}
    CHAT --> RT
    GAMES --> RT
    LIVE --> RT
    ROOMS --> RT
```

Every API instance subscribes to a Redis-backed **RoomBus**, so a message sent to one instance reaches room members connected to any other. The gateway serializes each event once per room and sends that frame to every local socket.

---

## 🔄 Key workflows

### Playback sync

```mermaid
sequenceDiagram
    autonumber
    participant H as Host browser
    participant G as Realtime gateway
    participant B as RoomBus (Redis)
    participant V as Viewer browser

    H->>G: sync.cmd play { position: 754.2s }
    G->>G: Validate role and schema (zod)
    G->>B: Publish to room
    B-->>G: Fan out to every instance
    G-->>V: sync.state { playing, position, at: serverTime }
    V->>V: Sync engine:<br/>target = position + (now − at)
    V->>G: sync.report (drift)
    loop Every few seconds
        V->>V: Measure drift
        alt Drift is small
            V->>V: Nudge playback rate (up to ±8%)
        else Drift is large
            V->>V: Hard seek
        end
    end
```

### Joining a call

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant W as Web app
    participant A as API
    participant L as LiveKit Cloud

    U->>W: Open room link
    W->>A: POST /v1/rooms/:slug/join (JWT)
    A->>A: Check membership, lobby, bans, capacity
    alt Lobby enabled
        A-->>W: Waiting in the lobby
        Note over W,A: Host admits over WebSocket
    end
    A-->>W: LiveKit access token (room-scoped, short-lived)
    W->>L: Connect (WebRTC)
    opt Encrypted room
        W->>W: Read key from #fragment<br/>(never sent to the server)
        W->>L: Frame-level E2EE
    end
    L-->>W: Participants' audio and video
```

### Chat message

```mermaid
sequenceDiagram
    autonumber
    participant S as Sender
    participant G as Gateway
    participant C as ChatService
    participant P as Postgres
    participant B as RoomBus
    participant R as Room members

    S->>G: chat.send { text, clientId }
    G->>C: send()
    C->>C: Rate limit · slow mode · mute check
    C->>P: Insert message (idempotent by clientId)
    C->>B: Publish event
    B-->>R: chat.message
    G-->>S: ack (or nack with a reason)
```

### Go Live and multistream

```mermaid
sequenceDiagram
    autonumber
    participant H as Host
    participant A as API
    participant L as LiveKit Egress
    participant T as Twitch / YouTube / Kick

    H->>A: Save destination (stream key)
    A->>A: Encrypt key at rest (AES-256-GCM)
    H->>A: POST go live { destinations }
    A->>L: Start RoomComposite egress → RTMP
    L->>T: Stream
    L-->>A: Egress status webhooks
    A-->>H: live.status over WebSocket
```

### Sign-in and sessions

```mermaid
sequenceDiagram
    autonumber
    participant W as Web app
    participant A as API
    participant DB as Postgres

    W->>A: Guest / magic link / OAuth
    A->>DB: Create session (refresh token hashed)
    A-->>W: Access token (JWT, ES256, short-lived)<br/>+ refresh cookie (httpOnly, Secure)
    Note over W: Access token stays in memory only
    W->>A: API calls with Bearer token
    W->>A: POST /v1/auth/refresh (cookie)
    A->>DB: Rotate refresh token
    A-->>W: New access token
```

---

## 🗃️ Data model

A simplified view of the core tables (full schema in [`packages/db/prisma/schema.prisma`](packages/db/prisma/schema.prisma)):

```mermaid
erDiagram
    USER ||--o{ SESSION : has
    USER ||--o{ AUTH_IDENTITY : "signs in with"
    USER ||--o{ FRIENDSHIP : has
    USER ||--o{ ROOM_MEMBER : joins
    ROOM ||--o{ ROOM_MEMBER : has
    ROOM ||--o{ ROOM_JOIN_REQUEST : "lobby queue"
    ROOM ||--o{ MESSAGE : contains
    MESSAGE ||--o{ MESSAGE_REACTION : has
    MESSAGE ||--o{ ATTACHMENT : has
    ROOM ||--o{ POLL : runs
    POLL ||--o{ POLL_VOTE : collects
    USER ||--o{ WATCHLIST : owns
    WATCHLIST ||--o{ WATCHLIST_ITEM : contains
    TITLE ||--o{ WATCHLIST_ITEM : "appears in"
    TITLE ||--o{ TITLE_RATING : has
    TITLE ||--o| TITLE_EMBEDDING : has
    USER ||--o{ WATCH_PARTY : hosts
    WATCH_PARTY ||--o{ PARTY_RSVP : has
    USER ||--o{ STREAM_DESTINATION : configures
    USER ||--o{ PUSH_SUBSCRIPTION : registers
    USER ||--o{ AUDIT_LOG : "acts in"
```

---

## 📦 Monorepo layout

```mermaid
flowchart LR
    subgraph apps
        web[apps/web]
        ext[apps/extension]
        desk[apps/desktop]
    end
    subgraph services
        api[services/api]
    end
    subgraph packages
        protocol[protocol<br/>zod event schemas]
        sync[sync-engine]
        rtc[realtime-client]
        games[games]
        ui[ui]
        db[db<br/>Prisma]
        config[config<br/>env schema]
        doctor[doctor]
    end

    web --> protocol & sync & rtc & games & ui
    ext --> protocol & sync & rtc
    desk --> ui
    api --> protocol & games & db & config
    rtc --> protocol
    doctor --> config
```

```
meet/
├── apps/
│   ├── web/              # Next.js web app (rooms, discover, games, Go Live studio)
│   ├── extension/        # MV3 browser extension: sync on streaming sites
│   └── desktop/          # Tauri 2 desktop studio (recording, clips, RTMP)
├── services/
│   └── api/              # NestJS REST + WebSocket gateway + jobs
├── packages/
│   ├── protocol/         # Shared types and zod schemas for every event
│   ├── sync-engine/      # Playback sync algorithm (web + extension)
│   ├── realtime-client/  # Reconnecting WebSocket client
│   ├── games/            # Pure TS game rule engines
│   ├── ui/               # Design system ("Crimson Night")
│   ├── db/               # Prisma schema, migrations, repositories
│   ├── config/           # Validated environment schema
│   └── doctor/           # `pnpm dev:doctor` service checker
├── load/                 # k6 load and chaos tests
├── infra/                # Prometheus alerts, Grafana dashboards
├── scripts/              # Smoke tests
└── docs/                 # Design documents 01–21
```

---

## 🧰 Tech stack

| Layer         | Technology                                                                      |
| ------------- | ------------------------------------------------------------------------------- |
| Web           | Next.js 16, React 19, TypeScript, Tailwind v4, Radix UI, next-intl (en, hi)     |
| Media         | LiveKit (WebRTC SFU), Opus stereo, VP9 / H.264, frame-level E2EE, Egress → RTMP |
| API           | NestJS on Fastify, WebSocket gateway, zod validation                            |
| Data          | PostgreSQL (Neon) via Prisma 7, Redis-compatible Key Value, Cloudflare R2       |
| Discovery     | TMDB, OMDb, IMDb datasets, embeddings + implicit ALS recommender                |
| Desktop       | Tauri 2 (Rust), FFmpeg                                                          |
| Extension     | Manifest V3 (Chrome, Edge, Firefox)                                             |
| Observability | Prometheus metrics, OpenTelemetry, Sentry, pino structured logs                 |
| Testing       | Vitest, fast-check, PGlite, axe-core, k6, Toxiproxy                             |
| Security      | CodeQL, gitleaks, Trivy, OWASP ZAP, `pnpm audit`, strict CSP                    |
| Tooling       | pnpm workspaces, Turborepo, ESLint (strict-type-checked), Prettier, commitlint  |

---

## 🚀 Deployment

```mermaid
flowchart LR
    DEV([git push main]) --> CI[GitHub Actions CI<br/>lint · typecheck · tests · coverage]
    DEV --> VER[Vercel<br/>builds the web app]
    DEV --> REN[Render<br/>Docker build of the API]
    REN --> LIVE[New version live<br/>after /ready passes]
    MIG[Prisma migrations<br/>on Neon] -.-> LIVE
    CI -->|green| SMOKE[Deploy workflow<br/>smoke tests]
    SMOKE -->|fail| RB[Rollback on Render]

    NIGHT([Nightly]) --> BK[pg_dump → R2<br/>30-day retention] --> RT[Restore test]
```

| Piece          | Where it runs             | Config                                                                             |
| -------------- | ------------------------- | ---------------------------------------------------------------------------------- |
| Web (Next.js)  | Vercel                    | [`apps/web/vercel.json`](apps/web/vercel.json)                                     |
| API (NestJS)   | Render, Docker, Singapore | [`render.yaml`](render.yaml), [`services/api/Dockerfile`](services/api/Dockerfile) |
| Postgres       | Neon                      | `DATABASE_URL`, `DIRECT_DATABASE_URL`                                              |
| Redis          | Render Key Value          | `REDIS_URL`                                                                        |
| Files, backups | Cloudflare R2             | `R2_*`, `STORAGE_PUBLIC_URL`                                                       |
| Calls, Go Live | LiveKit Cloud             | `LIVEKIT_*`                                                                        |

Step-by-step guide: [docs/20-deployment.md](docs/20-deployment.md).

> The API runs on Render's free plan, which sleeps after 15 minutes without traffic. The first request after that can take up to a minute.

---

## ✅ CI/CD and quality gates

| Workflow                                   | What it checks                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| [CI](.github/workflows/ci.yml)             | Format, lint, typecheck, 740+ tests on real Postgres, coverage gates, alert rules |
| [Security](.github/workflows/security.yml) | CodeQL, gitleaks, dependency audit, Trivy image scan, ZAP baseline, header checks |
| [Load & chaos](.github/workflows/load.yml) | k6 joins and WebSocket fan-out (p95 < 100 ms, zero loss) with Toxiproxy faults    |
| [Deploy](.github/workflows/deploy.yml)     | Staging → production with smoke tests and rollback                                |
| [Backup](.github/workflows/backup.yml)     | Nightly database dump to R2 plus a restore test                                   |
| [Desktop](.github/workflows/desktop.yml)   | Tauri build                                                                       |

Coverage gates: **90% lines / 85% branches** for packages and services.

---

## 🛠️ Getting started

**Requirements:** Node.js ≥ 22.12 and pnpm ≥ 10. No Docker needed.

```bash
git clone https://github.com/kumardhruv88/meet.git
cd meet
pnpm install
cp .env.example .env      # fill in DATABASE_URL and REDIS_URL at minimum
pnpm dev:doctor           # checks every service and tells you what's missing
```

Set up the database and run the app:

```bash
pnpm --filter @watchalong/db build
pnpm --filter @watchalong/db migrate:deploy
pnpm --filter @watchalong/db seed     # optional dev data
pnpm dev                              # API on :4000, web on http://localhost:7645
```

Open http://localhost:7645 and choose **Continue as guest**. With `MAIL_DRIVER=log`, email sign-in links are printed in the terminal.

**Video calls** need LiveKit: either a free [LiveKit Cloud](https://cloud.livekit.io) project (set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) or the [LiveKit server binary](https://github.com/livekit/livekit/releases) with `livekit-server --dev`.

### Useful scripts

| Command              | What it does                                |
| -------------------- | ------------------------------------------- |
| `pnpm dev`           | Run the web app and the API                 |
| `pnpm check`         | Format check, lint, typecheck and all tests |
| `pnpm test:coverage` | Tests with the coverage gates               |
| `pnpm build`         | Build every package                         |

Tests need no database setup: they use in-memory PGlite locally and a real Postgres in CI.

Commits follow [Conventional Commits](https://www.conventionalcommits.org), enforced by commitlint.

---

## 📚 Documentation

| #   | Document                                                                          |
| --- | --------------------------------------------------------------------------------- |
| 01  | [Product requirements](docs/01-product-requirements.md)                           |
| 02  | [Research and competitive analysis](docs/02-research-and-competitive-analysis.md) |
| 03  | [Content sharing strategy (DRM)](docs/03-content-sharing-strategy.md)             |
| 04  | [System architecture](docs/04-system-architecture.md)                             |
| 05  | [Media pipeline and A/V quality](docs/05-media-pipeline-and-av-quality.md)        |
| 06  | [Frontend architecture](docs/06-frontend-architecture.md)                         |
| 07  | [Backend and API design](docs/07-backend-and-api.md)                              |
| 08  | [Data model](docs/08-data-model.md)                                               |
| 09  | [Chat system](docs/09-chat-system.md)                                             |
| 10  | [Games module](docs/10-games-module.md)                                           |
| 11  | [Watchlist and discovery](docs/11-watchlist-and-discovery.md)                     |
| 12  | [Security, privacy and compliance](docs/12-security-privacy-compliance.md)        |
| 13  | [Infrastructure, DevOps and scaling](docs/13-infrastructure-devops-scaling.md)    |
| 14  | [Testing and QA](docs/14-testing-qa.md)                                           |
| 15  | [Roadmap and delivery plan](docs/15-roadmap-and-delivery-plan.md)                 |
| 16  | [Design system: Crimson Night](docs/16-design-system.md)                          |
| 17  | [Game live streaming](docs/17-game-live-streaming.md)                             |
| 18  | [Build plan and status](docs/18-build-plan.md)                                    |
| 19  | [Discover and recommendations](docs/19-discover-and-recommendations.md)           |
| 20  | [Deployment guide](docs/20-deployment.md)                                         |
| 21  | [Security audit](docs/21-security-audit.md)                                       |

---

<div align="center">

Released under the [MIT License](LICENSE) · Built by [Dhruv Kumar](https://github.com/kumardhruv88)

</div>
