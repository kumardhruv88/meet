# 20 · Deployment (Render + Vercel + Cloudflare)

Everything builds on the providers' servers. Nothing needs Docker or other heavy tools on a laptop.

| Piece          | Where                                    | Config                                   |
| -------------- | ---------------------------------------- | ---------------------------------------- |
| API (NestJS)   | Render web service (Docker)              | `render.yaml`, `services/api/Dockerfile` |
| Postgres       | Neon (free tier)                         | `DATABASE_URL`, `DIRECT_DATABASE_URL`    |
| Redis          | Render Key Value                         | `render.yaml` → `REDIS_URL`              |
| Web (Next.js)  | Vercel                                   | `apps/web/vercel.json`                   |
| Files, backups | Cloudflare R2                            | `R2_*` env vars                          |
| Calls, Go Live | LiveKit Cloud (free tier) or self-hosted | `LIVEKIT_*` env vars                     |

## 1. API on Render

1. Render → **New → Blueprint** → pick this repo. Render reads `render.yaml` and creates
   `watchalong-api` and `watchalong-kv`.
2. Fill the `sync: false` values when asked:
   - `DATABASE_URL`: Neon's pooled connection string (host ends in `-pooler`).
   - `DIRECT_DATABASE_URL`: Neon's direct connection string, used by migrations.
   - `JWT_PRIVATE_KEY`: an EC P-256 key in PKCS#8 PEM. Generate it in the Render shell or any
     Linux box: `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256`. Paste it with
     its newlines, or with each newline written as `\n`.
   - `APP_URL`: the Vercel URL, for example `https://watchalong.vercel.app`.
   - `API_URL`: this service's URL, for example `https://watchalong-api.onrender.com`.
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` from LiveKit Cloud.
   - `R2_*` and `STORAGE_PUBLIC_URL` from Cloudflare R2.
   - SMTP for magic links (Brevo, Resend or Zoho free tiers all work over port 587).
   - OAuth, TMDB, OMDb and Tenor keys are optional; their features switch off without them.
3. Migrations run as the pre-deploy command, so a failed migration never goes live.
4. Health check: `/ready` (Postgres + Redis). `/health` is liveness only.

Create the Neon project in the region closest to the API (Singapore) to keep query latency low.

## 2. Web on Vercel

1. Vercel → **Add New Project** → this repo → **Root Directory: `apps/web`**. `vercel.json`
   installs and builds from the monorepo root.
2. Environment variables:
   - `NEXT_PUBLIC_API_URL` = the Render API URL
   - `NEXT_PUBLIC_SENTRY_DSN` (optional)
   - `NEXT_PUBLIC_EXTENSION_URL` (optional, the Chrome Web Store link)
3. Set the API's `APP_URL` to the final Vercel domain so CORS and cookies match.

## 3. Pipeline (`.github/workflows/deploy.yml`)

When CI goes green on `main`, the pipeline deploys staging, smoke-tests it (`scripts/smoke.sh`),
then deploys production. If production's smoke test fails, the API rolls back to the previous
live deploy through the Render API. Until these are set, every step is skipped with a notice:

| Environment (GitHub → Settings → Environments) | Secrets                                    | Variables            |
| ---------------------------------------------- | ------------------------------------------ | -------------------- |
| `staging`, `production`                        | `RENDER_DEPLOY_HOOK`, `VERCEL_DEPLOY_HOOK` | `API_URL`, `WEB_URL` |
| `production`                                   | `RENDER_API_KEY` (for rollback)            | `RENDER_SERVICE_ID`  |

Add required reviewers to `production` for a manual promotion gate. If you deploy straight from
Render's and Vercel's Git integrations instead, turn off auto-deploy in one place, not both.

## 4. Backups (`.github/workflows/backup.yml`)

Nightly `pg_dump` (custom format) to R2, 30-day retention. Each new dump is restored into a
scratch Postgres and checked. Secrets: `BACKUP_DATABASE_URL` (direct URL), `R2_ACCOUNT_ID`,
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET`. A failed run emails the repo
owner (GitHub's default notification). The Prometheus `BackupFailed` alert applies only to
self-hosted setups whose job writes the textfile metric.

## 5. Monitoring (optional)

- Errors: set `SENTRY_DSN` (API) and `NEXT_PUBLIC_SENTRY_DSN` (web). The Sentry free tier is enough.
- Metrics: Grafana Cloud's free tier can scrape `/metrics` with `METRICS_TOKEN` as a bearer token.
  Import `infra/grafana/dashboards/*.json` and load `infra/prometheus/alerts.yml`.
- Traces: set `OTEL_EXPORTER_OTLP_ENDPOINT` to Grafana Cloud's OTLP gateway.
