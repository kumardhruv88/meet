# syntax=docker/dockerfile:1.7
# WatchAlong API image (docs/13 §3). Built by Render or CI, never needed locally.
# Build context is the repo root:  docker build -f services/api/Dockerfile .

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@watchalong/api...
# Self-contained production trees: the API, and the db package with the Prisma CLI for migrations.
RUN pnpm --filter @watchalong/api deploy --prod --legacy /out/api \
 && pnpm --filter @watchalong/db deploy --legacy /out/migrate \
 && cp -r packages/db/prisma packages/db/prisma.config.ts /out/migrate/

FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production
# Upgrade the base image's packages too, so fixed CVEs don't wait for a new node tag.
# The API runs on node alone: npm and corepack (and their bundled deps) are removed.
RUN apt-get update && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY --from=build --chown=node:node /out/api /app
COPY --from=build --chown=node:node /out/migrate /migrate
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "./dist/observability/instrument.js", "dist/main.js"]
