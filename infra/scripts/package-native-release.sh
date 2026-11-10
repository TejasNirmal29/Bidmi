#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  echo "Usage: sh infra/scripts/package-native-release.sh /opt/bidmi/releases/<release-id>" >&2
  exit 2
fi

RELEASE_DIR="$1"
case "$RELEASE_DIR" in
  /opt/bidmi/releases/*) ;;
  *) echo "Release directory must be a new child of /opt/bidmi/releases" >&2; exit 2 ;;
esac
[ ! -e "$RELEASE_DIR" ] || { echo "Release directory already exists; refusing to overwrite it" >&2; exit 1; }

SOURCE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
for item in \
  backend/dist/index.mjs \
  backend/dist/email-outbox-worker.mjs \
  backend/node_modules \
  backend/package.json \
  backend/package-lock.json \
  backend/prisma.config.ts \
  backend/prisma/schema.prisma \
  backend/prisma/migrations \
  backend/prisma/generated \
  frontend/dist/index.html; do
  [ -e "$SOURCE_ROOT/$item" ] || { echo "Required build artifact is missing: $item" >&2; exit 1; }
done

mkdir -p "$RELEASE_DIR/backend/dist" "$RELEASE_DIR/backend/prisma" "$RELEASE_DIR/frontend"
cp "$SOURCE_ROOT/backend/dist/index.mjs" "$RELEASE_DIR/backend/dist/"
cp "$SOURCE_ROOT/backend/dist/email-outbox-worker.mjs" "$RELEASE_DIR/backend/dist/"
cp -a "$SOURCE_ROOT/backend/node_modules" "$RELEASE_DIR/backend/"
cp "$SOURCE_ROOT/backend/package.json" "$SOURCE_ROOT/backend/package-lock.json" "$RELEASE_DIR/backend/"
cp "$SOURCE_ROOT/backend/prisma.config.ts" "$RELEASE_DIR/backend/"
cp "$SOURCE_ROOT/backend/prisma/schema.prisma" "$RELEASE_DIR/backend/prisma/"
cp -a "$SOURCE_ROOT/backend/prisma/migrations" "$SOURCE_ROOT/backend/prisma/generated" "$RELEASE_DIR/backend/prisma/"
cp -a "$SOURCE_ROOT/frontend/dist" "$RELEASE_DIR/frontend/"

echo "Native release artifacts packaged at $RELEASE_DIR"
echo "Test fixtures, sandbox launchers, development env files, and seed executable were not packaged."
