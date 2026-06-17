#!/usr/bin/env bash
# Validate .env.production parses with docker compose (same layout as /opt/bidmi).
# Usage: validate-env-production.sh <path-to-env-file>
set -euo pipefail

ENV_SRC="${1:?path to .env.production required}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_NAME=".env.production"
ENV_DEST="${COMPOSE_DIR}/${ENV_NAME}"

if [ ! -f "${COMPOSE_DIR}/docker-compose.yml" ]; then
  echo "ERROR: ${COMPOSE_DIR}/docker-compose.yml not found" >&2
  exit 1
fi

if [ ! -f "$ENV_SRC" ] || [ ! -s "$ENV_SRC" ]; then
  echo "ERROR: env file missing or empty: ${ENV_SRC}" >&2
  exit 1
fi

abs_path() {
  local p="$1"
  if command -v realpath >/dev/null 2>&1; then
    realpath "$p"
  else
    (cd "$(dirname "$p")" && printf '%s/%s\n' "$(pwd)" "$(basename "$p")")
  fi
}

SRC_ABS="$(abs_path "$ENV_SRC")"
DEST_ABS="$(abs_path "$ENV_DEST")"
TEMP_COPY=false

if [ "$SRC_ABS" != "$DEST_ABS" ]; then
  cp "$ENV_SRC" "$ENV_DEST"
  TEMP_COPY=true
fi

cleanup() {
  if [ "$TEMP_COPY" = true ]; then
    rm -f "$ENV_DEST"
  fi
}
trap cleanup EXIT

echo "Validating compose env (${ENV_DEST})..."
docker compose --project-directory "${COMPOSE_DIR}" --env-file "${ENV_NAME}" config >/dev/null
echo "docker compose env parse OK"
