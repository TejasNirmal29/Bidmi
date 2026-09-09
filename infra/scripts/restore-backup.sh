#!/bin/sh
# Bidmi — Restore from Encrypted Backup
#
# Usage:
#   BACKUP_ENCRYPTION_KEY="..." ./restore-backup.sh <backup-file>
#
# CI / non-interactive:
#   SKIP_RESTORE_COUNTDOWN=1 RESTORE_VIA_BACKUP_CONTAINER=1 BACKUP_CONTAINER=...
#
# Examples:
#   BACKUP_ENCRYPTION_KEY="..." restore-backup.sh /mnt/racca-data/bidmi/backups/database/bidmi-db-20260614-020000.sql.gz.enc

set -eu

BACKUP_FILE="${1:-}"
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
DATA_ROOT="${DATA_ROOT:-/mnt/racca-data/bidmi}"
DB_USER="${DB_USER:-bidmi_user}"
DB_NAME="${DB_NAME:-bidmi_production}"
DB_CONTAINER="${DB_CONTAINER:-bidmi-database-1}"
BACKUP_CONTAINER="${BACKUP_CONTAINER:-}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-${DATA_ROOT}/uploads}"
SKIP_RESTORE_COUNTDOWN="${SKIP_RESTORE_COUNTDOWN:-0}"
RESTORE_VIA_BACKUP_CONTAINER="${RESTORE_VIA_BACKUP_CONTAINER:-0}"

KEY_FILE=""
TEMP_DEC=""
TEMP_SQL=""
TEMP_SRC=""

cleanup() {
  [ -n "${KEY_FILE}" ] && [ -f "${KEY_FILE}" ] && rm -f "${KEY_FILE}" || true
  [ -n "${TEMP_DEC}" ] && [ -f "${TEMP_DEC}" ] && rm -f "${TEMP_DEC}" || true
  [ -n "${TEMP_SQL}" ] && [ -f "${TEMP_SQL}" ] && rm -f "${TEMP_SQL}" || true
  [ -n "${TEMP_SRC}" ] && [ -f "${TEMP_SRC}" ] && rm -f "${TEMP_SRC}" || true
}
trap cleanup EXIT INT TERM

countdown() {
  if [ "${SKIP_RESTORE_COUNTDOWN}" = "1" ]; then
    echo "Skipping restore countdown (SKIP_RESTORE_COUNTDOWN=1)."
    return
  fi
  echo "Press Ctrl+C within 5s to abort."
  sleep 5
}

reset_public_schema() {
  docker exec "${DB_CONTAINER}" \
    psql -v ON_ERROR_STOP=1 -U "${DB_USER}" "${DB_NAME}" \
    -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO \"${DB_USER}\"; GRANT ALL ON SCHEMA public TO public;"
}

# Host backups are often mode 750 owned by the backup container user.
# Prefer reading via the backup container when the host cannot open the file.
materialize_backup_readable() {
  src="$1"
  basename_src="$(basename "${src}")"

  if [ -r "${src}" ]; then
    echo "${src}"
    return 0
  fi

  if [ "${RESTORE_VIA_BACKUP_CONTAINER}" = "1" ] || [ -n "${BACKUP_CONTAINER}" ]; then
    container="${BACKUP_CONTAINER}"
    if [ -z "${container}" ]; then
      echo "Backup not readable on host (${src}); set BACKUP_CONTAINER."
      exit 1
    fi
    TEMP_SRC="$(mktemp /tmp/restore-src.XXXXXX)"
    chmod 600 "${TEMP_SRC}"
    echo "Copying ${basename_src} from backup container ${container} (host file not readable)..."
    if docker exec "${container}" cat "/backups/database/${basename_src}" > "${TEMP_SRC}" 2>/dev/null; then
      :
    elif docker exec "${container}" cat "/backups/uploads/${basename_src}" > "${TEMP_SRC}" 2>/dev/null; then
      :
    elif docker exec "${container}" cat "/backups/${basename_src}" > "${TEMP_SRC}" 2>/dev/null; then
      :
    else
      echo "Could not read backup from container ${container}"
      exit 1
    fi
    echo "${TEMP_SRC}"
    return 0
  fi

  echo "Backup file not readable: ${src}"
  echo "Fix host permissions or set RESTORE_VIA_BACKUP_CONTAINER=1 and BACKUP_CONTAINER=<name>."
  exit 1
}

if [ -z "${BACKUP_FILE}" ]; then
  echo "Usage: BACKUP_ENCRYPTION_KEY='...' $0 <backup-file>"
  exit 1
fi

if [ ! -e "${BACKUP_FILE}" ] && [ "${RESTORE_VIA_BACKUP_CONTAINER}" != "1" ] && [ -z "${BACKUP_CONTAINER}" ]; then
  echo "Backup file not found: ${BACKUP_FILE}"
  exit 1
fi

case "${BACKUP_FILE}" in
  *bidmi-db-*)      BACKUP_TYPE="database" ;;
  *bidmi-uploads-*) BACKUP_TYPE="uploads" ;;
  *)                BACKUP_TYPE="unknown" ;;
esac

echo "Restore from backup: ${BACKUP_FILE} (type: ${BACKUP_TYPE})"

READABLE_SRC="$(materialize_backup_readable "${BACKUP_FILE}")"
RESTORE_FILE="${READABLE_SRC}"

case "${BACKUP_FILE}" in
  *.enc)
    if [ -z "${BACKUP_ENCRYPTION_KEY}" ]; then
      echo "Backup is encrypted but BACKUP_ENCRYPTION_KEY is not set"
      exit 1
    fi

    KEY_FILE="$(mktemp /tmp/restore-key.XXXXXX)"
    chmod 600 "${KEY_FILE}"
    printf '%s' "${BACKUP_ENCRYPTION_KEY}" > "${KEY_FILE}"

    TEMP_DEC="$(mktemp /tmp/restore-dec.XXXXXX)"
    chmod 600 "${TEMP_DEC}"

    if ! openssl enc -d -aes-256-cbc \
        -in "${READABLE_SRC}" \
        -out "${TEMP_DEC}" \
        -pass "file:${KEY_FILE}" \
        -md sha256 -pbkdf2 -iter 1000000; then
      echo "Decryption failed"
      exit 1
    fi

    RESTORE_FILE="${TEMP_DEC}"
    ;;
esac

if [ "${BACKUP_TYPE}" != "uploads" ] && gzip -t "${RESTORE_FILE}" >/dev/null 2>&1; then
  TEMP_SQL="$(mktemp /tmp/restore-sql.XXXXXX)"
  chmod 600 "${TEMP_SQL}"
  gunzip -c "${RESTORE_FILE}" > "${TEMP_SQL}"
  RESTORE_FILE="${TEMP_SQL}"
fi

case "${BACKUP_TYPE}" in
  database)
    echo "Restoring database ${DB_NAME} into ${DB_CONTAINER}..."
    countdown

    echo "Dropping and recreating public schema for a clean restore..."
    if ! reset_public_schema; then
      echo "Failed to reset public schema before restore"
      exit 1
    fi

    if ! docker exec -i "${DB_CONTAINER}" \
        psql -v ON_ERROR_STOP=1 -U "${DB_USER}" "${DB_NAME}" < "${RESTORE_FILE}"; then
      echo "Database restore failed"
      exit 1
    fi
    echo "Database restore complete"
    ;;

  uploads)
    RESTORE_DIR="$(dirname "${RESTORE_FILE}")"
    RESTORE_NAME="$(basename "${RESTORE_FILE}")"
    echo "Restoring uploads into ${UPLOADS_VOLUME}..."
    countdown

    if gzip -t "${RESTORE_FILE}" >/dev/null 2>&1; then
      TAR_FLAG="-xzf"
    else
      TAR_FLAG="-xf"
    fi

    if ! docker run --rm \
      -v "${UPLOADS_VOLUME}:/uploads" \
      -v "${RESTORE_DIR}:/restore:ro" \
      alpine:3.20 \
      sh -c "tar ${TAR_FLAG} /restore/${RESTORE_NAME} -C /uploads"; then
      echo "Uploads restore failed"
      exit 1
    fi
    echo "Uploads restore complete"
    ;;

  *)
    echo "Unknown backup type — attempting generic SQL restore after schema reset"
    countdown
    reset_public_schema
    docker exec -i "${DB_CONTAINER}" \
      psql -v ON_ERROR_STOP=1 -U "${DB_USER}" "${DB_NAME}" < "${RESTORE_FILE}"
    ;;
esac

echo "Done. Run 'docker compose up -d' in /opt/bidmi if needed."
