# 18 — Step-by-Step Build Plan (Backend + Frontend)

This is the **execution order** we will follow. Every step is small, ends with **passing tests**, and is **committed and pushed to `main`** of `github.com/kumardhruv88/meet`. A step is only done when it meets the Definition of Done in [14 §8](14-testing-qa.md).

**Only free and open-source tools and free tiers are used** (see [13](13-infrastructure-devops-scaling.md)).

---

## 0. Final free tech stack

| Area               | Tools                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language           | TypeScript 5 (strict) everywhere; Rust (desktop native capture); Go only if needed for the cloud-browser publisher                                                     |
| Monorepo           | pnpm workspaces + Turborepo                                                                                                                                            |
| Frontend           | Next.js 15, React 19, Tailwind v4, Radix UI, Lucide icons, Motion, Zustand, TanStack Query/Virtual, React Hook Form, next-intl, Inter + Geist Mono fonts               |
| Media              | LiveKit server (OSS) + livekit-client, coturn, hls.js                                                                                                                  |
| Backend            | NestJS 11 (Fastify), Prisma, zod, Pino, BullMQ, `ws`/uWebSockets.js, jose (JWT)                                                                                        |
| Data               | PostgreSQL 16 + pgvector, Redis 7, local filesystem driver (dev) / Cloudflare R2 (prod)                                                                                |
| External free APIs | TMDB, OMDb (free key), IMDb non-commercial datasets, YouTube IFrame API, Tenor, Google Safe Browsing                                                                   |
| Extension          | MV3, Vite + CRXJS, Preact                                                                                                                                              |
| Desktop            | Tauri 2, LiveKit Rust SDK, FFmpeg                                                                                                                                      |
| Testing            | Vitest, Testing Library, fast-check, PGlite (local DB tests), GitHub service containers (CI), Supertest, MSW, Playwright, axe-core, Lighthouse CI, k6, Toxiproxy/netem |
| Quality/Security   | ESLint, Prettier, Husky + lint-staged, commitlint, Changesets, gitleaks, CodeQL, Dependabot, Trivy, OWASP ZAP                                                          |
| CI/CD              | GitHub Actions, GHCR                                                                                                                                                   |
| Hosting            | Vercel Hobby / Cloudflare Pages (web), Oracle Cloud Always Free VM (api, LiveKit, Postgres, Redis, coturn) with Docker Compose + Caddy, Cloudflare free                |
| Observability      | Sentry free, Grafana Cloud free (or self-hosted Prometheus/Grafana/Loki), UptimeRobot, PostHog free                                                                    |
| Docs/UI dev        | Storybook (component workshop + visual tests)                                                                                                                          |

---

## Phase 0 — Foundation

| Step                              | Deliverable                                                                                                                                                                                                                                             | Tests / proof                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **0.1** Monorepo scaffold         | pnpm + Turborepo; `apps/web`, `services/api`, `packages/{protocol,ui,sync-engine,games,config}`; shared `tsconfig` (strict), ESLint flat config, Prettier, EditorConfig, Husky + lint-staged + commitlint, `.nvmrc` (Node 22), MIT license kept, README | `pnpm lint && pnpm typecheck && pnpm test` passes with a sample test per package                                               |
| **0.2** CI pipeline               | GitHub Actions: install (cached) → lint → typecheck → unit tests + coverage; Dependabot; CodeQL; gitleaks                                                                                                                                               | CI green on PR; a deliberate lint error fails CI                                                                               |
| **0.3** Local infrastructure      | No Docker: setup scripts + docs for native `livekit-server.exe` and Mailpit, Neon (Postgres+pgvector) and Upstash (Redis) free tiers, filesystem storage driver; `.env.example`; zod-validated config package                                           | `pnpm dev:doctor` health script reports every configured service reachable                                                     |
| **0.4** Protocol package          | zod schemas for envelope, errors (Problem Details), core IDs, first events; exported types                                                                                                                                                              | Unit tests: valid/invalid payloads per schema                                                                                  |
| **0.5** Design tokens + UI kit v1 | `packages/ui`: tokens.css (doc 16), Tailwind preset, fonts; Button, IconButton, Badge, Chip, Toggle, Slider, Input, Select, Panel, ListRow, Avatar, Tooltip, Toast, Dialog, Skeleton; Storybook                                                         | Component tests (Testing Library), axe on every story, Storybook visual snapshots; contrast test asserting token pairs ≥ 4.5:1 |

## Phase 1 — Backend core

| Step                     | Deliverable                                                                                                                                                                                                                                                   | Tests / proof                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1.1** API skeleton     | NestJS + Fastify, `/health` `/ready`, Pino, Problem Details error filter, zod validation pipe, request IDs, graceful shutdown (OpenTelemetry and the Dockerfile move to the observability and deploy steps; images are built only in CI, never on the laptop) | Unit + e2e (Supertest): health, validation error shape, 404 shape                                                                                           |
| **1.2** Database v1      | Prisma 7 schema: users, auth_identities, sessions (refresh families), rooms, room_members, audit_log; SQL CHECK constraints; migrations; seed script; PGlite test harness (local) + Postgres service container (CI); CI drift check                           | Migrations apply + match schema (drift check, Prisma has no down migrations: roll forward); constraint tests; repository integration tests on real Postgres |
| **1.3** Auth             | Magic link (Mailpit in dev, Resend in prod), Google + GitHub OAuth, guest tokens, ES256 access JWT, rotating refresh with reuse detection, logout, auth guard                                                                                                 | Integration: full magic-link flow (reads Mailpit API), refresh rotation, reuse → family revoked, expired tokens, rate limit                                 |
| **1.4** Users & friends  | `/me`, profiles, username rules, friends requests/accept/decline, blocks                                                                                                                                                                                      | Integration tests for each endpoint incl. authz and edge cases (self-friend, duplicates)                                                                    |
| **1.5** Rooms            | Create/list/get/update/delete; slug generator; access modes; lobby admit/deny; roles; kick/ban; `can()` permission matrix; LiveKit token minting with role grants; LiveKit webhook (signature verified)                                                       | Exhaustive `can()` table test; integration tests; webhook signature test                                                                                    |
| **1.6** Realtime gateway | WS ticket auth, envelope/ack/seq, resume from Redis Stream, presence, Redis lock-based room actor ownership, pure room reducer, cross-node pub/sub                                                                                                            | Unit: reducer; integration: 3 WS clients on 2 gateway instances, ordering, resume after disconnect, owner failover < 2 s                                    |
| **1.7** Hardening        | Rate limiting (Redis token bucket), CORS, security headers, request size limits, idempotency keys                                                                                                                                                             | Tests: limit exceeded → 429 Problem Details; idempotent POST returns same resource                                                                          |

## Phase 2 — Frontend core (calls)

| Step                          | Deliverable                                                                                                                                     | Tests / proof                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **2.1** Web app shell         | Next.js app using UI kit; app layout with Crimson Night background; nav; cinematic landing page; 404/error pages; i18n setup                    | Component tests; Playwright smoke; Lighthouse CI (perf ≥ 90, a11y ≥ 95)                                      |
| **2.2** Auth UI               | Sign in (magic link, Google, GitHub), guest join, session refresh, protected routes                                                             | E2E: sign up via Mailpit → lands on home                                                                     |
| **2.3** Home dashboard        | My rooms, create room, friends online, upcoming parties placeholder                                                                             | Component + E2E                                                                                              |
| **2.4** Pre-join              | Camera/mic preview, device pickers, speaker test, mic level meter, network check, name for guests                                               | Unit (device store), E2E with fake devices                                                                   |
| **2.5** Call room             | LiveKit connect, grid/speaker views, mic/cam toggles, active speaker ring, device switching, reconnect banner, network indicator, low-data mode | E2E: 2–3 browser contexts see/hear each other (fake media), toggle states propagate, reconnect after offline |
| **2.6** Host controls & lobby | Waiting room UI, admit/deny, mute all, kick, lock, roles menu                                                                                   | E2E: knock → admit; kicked user blocked                                                                      |
| **2.7** Realtime client       | Typed WS client (reconnect, resume, ack, offline queue) wired into Zustand stores                                                               | Unit tests with mock server; property test on ordering                                                       |

## Phase 3 — Chat

| Step                 | Deliverable                                                                                                                                                    | Tests / proof                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **3.1** Chat backend | messages (partitioned), reactions, edit/delete, idempotent persist queue, history API, typing, read state                                                      | Integration: no loss/no duplicates under reconnect; ordering; edit window |
| **3.2** Chat UI      | Virtualized list, optimistic send, retry, markdown-lite renderer (safe), mentions, spoilers, reactions, typing, unread                                         | Component tests (XSS payloads render inert), E2E chat journey             |
| **3.3** Rich chat    | GIF proxy (Tenor), attachments (storage driver: filesystem in dev, presigned R2 in prod, image re-encode), polls, link unfurl with SSRF guard, timestamp links | Integration: SSRF guard blocks private IPs; upload size/type limits       |
| **3.4** Moderation   | Slow mode, mute, profanity filter, report, block                                                                                                               | Unit + integration                                                        |

## Phase 4 — Watch together

| Step                        | Deliverable                                                                                                                                            | Tests / proof                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| **4.1** Sync engine package | Clock sync, PlaybackState math, drift policy, buffering barrier, **deterministic simulator**                                                           | Unit + fast-check: convergence < 150 ms, no oscillation, barrier never deadlocks                    |
| **4.2** Sync server         | Sync reducer in room actor, permissions, scheduled starts, member drift badges                                                                         | Integration with simulated clients                                                                  |
| **4.3** Source router       | `/sources/resolve`, site registry (remote config JSON), URL parsing for all supported sites                                                            | Table-driven unit tests for 50+ URLs                                                                |
| **4.4** YouTube Embed Sync  | IFrame API player adapter, queue + voting, theater layout, cam bubbles, reaction bursts, countdown                                                     | E2E: 3 clients stay within 300 ms through play/pause/seek                                           |
| **4.5** Direct media sync   | hls.js/native player adapter                                                                                                                           | E2E with a local test HLS stream                                                                    |
| **4.6** Cinema Screen Share | Track classes, content audio settings, `contentHint`, SVC, watch-mode jitter buffer, audio mixer + ducking, no-audio detection, DRM black-frame prompt | **Media tests**: stereo separation, `stereo=1;usedtx=0` in SDP, bitrate ≥ 120 kbps, lip-sync ±45 ms |
| **4.7** Local file mode     | File picker, captureStream publish, subtitles over data channel, host-delayed playback option                                                          | E2E with a test MP4 + SRT                                                                           |
| **4.8** Browser extension   | MV3 scaffold, background WS, adapter interface, **YouTube + Netflix adapters**, Shadow-DOM side panel (chat + cams), "Add to watchlist" button         | Adapter unit tests against saved DOM fixtures; Playwright extension tests on fixture pages          |
| **4.9** More adapters       | Prime Video, Disney+/Hotstar, JioCinema, Crunchyroll, others; remote kill switch                                                                       | Fixture tests per adapter + manual release checklist                                                |

## Phase 5 — Watchlist, Discover & recommendations

| Step                               | Deliverable                                                                                                 | Tests / proof                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **5.1** Catalog                    | TMDB client (rate-limited, cached), titles table, search, where-to-watch                                    | MSW fixture tests; quota limiter tests                        |
| **5.2** Ratings ingestion          | IMDb dataset nightly loader, OMDb lazy fetch (RT, Metacritic), `title_ratings`                              | Loader test on sample TSV; OMDb fixture tests                 |
| **5.3** Watchlists                 | Personal + room lists, votes, fractional ordering, progress auto-update from sessions                       | Integration tests                                             |
| **5.4** Discover page              | Cinematic hero, rows, rating chips, title page, filters, "Pick for tonight" UI                              | Component, visual regression, E2E, Lighthouse                 |
| **5.5** Recommender v1             | Embedding worker (MiniLM via transformers.js), pgvector, taste vectors, ranking + MMR, group recs, feedback | Unit (formula, MMR, least-misery); offline Recall/NDCG CI job |
| **5.6** Scheduling & notifications | Parties, RSVP, ICS, BullMQ reminders, email + web push                                                      | Integration with fake timers; email content via Mailpit       |

## Phase 6 — Games

| Step                             | Deliverable                                                                        | Tests / proof                                        |
| -------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **6.1** Games core + Ludo engine | Game interface, seeded CSPRNG, commit-reveal, Ludo rules                           | Unit + property tests, golden replays                |
| **6.2** Game server + Ludo UI    | Game sessions in room actor, private views, turn timers, Ludo board (SVG + Motion) | Integration; E2E seeded game                         |
| **6.3** Card games               | Colour Clash, Teen Patti (chips), Rummy                                            | Card conservation property tests, view-privacy tests |

## Phase 7 — Go Live (game streaming)

| Step                    | Deliverable                                                                                                                                                           | Tests / proof                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **7.1** In-room Go Live | Game preset (60 fps, low jitter buffer), spectator view, stream health UI                                                                                             | Media tests (fps, freezes)                                             |
| **7.2** Multistream     | Destinations CRUD (encrypted keys), LiveKit Egress → RTMP, status events                                                                                              | Integration against MediaMTX container; content-rule test              |
| **7.3** Desktop app     | Tauri shell, native capture (WGC/ScreenCaptureKit + process loopback audio), LiveKit Rust publish, scenes, mixer, clips ring buffer, local record, client-direct RTMP | Rust unit tests; packaged app smoke test in CI (Windows/macOS runners) |

## Phase 8 — Hardening & launch

| Step                          | Deliverable                                                                                                  | Tests / proof                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| **8.1** Observability         | OTel traces, Prometheus metrics, client QoE telemetry, Grafana dashboards, alerts, Sentry                    | Alert rules tested with synthetic data |
| **8.2** Performance & chaos   | k6 load tests, netem/Toxiproxy chaos runs, fixes                                                             | Targets in doc 14 §5 met               |
| **8.3** Security & a11y audit | ZAP baseline, ASVS L2 checklist, dependency/image scans, NVDA/VoiceOver pass                                 | 0 high/critical; 0 serious a11y        |
| **8.4** Deploy                | Oracle VM Compose + Caddy, Vercel, Cloudflare, backups + restore test, staging → prod pipeline with rollback | Smoke E2E against staging and prod     |
| **8.5** Post-launch           | Cloud browser (neko-style), mobile (React Native), unified stream chat, recommender stage 2, E2EE rooms      | Per-feature tests                      |

### Status (2026-12-18)

Phases 0–8.4 are built. Remaining notes:

- **7.3**: Tauri shell, FFmpeg tee pipeline (MP4 record, clip ring buffer, direct RTMP) and studio
  commands are done. Native GPU capture (WGC/ScreenCaptureKit + LiveKit Rust publish) is deferred:
  it needs a GPU and MSVC build environment. The web studio covers capture through the browser.
- **8.4**: Deploy configs are ready (`render.yaml`, `apps/web/vercel.json`, `deploy.yml`,
  `backup.yml`; see doc 20). They go live once the provider secrets are added.
- **8.5** done: E2EE rooms (LiveKit frame encryption, key in the link fragment), unified stream chat
  (Twitch, anonymous read-only), recommender stage 2 (implicit ALS, gated at 5k active users).
- **8.5** open: cloud browser (needs a dedicated server running neko/Chromium) and the React Native
  mobile app (needs a mobile toolchain). YouTube live chat needs a YouTube Data API key.

---

## Working agreement for each step

1. Re-read the relevant doc section, then write tests alongside the code (TDD for pure logic: sync engine, reducers, games, permissions, ranking).
2. Run `pnpm lint && pnpm typecheck && pnpm test` (plus integration/E2E for the area) locally.
3. Commit with a Conventional Commit message (`feat(rooms): lobby admit/deny`), push to `main`, confirm CI is green.
4. Update docs when the implementation differs from them.
