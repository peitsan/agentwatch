# AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
#
# Multi-stage build for the Self-host relay image. The relay itself is a
# Cloudflare Worker (see src/index.ts); for self-host we wrap the same
# source in a Node 22 entry that simulates the Workers fetch handler over
# HTTP. The real Node entry lands in v0.2.
#
# v0.1 α: stage 2 just echoes a placeholder so `docker compose up` is
# smokeable end-to-end. Replace with `node dist/relay.js` once the Node
# server is implemented.

# ---- stage 1: build --------------------------------------------------------
FROM node:25-alpine AS build
WORKDIR /app

# Copy only manifest first for layer caching.
COPY package.json package.json
# v0.1 α: no install needed (no deps). Real build will `npm ci`.
# RUN npm ci

COPY tsconfig.json tsconfig.json
COPY src ./src
COPY worker-configuration.d.ts ./worker-configuration.d.ts

# Type-check + bundle. v0.1 α skips emit; v0.2 will use wrangler's
# `deploy --outdir=dist` or esbuild to produce dist/relay.js.
# RUN npx tsc --noEmit
# RUN npx wrangler deploy --outdir=dist --dry-run --out=dist

# ---- stage 2: runtime ------------------------------------------------------
FROM node:25-alpine AS run
WORKDIR /app

# Run as non-root.
RUN addgroup -S agentwatch && adduser -S agentwatch -G agentwatch

COPY --from=build /app /app

USER agentwatch

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

# v0.1 α placeholder: this command should be `node dist/relay.js`. The
# v0.1 α scaffold does not ship a real Node entry; the container exists
# so docker compose is end-to-end smokeable.
CMD ["node", "-e", "console.log('AgentWatch relay v0.1 α — Node entry not yet implemented')"]

# v0.1 α healthcheck probes /healthz once the Node entry lands. Until then
# the binary exits immediately, so we point HEALTHCHECK at `true` to keep
# Docker happy.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD true
