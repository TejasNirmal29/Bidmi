# =============================================================================
# Stage 1: deps — install ALL deps + generate Prisma client
# Cached unless package*.json or prisma/schema.prisma changes
# =============================================================================
FROM node:24-slim AS deps

RUN apt-get update && apt-get install -y --no-install-recommends \
  openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/package*.json ./
COPY backend/prisma       ./prisma/

RUN --mount=type=cache,target=/root/.npm \
  npm ci --no-audit --no-fund

RUN npx prisma generate


# =============================================================================
# Stage 2: builder — compile TypeScript via esbuild
# =============================================================================
FROM deps AS builder

COPY backend/ ./
COPY data/ /data/

RUN npm run build:production


# =============================================================================
# Stage 3: pruner — strip devDependencies before copying to runtime
# =============================================================================
FROM builder AS pruner

RUN npm prune --omit=dev


# =============================================================================
# Stage 4: production — minimal, hardened runtime image
# =============================================================================
FROM node:24-slim AS production

# openssl   → required by Prisma query engine at runtime
# dumb-init → PID 1 proxy: forwards SIGTERM to Node so graceful shutdown fires
# wget      → used by healthcheck to probe /api/v1/health endpoint
RUN apt-get update && apt-get install -y --no-install-recommends \
  openssl \
  dumb-init \
  wget \
  && rm -rf /var/lib/apt/lists/*

# ── Environment ──────────────────────────────────────────────────────────────
ENV NODE_ENV=production \
  TZ=UTC \
  PORT=8000 \
  UPLOAD_BASE_DIR=/data/uploads \
  PRISMA_TELEMETRY_INFORMATION=false \
  NODE_OPTIONS="--enable-source-maps"

WORKDIR /app

# ── Application files ────────────────────────────────────────────────────────
COPY --from=pruner /app/package*.json ./
COPY --from=pruner /app/node_modules  ./node_modules
COPY --from=pruner /app/dist          ./dist
COPY --from=pruner /app/prisma        ./prisma
COPY --from=pruner /app/prisma.config.ts ./prisma.config.ts

# ── Runtime directories (owned before dropping privileges) ───────────────────
RUN mkdir -p /data/uploads /app/logs

# ── Non-root user ────────────────────────────────────────────────────────────
RUN groupadd --system --gid 1001 appgroup \
  && useradd  --system --uid 1001 --gid appgroup --no-create-home appuser \
  && chown -R appuser:appgroup /app /data/uploads

USER appuser

# ── Networking ───────────────────────────────────────────────────────────────
EXPOSE 8000

# ── Health check (no extra tools needed — Node 18+ has native fetch) ─────────
HEALTHCHECK \
  --interval=30s \
  --timeout=5s \
  --start-period=45s \
  --retries=3 \
  CMD node -e "\
  fetch('http://127.0.0.1:8000/api/v1/health') \
  .then(r => { if (!r.ok) process.exit(1); }) \
  .catch(() => process.exit(1)); \
  "

# ── Entrypoint ───────────────────────────────────────────────────────────────
ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "run", "start:docker"]
