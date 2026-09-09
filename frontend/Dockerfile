# ─────────────────────────────────────────────────────────
# Bidmi Frontend — Multi-stage Dockerfile
# React / Vite → Nginx static serving
# Build arg: VITE_BASE_URL=https://bidmi.raccainfotech.com/api/v1
#
# Build context MUST be the repo root (not ./frontend):
#   docker build -f frontend/Dockerfile --build-arg VITE_BASE_URL=... .
# Requires shared/contracts (Vite alias @contracts → ../shared/contracts).
# ─────────────────────────────────────────────────────────

# ── Stage 1: Build ───────────────────────────────────
FROM node:24-alpine AS builder

WORKDIR /app

# Install deps first (layer cache)
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund

# App source + shared contracts (Vite alias: ../shared/contracts)
COPY frontend/ ./
COPY shared/ /shared/

# VITE_BASE_URL is the only build-time env var the frontend needs.
# It is injected by GitHub Actions as a --build-arg.
ARG VITE_BASE_URL
ENV VITE_BASE_URL=$VITE_BASE_URL

RUN npm run build
# Vite output goes to /app/dist

# ── Stage 2: Production (Nginx) ──────────────────────
FROM nginx:1.25-alpine AS production

COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

RUN rm -rf /usr/share/nginx/html/*
COPY --from=builder /app/dist /usr/share/nginx/html

# Non-root nginx
RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
  && chown -R appuser:appgroup /usr/share/nginx/html \
  && chown -R appuser:appgroup /var/cache/nginx \
  && chown -R appuser:appgroup /var/log/nginx \
  && touch /var/run/nginx.pid \
  && chown -R appuser:appgroup /var/run/nginx.pid

USER appuser

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://localhost/health || exit 1

CMD ["nginx", "-g", "daemon off;"]
