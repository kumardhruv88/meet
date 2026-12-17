# WatchAlong

> Watch movies, series and YouTube together in sync, with call-grade video, studio-grade audio, live chat and party games, all in one room.

**Document status:** v1.0 draft · **Owner:** Program Management · **Last updated:** 2026-12-17

---

## 1. Why this project exists

Zoom and Google Meet handle the job they were built for: sharing slides and talking faces. They fall short when a group tries to **watch a film together**:

| Pain point                                                       | Root cause in meeting tools                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Video stutters or drops to a low frame rate during action scenes | Screen-share encoders favor sharp, static text (slides), not motion                                          |
| Movie audio sounds thin, mono, "underwater" or pumps in volume   | Shared audio goes through speech processing: echo cancellation, noise suppression, auto gain, mono, ~32 kbps |
| Audio drifts out of lip-sync with the video                      | Audio and video take different paths and buffers                                                             |
| Netflix, Disney+ and Prime show a **black screen**               | DRM (Widevine/PlayReady/FairPlay) blocks capture of protected video at the OS/browser level                  |
| Chat is an afterthought                                          | Chat is built for meetings, not reactions, threads or spoilers                                               |
| Nothing to do before or after the movie                          | No watchlists, no games, no persistent "friend rooms"                                                        |

WatchAlong fixes each of these with a **watch-first** design. The call is still there, but the content stream is the main event.

## 2. The core idea in one paragraph

Each room runs on a **WebRTC SFU** (LiveKit). The SFU carries people's camera and mic as in Meet. Content is shared in whichever of **four sharing modes** suits the source. (1) **Sync Mode**: every viewer plays the video from their own account (Netflix, Disney+, Prime, YouTube) and we sync only play, pause and seek. Nothing protected is re-streamed, so there is no black screen and no copyright issue. (2) **Screen Share Mode** is tuned for cinema: motion-optimized video, stereo Opus at 128–256 kbps with speech processing turned off, and lip-sync kept intact. (3) **Cloud Browser Mode**: a shared virtual browser streamed to everyone, for non-DRM sites. (4) **Local File Mode**: the host's own file, streamed through the SFU. The app picks the best mode for the URL the user pastes.

## 3. Document map

| #   | Document                                                                        | What it answers                                                                       |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 01  | [Product Requirements (PRD)](docs/01-product-requirements.md)                   | Every feature, from the user's point of view, with priorities and acceptance criteria |
| 02  | [Research & Competitive Analysis](docs/02-research-and-competitive-analysis.md) | What others have built on GitHub and commercially, and what we borrow                 |
| 03  | [Content Sharing Strategy (DRM)](docs/03-content-sharing-strategy.md)           | How we handle Netflix, Disney+, YouTube and the sites that block sharing              |
| 04  | [System Architecture](docs/04-system-architecture.md)                           | Services, tech stack, high-level diagrams                                             |
| 05  | [Media Pipeline & A/V Quality](docs/05-media-pipeline-and-av-quality.md)        | How we get lag-free video and accurate audio                                          |
| 06  | [Frontend Architecture](docs/06-frontend-architecture.md)                       | Web app, extension, desktop app, UI structure, state                                  |
| 07  | [Backend & API Design](docs/07-backend-and-api.md)                              | REST + WebSocket contracts, service boundaries                                        |
| 08  | [Data Model](docs/08-data-model.md)                                             | Database schema, storage, retention                                                   |
| 09  | [Chat System](docs/09-chat-system.md)                                           | Real-time chat design: delivery, reactions, threads, moderation                       |
| 10  | [Games Module](docs/10-games-module.md)                                         | Ludo, card games, trivia: state sync and anti-cheat                                   |
| 11  | [Watchlist & Discovery](docs/11-watchlist-and-discovery.md)                     | Saved-for-later, shared watchlists, scheduling, availability                          |
| 12  | [Security, Privacy & Compliance](docs/12-security-privacy-compliance.md)        | Auth, E2EE, GDPR/DPDP, content and legal posture                                      |
| 13  | [Infrastructure, DevOps & Scaling](docs/13-infrastructure-devops-scaling.md)    | Deployment, regions, autoscaling, cost, observability                                 |
| 14  | [Testing & QA Strategy](docs/14-testing-qa.md)                                  | A/V quality testing, network simulation, load tests                                   |
| 15  | [Roadmap & Delivery Plan](docs/15-roadmap-and-delivery-plan.md)                 | Phases, milestones, team, risks                                                       |
| 16  | [Design System — Crimson Night](docs/16-design-system.md)                       | Colors, typography, components, motion (contrast-verified)                            |
| 17  | [Game Live Streaming](docs/17-game-live-streaming.md)                           | Go Live in rooms + multistream to Twitch/YouTube/Kick, studio                         |
| 18  | [Step-by-Step Build Plan](docs/18-build-plan.md)                                | **The execution order**: every step, its deliverable and tests                        |
| 19  | [Discover & Recommendations](docs/19-discover-and-recommendations.md)           | Cinematic discover page, IMDb/RT/Metacritic ratings, recommender                      |

## 4. Tech stack at a glance

**Rule: only free and open-source tools and free tiers** (details in [13](docs/13-infrastructure-devops-scaling.md) and [18 §0](docs/18-build-plan.md)).

| Layer             | Choice                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Web client        | Next.js 15 (React 19, TypeScript), Tailwind v4 + Radix UI, Zustand, TanStack Query                              |
| Design            | "Crimson Night" design system, Inter + Geist Mono, Lucide icons ([16](docs/16-design-system.md))                |
| Media             | LiveKit OSS (Go SFU, Apache-2.0), WebRTC, Opus stereo, VP9/AV1 SVC + H.264 fallback, coturn TURN                |
| Sync extension    | Chrome/Edge/Firefox Manifest V3 extension (TypeScript, Preact panel)                                            |
| Desktop app       | Tauri 2 (Rust): app/system-audio capture, game streaming studio                                                 |
| Mobile (later)    | React Native + LiveKit RN SDK                                                                                   |
| API               | Node.js 22 + NestJS 11 (Fastify), REST + WebSocket gateway, BullMQ workers                                      |
| Data              | PostgreSQL 16 + pgvector, Redis 7, filesystem (dev) / Cloudflare R2 (prod)                                      |
| Catalog & ratings | TMDB API, OMDb (Rotten Tomatoes/Metacritic), IMDb non-commercial datasets                                       |
| Recommender       | transformers.js MiniLM embeddings + pgvector; ALS later                                                         |
| Testing           | Vitest, fast-check, PGlite, Playwright, axe, Lighthouse CI, k6                                                  |
| CI/CD             | GitHub Actions, GHCR, CodeQL, gitleaks, Dependabot                                                              |
| Hosting           | Vercel Hobby / Cloudflare Pages (web), Oracle Cloud Always Free VM + Docker Compose + Caddy (API, LiveKit, DBs) |
| Observability     | OpenTelemetry, Grafana Cloud free / self-hosted Prometheus + Loki, Sentry free, WebRTC `getStats()` telemetry   |

## 5. Repository layout (planned)

```
watchalong/
├── apps/
│   ├── web/              # Next.js client
│   ├── extension/        # Browser sync extension (MV3)
│   ├── desktop/          # Tauri desktop app
│   └── mobile/           # React Native (phase 3)
├── services/
│   ├── api/              # NestJS REST + auth
│   ├── realtime/         # WebSocket gateway: chat, sync, presence, games
│   ├── media/            # LiveKit config, webhooks, egress workers
│   ├── cloud-browser/    # Virtual-browser orchestrator + container image
│   └── workers/          # Notifications, metadata ingestion, moderation
├── packages/
│   ├── protocol/         # Shared TS types + zod schemas for every event
│   ├── sync-engine/      # Playback sync algorithm (shared by web + extension)
│   ├── ui/               # Design system
│   └── games/            # Game rule engines (pure TS, server-authoritative)
├── infra/                # Terraform, Helm charts, k8s manifests
└── docs/                 # This documentation
```

## 6. Getting started (development)

Requirements: **Node.js ≥ 22.12** and **pnpm ≥ 10** (`npm i -g pnpm`). No Docker needed.

```bash
pnpm install          # install all workspace packages
pnpm check            # format check + lint + typecheck + tests (what CI runs)
pnpm test             # unit tests for every package
pnpm test:coverage    # combined coverage report (fails below 90 % lines)
pnpm build            # build all packages
```

### Local services (no Docker)

1. `cp .env.example .env` and fill in:
   - `DATABASE_URL` / `DIRECT_DATABASE_URL`: Neon free tier (pooled / direct connection strings)
   - `REDIS_URL`: Upstash free tier (`rediss://default:<token>@<endpoint>:6379`). A shared database is fine: every key lives under `REDIS_KEY_PREFIX`.
2. Optional until later steps: native [LiveKit server](https://github.com/livekit/livekit/releases) (`livekit-server.exe --dev`) and [Mailpit](https://github.com/axllent/mailpit/releases) (`mailpit.exe`).
3. `pnpm dev:doctor` checks every service and tells you what is missing.

### Database

```bash
pnpm --filter @watchalong/db build            # generate the Prisma client + compile
pnpm --filter @watchalong/db migrate:deploy   # apply migrations (uses DIRECT_DATABASE_URL)
pnpm --filter @watchalong/db seed             # dev data: users alice, bob; room mvn-ight-wat
```

- Schema: `packages/db/prisma/schema.prisma` (Prisma 7). New migration SQL:
  `pnpm --filter @watchalong/db exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
  into a new `prisma/migrations/<timestamp>_<name>/migration.sql`, then `migrate:deploy`.
- Tests need no database setup: they run on in-memory PGlite locally, and on a real Postgres container in CI (each test file in its own schema). Set `TEST_DATABASE_URL` to run them against any Postgres.

### API

```bash
pnpm --filter @watchalong/api build
pnpm --filter @watchalong/api start   # http://localhost:4000 (reads ../../.env)
```

- `GET /health`: liveness, no dependencies.
- `GET /ready`: Postgres + Redis reachable (503 otherwise).
- Every error is RFC 9457 Problem Details (`application/problem+json`) with a stable `code` and a `traceId` equal to the `x-request-id` response header.

### Run the app locally

```bash
pnpm dev   # API on http://localhost:4000 + web on http://localhost:7645
```

Open http://localhost:7645. Sign in with **Continue as guest**, or with an email link: with `MAIL_DRIVER=log` (the development default) the link is printed in the terminal instead of being emailed. Google/GitHub buttons need `GOOGLE_CLIENT_*` / `GITHUB_CLIENT_*` in `.env`. Set `NEXT_PUBLIC_API_URL` if the API is not on port 4000.

**Video calls** need a LiveKit server. No Docker: download `livekit_*_windows_amd64.zip` from [LiveKit releases](https://github.com/livekit/livekit/releases), unzip, and run in a second terminal:

```powershell
.\livekit-server.exe --dev   # ws://localhost:7880, keys devkey / secret (the .env defaults)
```

Or use a free [LiveKit Cloud](https://cloud.livekit.io) project: set `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in `.env`. To test a call alone, join the same room from a second browser profile or a private window.

Commits follow [Conventional Commits](https://www.conventionalcommits.org) (enforced by commitlint); staged files are linted and formatted on commit.
