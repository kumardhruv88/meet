# 13 — Infrastructure, DevOps & Scaling

**Constraint:** we use only **free and open-source tools and free tiers**. Everything below runs at $0 for development and an early-stage launch. The "scale-up path" at the end lists what changes only once the product has revenue.

## 1. Environments

| Env         | Where                                                                | Purpose                                              |
| ----------- | -------------------------------------------------------------------- | ---------------------------------------------------- |
| **local**   | Developer laptop, **no Docker** (native binaries + free cloud tiers) | Day-to-day development                               |
| **CI**      | GitHub Actions (free for public repos)                               | Lint, type-check, unit/integration/e2e tests, builds |
| **staging** | Same as prod, separate subdomain                                     | Pre-release verification, E2E smoke                  |
| **prod**    | Free-tier hosts (below)                                              | Users                                                |

## 2. Local stack (lightweight, no Docker)

Docker Desktop is too heavy for the development laptop, so local development uses native single-binary tools and free cloud tiers. Containers are used **only on GitHub Actions runners and the production server**.

| Need           | Local option (default)                                                 | Notes                                                                   |
| -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Postgres 16    | **Neon free tier** dev branch (pgvector included)                      | Or native Windows installer; tests use in-process **PGlite** (WASM)     |
| Redis 7        | **Upstash free tier**                                                  | Or Memurai Developer (native Windows); unit tests use an in-memory fake |
| LiveKit        | Native `livekit-server.exe --dev` (single binary from GitHub releases) | Or LiveKit Cloud free tier                                              |
| Object storage | Local filesystem storage driver (`STORAGE_DIR`, served at `/v1/files`) | Same interface as the R2/S3 driver used in prod                         |
| Email          | Native **Mailpit** binary (fake SMTP + web UI on :8025)                | Single exe, ~20 MB RAM                                                  |
| Search (later) | Postgres full-text first; Meilisearch native binary when needed        |                                                                         |

`pnpm dev` runs web + api + worker with hot reload against these services. Connection strings live in `.env` (template in `.env.example`).

## 3. Free production hosting plan

| Component               | Free option (primary)                                                                                 | Alternative                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Web app (Next.js)       | **Vercel Hobby** (note: non-commercial)                                                               | Cloudflare Pages, Netlify free                                      |
| API + realtime + worker | **Oracle Cloud Always Free** ARM VM (4 OCPU / 24 GB RAM) with Docker Compose + **Caddy** (auto HTTPS) | Fly.io / Render free tiers (cold starts, poor fit for WebSockets)   |
| LiveKit SFU             | Self-hosted on the same Oracle VM (needs UDP ports open), or a second Always Free VM                  | **LiveKit Cloud free tier** (limited participant-minutes; zero ops) |
| TURN                    | coturn on the Oracle VM (TCP/TLS 443 fallback)                                                        | LiveKit's built-in TURN                                             |
| Postgres                | Self-hosted on the VM (with nightly `pg_dump` to R2)                                                  | **Neon** free / **Supabase** free                                   |
| Redis                   | Self-hosted on the VM                                                                                 | Upstash free                                                        |
| Object storage          | **Cloudflare R2** free (10 GB, no egress fees)                                                        | Backblaze B2 free 10 GB                                             |
| DNS / CDN / WAF         | **Cloudflare free**                                                                                   | —                                                                   |
| Email                   | **Resend** free (3k/month) or Brevo free                                                              | Gmail SMTP for dev                                                  |
| Errors                  | **Sentry** free developer plan                                                                        | GlitchTip self-hosted                                               |
| Metrics/logs            | **Grafana Cloud free** (Prometheus/Loki/Tempo)                                                        | Self-hosted Prometheus + Grafana + Loki                             |
| Uptime                  | UptimeRobot free / Upptime (GitHub Actions)                                                           | Better Stack free                                                   |
| Analytics               | PostHog free tier                                                                                     | Umami self-hosted                                                   |
| Domain                  | Free subdomain (`*.vercel.app`, DuckDNS)                                                              | Paid domain later (~$10/yr, optional)                               |
| Extension distribution  | Firefox AMO (free); Chrome Web Store needs a one-time $5 fee, so ship unpacked/dev mode until then    | Edge Add-ons (free)                                                 |
| Desktop builds          | GitHub Actions + GitHub Releases                                                                      | —                                                                   |

## 4. Production topology (free tier)

```
                 Cloudflare (DNS, TLS, WAF, CDN)
                 │                          │
        Vercel (Next.js web)       Oracle Always Free VM (Docker Compose)
                                    ├── caddy        :443  (reverse proxy, TLS)
                                    ├── api          (NestJS REST + WS)
                                    ├── worker       (BullMQ jobs)
                                    ├── livekit      :7880 + UDP 50000-60000
                                    ├── coturn       :3478 / :5349
                                    ├── postgres     (volume + nightly backup → R2)
                                    ├── redis
                                    └── node-exporter / promtail → Grafana Cloud
```

Capacity estimate for one 4-OCPU/24 GB ARM VM: about 150–250 concurrent participants with mixed content and cams (SFU forwarding is cheap; no transcoding). This is enough for beta and launch.

## 5. CI/CD (GitHub Actions)

```
on: pull_request, push(main)
jobs:
  quality:      pnpm install --frozen-lockfile → lint (eslint) → typecheck (tsc -b) → format check (prettier)
  unit:         vitest --coverage (packages + services + web), coverage gate
  integration:  GitHub service containers (postgres, redis, livekit-dev) → api integration tests
  e2e:          services started on the runner → Playwright (Chromium, Firefox, WebKit) with fake media devices
  security:     gitleaks, pnpm audit, CodeQL, Trivy (images)
  build:        web (next build), api (docker build), extension (zip), desktop (tauri, on tags)
  deploy:       main → staging (auto); tag v* → prod (manual approval)
```

- Branch protection on `main`: required checks green.
- Conventional Commits + changesets → semantic versioning + changelog.
- Deploy to the VM: GitHub Actions builds multi-arch images → GHCR (free) → SSH `docker compose pull && up -d` with health-check gating and automatic rollback to the previous tag.
- Database migrations: `prisma migrate deploy` runs as a pre-deploy step. Migrations must be backward compatible (expand → migrate → contract).

## 6. Observability

| Signal     | What                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metrics    | API latency/error rate (RED), WS connections, room actors, Redis/Postgres health, LiveKit metrics (`/metrics`: rooms, tracks, packet loss, NACKs) |
| Client QoE | `getStats()` digests (doc 05 §8): freeze rate, audio concealment, RTT, sync drift. Sent to the API, aggregated into Prometheus histograms         |
| Logs       | Pino JSON → Loki, with `traceId`, `roomId`, `userId` (hashed)                                                                                     |
| Traces     | OpenTelemetry → Tempo (join flow, message pipeline)                                                                                               |
| Alerts     | API 5xx > 1 % 5 min; WS disconnect spike; content audio concealment p95 > 1 %; sync drift p95 > 250 ms; disk > 80 %; backup failure               |

## 7. Backups & DR

- Postgres: nightly `pg_dump` → R2 (30-day retention), weekly restore test in CI (automated).
- Redis: ephemeral by design (room state is reconstructible); AOF on for queues.
- RPO 24 h / RTO 2 h on the free tier; improves with managed Postgres PITR later.

## 8. Scale-up path (when revenue allows)

| Trigger                       | Change                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| > 200 concurrent participants | Second SFU VM + LiveKit multi-node (Redis-coordinated); geo-DNS                      |
| > 1k concurrent               | Move to Kubernetes (k3s on VMs keeps cost low), HPA for API/WS, dedicated TURN nodes |
| Multi-region users            | LiveKit regions + cascading (doc 04 §6)                                              |
| Chat > 1B rows                | Move messages to ScyllaDB                                                            |
| Cloud browser demand          | GPU nodes pool, pay-per-use, metered for Pro users                                   |
