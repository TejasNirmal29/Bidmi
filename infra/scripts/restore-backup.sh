#!/bin/sh
# Bidmi — Restore from Encrypted Backup
#
# Usage:
#   BACKUP_ENCRYPTION_KEY="..." ./restore-backup.sh <backup-file>
#
# Examples:
#   BACKUP_ENCRYPTION_KEY="..." restore-backup.sh /mnt/racca-data/bidmi/backups/database/bidmi-db-20260614-020000.sql.gz.enc
#   BACKUP_ENCRYPTION_KEY="..." restore-backup.sh /mnt/racca-data/bidmi/backups/uploads/bidmi-uploads-20260614-020000.tar.gz.enc

set -eu

BACKUP_FILE="${1:-}"
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
DATA_ROOT="${DATA_ROOT:-/mnt/racca-data/bidmi}"
DB_USER="${DB_USER:-bidmi_user}"
DB_NAME="${DB_NAME:-bidmi_production}"
DB_CONTAINER="${DB_CONTAINER:-bidmi-database-1}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-${DATA_ROOT}/uploads}"

KEY_FILE=""
TEMP_DEC=""
TEMP_SQL=""

cleanup() {
  [ -n "${KEY_FILE}" ] && [ -f "${KEY_FILE}" ] && rm -f "${KEY_FILE}" || true
  [ -n "${TEMP_DEC}" ] && [ -f "${TEMP_DEC}" ] && rm -f "${TEMP_DEC}" || true
  [ -n "${TEMP_SQL}" ] && [ -f "${TEMP_SQL}" ] && rm -f "${TEMP_SQL}" || true
}
trap cleanup EXIT INT TERM

if [ -z "${BACKUP_FILE}" ]; then
  echo "Usage: BACKUP_ENCRYPTION_KEY='...' $0 <backup-file>"
  exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "Backup file not found: ${BACKUP_FILE}"
  exit 1
fi

case "${BACKUP_FILE}" in
  *bidmi-db-*)      BACKUP_TYPE="database" ;;
  *bidmi-uploads-*) BACKUP_TYPE="uploads" ;;
  *)                BACKUP_TYPE="unknown" ;;
esac

echo "Restore from backup: ${BACKUP_FILE} (type: ${BACKUP_TYPE})"

RESTORE_FILE="${BACKUP_FILE}"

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
        -in "${BACKUP_FILE}" \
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
    echo "Press Ctrl+C within 5s to abort."
    sleep 5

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
    sleep 5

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
    echo "Unknown backup type — attempting generic SQL restore"
    sleep 5
    docker exec -i "${DB_CONTAINER}" \
      psql -v ON_ERROR_STOP=1 -U "${DB_USER}" "${DB_NAME}" < "${RESTORE_FILE}"
    ;;
esac

echo "Done. Run 'docker compose up -d' in /opt/bidmi if needed."
