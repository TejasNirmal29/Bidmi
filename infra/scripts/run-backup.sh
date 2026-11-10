#!/bin/sh

set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/uploads}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
BACKUP_OFFSITE_REMOTE="${BACKUP_OFFSITE_REMOTE:-}"
RCLONE_CONFIG_B64="${RCLONE_CONFIG_B64:-}"
BACKUP_ENCRYPTION_KEY="${BACKUP_ENCRYPTION_KEY:-}"
BACKUP_PROTECT_MODE="${BACKUP_PROTECT_MODE:-immutable}"
DB_HOST="${DB_HOST:-database}"
DB_PORT="${DB_PORT:-5432}"

IMMUTABLE_SUPPORTED="false"

check_immutable_support() {
  if [ "${BACKUP_PROTECT_MODE}" != "immutable" ]; then
    return 0
  fi

  if ! command -v chattr >/dev/null 2>&1 || ! command -v lsattr >/dev/null 2>&1; then
    echo "[backup] WARN: chattr/lsattr unavailable, continuing without immutable protection"
    BACKUP_PROTECT_MODE="none"
    return 0
  fi

  PROBE_FILE="${BACKUP_DIR}/.immutable-probe"
  rm -f "${PROBE_FILE}" 2>/dev/null || true
  : > "${PROBE_FILE}" 2>/dev/null || {
    echo "[backup] WARN: cannot write probe file in ${BACKUP_DIR}, continuing without immutable protection"
    BACKUP_PROTECT_MODE="none"
    return 0
  }

  if chattr +i "${PROBE_FILE}" >/dev/null 2>&1; then
    chattr -i "${PROBE_FILE}" >/dev/null 2>&1 || true
    rm -f "${PROBE_FILE}" >/dev/null 2>&1 || true
    IMMUTABLE_SUPPORTED="true"
  else
    rm -f "${PROBE_FILE}" >/dev/null 2>&1 || true
    echo "[backup] WARN: immutable flag not supported on backup storage, continuing without immutable protection"
    BACKUP_PROTECT_MODE="none"
  fi
}

protect_file() {
  file="$1"
  if [ "${BACKUP_PROTECT_MODE}" = "immutable" ] && [ "${IMMUTABLE_SUPPORTED}" = "true" ]; then
    chattr +i "${file}" >/dev/null 2>&1 || true
  fi
}

unprotect_file() {
  file="$1"
  if [ "${BACKUP_PROTECT_MODE}" = "immutable" ] && [ "${IMMUTABLE_SUPPORTED}" = "true" ]; then
    chattr -i "${file}" >/dev/null 2>&1 || true
  fi
}

MISSING=""
for bin in openssl tar gzip pg_dump sha256sum; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    MISSING="$MISSING $bin"
  fi
done

if [ -n "$MISSING" ]; then
  echo "[backup] ERROR: missing dependencies:$MISSING"
  exit 1
fi

if [ -z "${DB_USER:-}" ] || [ -z "${DB_PASSWORD:-}" ] || [ -z "${DB_NAME:-}" ] || [ -z "${DB_HOST}" ]; then
  echo "[backup] ERROR: DB_HOST, DB_USER, DB_PASSWORD, and DB_NAME are required"
  exit 1
fi
case "${DB_PORT}" in ''|*[!0-9]*) echo "[backup] ERROR: DB_PORT must be numeric"; exit 1 ;; esac
[ "${DB_PORT}" -ge 1 ] && [ "${DB_PORT}" -le 65535 ] || { echo "[backup] ERROR: DB_PORT is outside the valid TCP range"; exit 1; }

if [ -z "${BACKUP_ENCRYPTION_KEY}" ]; then
  echo "[backup] ERROR: BACKUP_ENCRYPTION_KEY is required"
  exit 1
fi

mkdir -p "${BACKUP_DIR}/database" "${BACKUP_DIR}/uploads"
# Parent ${BACKUP_DIR} must be root:root on host (cap_drop ALL) — do not chmod parent here
chmod 750 "${BACKUP_DIR}/database" "${BACKUP_DIR}/uploads" 2>/dev/null || true

check_immutable_support

if [ -n "${RCLONE_CONFIG_B64}" ]; then
  mkdir -p /tmp/rclone
  printf '%s' "${RCLONE_CONFIG_B64}" | base64 -d > /tmp/rclone/rclone.conf
  chmod 600 /tmp/rclone/rclone.conf
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
DB_FILE="${BACKUP_DIR}/database/bidmi-db-${STAMP}.sql.gz.enc"
UPLOADS_PLAIN="${BACKUP_DIR}/uploads/bidmi-uploads-${STAMP}.tar.gz"
UPLOADS_FILE="${UPLOADS_PLAIN}.enc"

encrypt_stream() {
  output_file="$1"
  openssl enc -aes-256-cbc -salt \
    -out "${output_file}" \
    -pass env:BACKUP_ENCRYPTION_KEY \
    -md sha256 -pbkdf2 -iter 1000000
}

encrypt_inplace() {
  input_file="$1"
  output_file="${input_file}.enc"
  if openssl enc -aes-256-cbc -salt \
    -in "${input_file}" \
    -out "${output_file}" \
    -pass env:BACKUP_ENCRYPTION_KEY \
    -md sha256 -pbkdf2 -iter 1000000; then
    fsize=$(wc -c < "${input_file}" 2>/dev/null || echo 4096)
    dd if=/dev/urandom of="${input_file}" bs=1k count=$(( (fsize / 1024) + 1 )) 2>/dev/null || true
    rm -f "${input_file}"
    return 0
  fi
  rm -f "${output_file}"
  return 1
}

echo "[backup] Bidmi backup started: ${STAMP}"

if PGPASSWORD="${DB_PASSWORD}" pg_dump \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --username="${DB_USER}" \
  --dbname="${DB_NAME}" \
  --format=plain \
  --no-owner \
  --no-privileges \
  --no-password \
  | gzip -9 \
  | encrypt_stream "${DB_FILE}"; then
  [ -s "${DB_FILE}" ] || { rm -f "${DB_FILE}"; echo "[backup] ERROR: empty DB backup"; exit 1; }
else
  rm -f "${DB_FILE}"
  echo "[backup] ERROR: database backup failed"
  exit 1
fi
protect_file "${DB_FILE}"
(
  cd "$(dirname "${DB_FILE}")"
  sha256sum "$(basename "${DB_FILE}")" > "$(basename "${DB_FILE}").sha256"
)
protect_file "${DB_FILE}.sha256"

if [ ! -d "${UPLOADS_DIR}" ]; then
  echo "[backup] ERROR: uploads mount missing at ${UPLOADS_DIR}"
  exit 1
fi

if tar -C "${UPLOADS_DIR}" -czf "${UPLOADS_PLAIN}" .; then
  if ! encrypt_inplace "${UPLOADS_PLAIN}"; then
    echo "[backup] ERROR: uploads encryption failed"
    exit 1
  fi
  [ -s "${UPLOADS_FILE}" ] || { rm -f "${UPLOADS_FILE}"; echo "[backup] ERROR: empty uploads backup"; exit 1; }
else
  rm -f "${UPLOADS_PLAIN}"
  echo "[backup] ERROR: uploads archive failed"
  exit 1
fi
protect_file "${UPLOADS_FILE}"
(
  cd "$(dirname "${UPLOADS_FILE}")"
  sha256sum "$(basename "${UPLOADS_FILE}")" > "$(basename "${UPLOADS_FILE}").sha256"
)
protect_file "${UPLOADS_FILE}.sha256"

for old_file in $(find "${BACKUP_DIR}/database" -type f -mtime +"${RETENTION_DAYS}" 2>/dev/null); do
  unprotect_file "${old_file}"
  rm -f "${old_file}" || true
done
for old_file in $(find "${BACKUP_DIR}/uploads" -type f -mtime +"${RETENTION_DAYS}" 2>/dev/null); do
  unprotect_file "${old_file}"
  rm -f "${old_file}" || true
done

if [ -n "${BACKUP_OFFSITE_REMOTE}" ] && [ -f /tmp/rclone/rclone.conf ]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "[backup] ERROR: BACKUP_OFFSITE_REMOTE is set but rclone is not installed" >&2
    exit 1
  fi
  rclone sync "${BACKUP_DIR}" "${BACKUP_OFFSITE_REMOTE}" --config /tmp/rclone/rclone.conf --transfers 4 --checkers 8 --fast-list --log-level INFO
fi

echo "[backup] Bidmi backup completed"
