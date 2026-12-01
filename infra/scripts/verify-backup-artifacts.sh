#!/usr/bin/env bash
# Read-only integrity check for an encrypted DB dump and uploads archive.
# The decryption key is consumed directly from the environment and never printed
# or copied into a temporary file (portable across POSIX and Windows shells).
set -euo pipefail
umask 077

DB_FILE="${1:-}"
UPLOADS_FILE="${2:-}"
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
if [[ -z "$DB_FILE" || -z "$UPLOADS_FILE" || -z "$BACKUP_ENCRYPTION_KEY" ]]; then
  echo "Usage: BACKUP_ENCRYPTION_KEY=<secret> $0 <database.sql.gz.enc> <uploads.tar.gz.enc>" >&2
  exit 2
fi
for file in "$DB_FILE" "$UPLOADS_FILE" "$DB_FILE.sha256" "$UPLOADS_FILE.sha256"; do
  [[ -f "$file" && -s "$file" ]] || { echo "Backup artifact or checksum sidecar is missing/empty" >&2; exit 1; }
done

DB_GZ="$(mktemp "${TMPDIR:-/tmp}/bidmi-db-XXXXXX")"
UPLOADS_GZ="$(mktemp "${TMPDIR:-/tmp}/bidmi-uploads-XXXXXX")"
cleanup() { rm -f "$DB_GZ" "$UPLOADS_GZ"; }
trap cleanup EXIT INT TERM
chmod 600 "$DB_GZ" "$UPLOADS_GZ"

verify_hash() {
  file="$1"
  sidecar="$file.sha256"
  expected_name="$(basename "$file")"
  [ "$(wc -l < "$sidecar")" -eq 1 ] || { echo "Backup checksum sidecar is malformed" >&2; exit 1; }
  read -r recorded_hash recorded_name extra < "$sidecar" || { echo "Backup checksum sidecar is malformed" >&2; exit 1; }
  recorded_name="${recorded_name#\*}"
  [ -z "${extra:-}" ] && [ "$recorded_name" = "$expected_name" ] && [ "${#recorded_hash}" -eq 64 ] \
    || { echo "Backup checksum sidecar is malformed" >&2; exit 1; }
  case "$recorded_hash" in *[!a-fA-F0-9]*) echo "Backup checksum sidecar is malformed" >&2; exit 1 ;; esac
  (
    cd "$(dirname "$file")"
    sha256sum --check --status "$(basename "$sidecar")"
  ) || { echo "Backup checksum verification failed" >&2; exit 1; }
}
verify_hash "$DB_FILE"
verify_hash "$UPLOADS_FILE"

openssl enc -d -aes-256-cbc -salt -in "$DB_FILE" -out "$DB_GZ" \
  -pass env:BACKUP_ENCRYPTION_KEY -md sha256 -pbkdf2 -iter 1000000 >/dev/null 2>&1 \
  || { echo "Database backup decryption failed" >&2; exit 1; }
gzip -t "$DB_GZ" || { echo "Database backup gzip integrity check failed" >&2; exit 1; }
dump_header="$(gzip -dc "$DB_GZ" | sed -n '2p')"
[[ "$dump_header" == "-- PostgreSQL database dump" ]] || { echo "Database backup is not a plain pg_dump archive" >&2; exit 1; }

openssl enc -d -aes-256-cbc -salt -in "$UPLOADS_FILE" -out "$UPLOADS_GZ" \
  -pass env:BACKUP_ENCRYPTION_KEY -md sha256 -pbkdf2 -iter 1000000 >/dev/null 2>&1 \
  || { echo "Uploads backup decryption failed" >&2; exit 1; }
gzip -t "$UPLOADS_GZ" || { echo "Uploads backup gzip integrity check failed" >&2; exit 1; }
tar -tzf "$UPLOADS_GZ" >/dev/null || { echo "Uploads backup archive integrity check failed" >&2; exit 1; }
unset BACKUP_ENCRYPTION_KEY

echo "Database and uploads backup hashes, decryption, gzip, and archive checks passed. No database was contacted or modified."
