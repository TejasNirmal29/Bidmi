#!/bin/sh
# Bidmi — Backup Scheduler (see supportmi/infra/scripts/backup-scheduler.sh)

set -e

BACKUP_SCHEDULE="${BACKUP_SCHEDULE:-0 2 * * *}"
BACKUP_STATUS_DIR="${BACKUP_STATUS_DIR:-/tmp}"
BACKUP_STATUS_FILE="${BACKUP_STATUS_FILE:-${BACKUP_STATUS_DIR}/bidmi-backup-scheduler-status.txt}"

set -f
set -- ${BACKUP_SCHEDULE}
set +f

if [ "$#" -ne 5 ]; then
  echo "[scheduler] Invalid BACKUP_SCHEDULE: '${BACKUP_SCHEDULE}' (need 5 fields)"
  echo "[scheduler] Falling back to: 0 2 * * *"
  set -- 0 2 '*' '*' '*'
fi

TARGET_MIN="$1"
TARGET_HOUR="$2"
TARGET_DOW="$5"

case "${TARGET_MIN}" in
  *[!0-9]*) TARGET_MIN=0 ;;
esac
case "${TARGET_HOUR}" in
  *[!0-9]*) TARGET_HOUR=2 ;;
esac

TARGET_MIN_NUM=$((10#${TARGET_MIN}))
TARGET_HOUR_NUM=$((10#${TARGET_HOUR}))

TARGET_DOW_NUM=0
if [ "${TARGET_DOW}" != "*" ]; then
  case "${TARGET_DOW}" in
    *[!0-9]*) TARGET_DOW="*" ;;
    *) TARGET_DOW_NUM=$((10#${TARGET_DOW})) ;;
  esac
fi

echo "[scheduler] Bidmi backup scheduler starting"
echo "[scheduler] BACKUP_SCHEDULE=${BACKUP_SCHEDULE}"
echo "[scheduler] Timezone: $(date '+%Z (%z)')"

mkdir -p "${BACKUP_STATUS_DIR}" 2>/dev/null || true
{
  echo "scheduler_started_at=$(date '+%Y-%m-%d %H:%M:%S %Z %z')"
  echo "backup_schedule=${BACKUP_SCHEDULE}"
} > "${BACKUP_STATUS_FILE}" 2>/dev/null || true

while true; do
  CURRENT_HOUR=$(date '+%H')
  CURRENT_MIN=$(date '+%M')
  CURRENT_DOW=$(date '+%w')
  NOW_STR=$(date '+%Y-%m-%d %H:%M:%S %Z %z')

  CURRENT_HOUR_NUM=$((10#${CURRENT_HOUR}))
  CURRENT_MIN_NUM=$((10#${CURRENT_MIN}))
  CURRENT_DOW_NUM=$((10#${CURRENT_DOW}))

  SHOULD_RUN="false"
  if [ "${CURRENT_HOUR_NUM}" -eq "${TARGET_HOUR_NUM}" ] && \
     [ "${CURRENT_MIN_NUM}"  -eq "${TARGET_MIN_NUM}"  ]; then
    if [ "${TARGET_DOW}" = "*" ] || [ "${CURRENT_DOW_NUM}" -eq "${TARGET_DOW_NUM}" ]; then
      SHOULD_RUN="true"
    fi
  fi

  if [ "${SHOULD_RUN}" = "true" ]; then
    if [ "${TARGET_DOW}" = "*" ]; then
      BACKUP_LOCK="/tmp/bidmi-backup-ran-$(date '+%Y-%m-%d')"
    else
      BACKUP_LOCK="/tmp/bidmi-backup-ran-week-$(date '+%G-%V')"
    fi

    if [ ! -f "${BACKUP_LOCK}" ]; then
      echo "[scheduler] Running scheduled backup..."
      if sh /run-backup.sh; then
        touch "${BACKUP_LOCK}"
        {
          echo "last_run_result=success"
          echo "last_run_at=${NOW_STR}"
        } >> "${BACKUP_STATUS_FILE}" 2>/dev/null || true
      else
        {
          echo "last_run_result=failed"
          echo "last_run_at=${NOW_STR}"
        } >> "${BACKUP_STATUS_FILE}" 2>/dev/null || true
      fi
    fi
  fi

  sleep 60
done
