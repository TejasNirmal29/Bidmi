#!/bin/sh
# Restore an encrypted Bidmi SQL dump only into an existing, empty, disposable
# PostgreSQL database on loopback. This script never creates or drops a DB.
set -eu
umask 077

BACKUP_FILE="${1:-}"
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
PGHOST="${PGHOST:-}"
PGPORT="${PGPORT:-}"
PGDATABASE="${PGDATABASE:-}"
PGUSER="${PGUSER:-}"
PGPASSWORD="${PGPASSWORD:-}"

fail() { echo "[isolated-restore] ERROR: $1" >&2; exit 1; }
case "$BACKUP_FILE" in
  *bidmi-db-*.sql.gz.enc) ;;
  *) fail "expected an encrypted Bidmi database dump (.sql.gz.enc)" ;;
esac
[ -f "$BACKUP_FILE" ] && [ -s "$BACKUP_FILE" ] || fail "backup file is missing or empty"
[ -f "$BACKUP_FILE.sha256" ] && [ -s "$BACKUP_FILE.sha256" ] || fail "checksum sidecar is missing or empty"
[ -n "$BACKUP_ENCRYPTION_KEY" ] || fail "BACKUP_ENCRYPTION_KEY is required"
case "$PGHOST" in 127.0.0.1|::1) ;; *) fail "PGHOST must be a literal loopback address" ;; esac
case "$PGDATABASE" in bidmi_restore_test_????????????????????????????????) ;;
  *) fail "PGDATABASE must be a uniquely generated bidmi_restore_test_<32-hex-id> name" ;;
esac
case "${PGDATABASE#bidmi_restore_test_}" in *[!a-fA-F0-9]*) fail "PGDATABASE must use a generated hexadecimal test id" ;; esac
case "$PGPORT" in ''|*[!0-9]*) fail "PGPORT must be a numeric disposable port" ;; esac
[ "$PGPORT" -ge 49152 ] && [ "$PGPORT" -le 65535 ] || fail "PGPORT must be in the dynamic/private range 49152..65535"
[ -n "$PGUSER" ] && [ -n "$PGPASSWORD" ] || fail "PGUSER and PGPASSWORD environment values are required"

for tool in sha256sum openssl gzip psql; do command -v "$tool" >/dev/null 2>&1 || fail "required tool unavailable: $tool"; done

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bidmi-restore-test.XXXXXX")"
chmod 700 "$TMP_DIR"
DB_GZ="$TMP_DIR/database.sql.gz"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT HUP INT TERM

SIDECAR="$BACKUP_FILE.sha256"
SIDECAR_NAME="$(basename "$BACKUP_FILE")"
[ "$(wc -l < "$SIDECAR")" -eq 1 ] || fail "backup checksum sidecar is malformed"
read -r RECORDED_HASH RECORDED_NAME EXTRA < "$SIDECAR" || fail "backup checksum sidecar is malformed"
RECORDED_NAME="${RECORDED_NAME#\*}"
[ -z "${EXTRA:-}" ] && [ "$RECORDED_NAME" = "$SIDECAR_NAME" ] && [ "${#RECORDED_HASH}" -eq 64 ] || fail "backup checksum sidecar is malformed"
case "$RECORDED_HASH" in *[!a-fA-F0-9]*) fail "backup checksum sidecar is malformed" ;; esac
(
  cd "$(dirname "$BACKUP_FILE")"
  sha256sum --check --status "$(basename "$SIDECAR")"
) || fail "backup checksum verification failed"
openssl enc -d -aes-256-cbc -salt -in "$BACKUP_FILE" -out "$DB_GZ" \
  -pass env:BACKUP_ENCRYPTION_KEY -md sha256 -pbkdf2 -iter 1000000 >/dev/null 2>&1 \
  || fail "backup decryption failed"
unset BACKUP_ENCRYPTION_KEY
gzip -t "$DB_GZ" || fail "backup gzip integrity check failed"
[ "$(gzip -dc "$DB_GZ" | sed -n '2p')" = "-- PostgreSQL database dump" ] || fail "backup is not a plain pg_dump archive"

export PGPASSWORD
# Refuse user objects in every schema, including an otherwise empty custom
# schema. Never drop, truncate, or overwrite objects.
OBJECTS="$(psql -X -v ON_ERROR_STOP=1 -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Atqc \
  "SELECT
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_' AND c.relkind IN ('r','p','v','m','S','f','i','I'))
    + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_collation x JOIN pg_namespace n ON n.oid=x.collnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_operator x JOIN pg_namespace n ON n.oid=x.oprnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_opclass x JOIN pg_namespace n ON n.oid=x.opcnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_conversion x JOIN pg_namespace n ON n.oid=x.connamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_ts_config x JOIN pg_namespace n ON n.oid=x.cfgnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_ts_dict x JOIN pg_namespace n ON n.oid=x.dictnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_ts_parser x JOIN pg_namespace n ON n.oid=x.prsnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_ts_template x JOIN pg_namespace n ON n.oid=x.tmplnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
    + (SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','public') AND nspname !~ '^pg_');")" \
  || fail "could not inspect disposable target database"
case "$OBJECTS" in ''|*[!0-9]*) fail "could not validate target schema state" ;; esac
[ "$OBJECTS" -eq 0 ] || fail "target database is not empty; no restore was attempted"

if ! gzip -dc "$DB_GZ" | psql -X -v ON_ERROR_STOP=1 -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE"; then
  fail "restore failed; target may be partially populated and must be discarded by the disposable test harness"
fi
echo "[isolated-restore] verified backup restored into empty loopback disposable database ${PGDATABASE}; no existing schema was dropped or overwritten"
