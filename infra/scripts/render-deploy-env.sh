#!/usr/bin/env bash
# Render .env.production for Docker Compose from CI secrets (env vars must be exported).
set -euo pipefail

OUT="${1:?output path required}"
mkdir -p "$(dirname "$OUT")"

sanitize_one_line() {
  local raw="${1:-}"
  local fallback="${2:-}"
  local compact
  compact="$(printf '%s' "$raw" | tr -d '\r\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  if [ -z "$compact" ]; then
    printf '%s' "$fallback"
  else
    printf '%s' "$compact"
  fi
}

# Safe for Docker Compose env files (spaces, +, $, @ in values).
write_env_var() {
  local key="$1"
  local val="$2"
  val="${val//\\/\\\\}"
  val="${val//\"/\\\"}"
  val="${val//$/\$\$}"
  printf '%s="%s"\n' "$key" "$val" >> "$OUT"
}

JWT_EXP="$(sanitize_one_line "${JWT_EXPIRATION:-}" "15m")"
JWT_REFRESH_EXP="$(sanitize_one_line "${JWT_REFRESH_EXPIRATION:-}" "7d")"

cat > "$OUT" << ENVEOF
NODE_ENV=production
PORT=8000
APP_VERSION="${APP_VERSION:-latest}"

DB_NAME="${DB_NAME:-bidmi_production}"
DB_USER="${DB_USER:-bidmi_user}"
DB_POOL_MAX=20
DB_SSL=false

JWT_EXPIRATION=${JWT_EXP}
JWT_REFRESH_EXPIRATION=${JWT_REFRESH_EXP}

CORS_ORIGIN="${CORS_ORIGIN:-https://bidmi.raccainfotech.com}"
FRONTEND_URL="${FRONTEND_URL:-https://bidmi.raccainfotech.com}"
VENDOR_PORTAL_URL="${VENDOR_PORTAL_URL:-${FRONTEND_URL:-https://bidmi.raccainfotech.com}/vendor}"
VITE_BASE_URL="${VITE_BASE_URL:-https://bidmi.raccainfotech.com/api/v1}"

UPLOAD_BASE_DIR=/data/uploads
UPLOAD_MAX_FILE_SIZE_MB="${UPLOAD_MAX_FILE_SIZE_MB:-10}"
UPLOAD_AV_SCAN_ENABLED="${UPLOAD_AV_SCAN_ENABLED:-false}"
DATA_ROOT=/mnt/racca-data/bidmi

SMTP_HOST="${SMTP_HOST:-smtp.sendgrid.net}"
SMTP_PORT="${SMTP_PORT:-587}"
SMTP_SECURE="${SMTP_SECURE:-false}"
SMTP_USER="${SMTP_USER:-}"
MAIL_FROM_NAME="${MAIL_FROM_NAME:-Bidmi}"
MAIL_FROM_ADDRESS="${MAIL_FROM_ADDRESS:-noreply@bidmi.raccainfotech.com}"

DISABLE_BIDDING_TIMER_CRON="${DISABLE_BIDDING_TIMER_CRON:-false}"

BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
BACKUP_TZ="${BACKUP_TZ:-Asia/Kolkata}"

ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"

OWNER="${OWNER_LOWER:-}"
GITHUB_REPOSITORY_OWNER="${OWNER_LOWER:-}"
ENVEOF

write_env_var "DB_PASSWORD" "${DB_PASSWORD:-}"
write_env_var "DATABASE_URL" "postgresql://${DB_USER:-bidmi_user}:${DB_PASSWORD:-}@database:5432/${DB_NAME:-bidmi_production}"
write_env_var "JWT_SECRET" "${JWT_SECRET:-}"
write_env_var "JWT_REFRESH_SECRET" "${JWT_REFRESH_SECRET:-}"
write_env_var "JWT_RESET_SECRET" "${JWT_RESET_SECRET:-}"
write_env_var "MFA_ENCRYPTION_KEY" "${MFA_ENCRYPTION_KEY:-}"
write_env_var "BACKUP_ENCRYPTION_KEY" "${BACKUP_ENCRYPTION_KEY:-}"
write_env_var "SMTP_PASS" "${SMTP_PASS:-}"
write_env_var "BIDDING_TIMER_CRON" "${BIDDING_TIMER_CRON:-*/5 * * * *}"
write_env_var "BACKUP_SCHEDULE" "${BACKUP_SCHEDULE:-0 2 * * *}"

sed -i 's/^[[:space:]]*//' "$OUT"
# Do not chmod 600 here: appleboy/scp-action tars from a Docker container that
# cannot read owner-only files created by the runner user. Restrict on the
# server after copy (deploy.yml chmod 600 .env.production).

echo "Wrote ${OUT} ($(wc -l < "$OUT") lines)"
