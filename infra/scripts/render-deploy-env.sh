#!/usr/bin/env bash
# Render .env.production for Docker Compose from CI secrets (env vars must be exported).
set -euo pipefail

OUT="${1:?output path required}"
mkdir -p "$(dirname "$OUT")"

sanitize_one_line() {
  local raw="${1:-}"
  local fallback="${2:-}"
  local compact
  compact="$(printf '%s' "$raw" | tr -d '\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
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

# RFC 3986 encode for userinfo in postgresql://user:pass@host/db
urlencode() {
  local LC_ALL=C
  local s="${1-}" i c out=""
  for (( i = 0; i < ${#s}; i++ )); do
    c="${s:i:1}"
    case "$c" in
      [a-zA-Z0-9.~_-]) out+="$c" ;;
      *) printf -v hex '%%%02X' "'$c"; out+="$hex" ;;
    esac
  done
  printf '%s' "$out"
}

JWT_EXP="$(sanitize_one_line "${JWT_EXPIRATION:-}" "15m")"
JWT_REFRESH_EXP="$(sanitize_one_line "${JWT_REFRESH_EXPIRATION:-}" "7d")"
CUSTOMER_REGISTRATION_ENABLED="$(sanitize_one_line "${CUSTOMER_REGISTRATION_ENABLED:-}" "false")"
EMAIL_OUTBOX_ENABLED="$(sanitize_one_line "${EMAIL_OUTBOX_ENABLED:-}" "false")"
EMAIL_OUTBOX_SMTP_ROTATED_APPROVED="$(sanitize_one_line "${EMAIL_OUTBOX_SMTP_ROTATED_APPROVED:-}" "false")"
EMAIL_OUTBOX_SMTP_APPROVAL_REF="$(sanitize_one_line "${EMAIL_OUTBOX_SMTP_APPROVAL_REF:-}" "")"
EMAIL_OUTBOX_POLL_INTERVAL_MS="$(sanitize_one_line "${EMAIL_OUTBOX_POLL_INTERVAL_MS:-}" "1000")"
EMAIL_OUTBOX_BATCH_SIZE="$(sanitize_one_line "${EMAIL_OUTBOX_BATCH_SIZE:-}" "20")"
EMAIL_OUTBOX_HEALTH_PORT="$(sanitize_one_line "${EMAIL_OUTBOX_HEALTH_PORT:-}" "8090")"
BILLING_TRIAL_CATALOG_ENABLED="$(sanitize_one_line "${BILLING_TRIAL_CATALOG_ENABLED:-}" "false")"
BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED="$(sanitize_one_line "${BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED:-}" "false")"
BILLING_COMMERCIAL_POLICY_JSON="${BILLING_COMMERCIAL_POLICY_JSON:-}"
if [ -n "$BILLING_COMMERCIAL_POLICY_JSON" ]; then
  if ! BILLING_COMMERCIAL_POLICY_JSON="$(printf '%s' "$BILLING_COMMERCIAL_POLICY_JSON" | node -e 'let s="";process.stdin.setEncoding("utf8");process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{process.stdout.write(JSON.stringify(JSON.parse(s)))}catch{process.exit(2)}})')"; then
    echo "ERROR: BILLING_COMMERCIAL_POLICY_JSON must be valid JSON" >&2
    exit 1
  fi
fi
if [ "$BILLING_TRIAL_CATALOG_ENABLED" != "$BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED" ]; then
  echo "ERROR: trial catalog and dedicated trial entitlement bridge switches must be enabled together" >&2
  exit 1
fi
if [ "$BILLING_TRIAL_CATALOG_ENABLED" = "true" ]; then
  if [ -z "$BILLING_COMMERCIAL_POLICY_JSON" ]; then
    echo "ERROR: approved commercial policy JSON is required when trial activation is enabled" >&2
    exit 1
  fi
  if ! printf '%s' "$BILLING_COMMERCIAL_POLICY_JSON" | node -e '
    let s=""; process.stdin.setEncoding("utf8"); process.stdin.on("data", c => s += c);
    process.stdin.on("end", () => {
      try {
        const validApprovalRef = value => typeof value === "string" && value.trim().length > 0 && !/(?:REPLACE[_\s-]*WITH|PLACEHOLDER|EXAMPLE|TODO|TBD|<|>)/i.test(value.trim());
        const p=JSON.parse(s), ok=p.checkoutEnabled===false && Array.isArray(p.prices) && p.prices.length===0 && p.trial?.approved===true && validApprovalRef(p.trial?.decisionRef) && validApprovalRef(p.trial?.policyVersion) && p.trial?.enabled===true && p.trial?.durationDays===30 && p.trial?.perOrganizationLimit===1 && p.trial?.paymentMethodRequired===false && p.trial?.postExpiryBehavior==="SUSPEND" && p.entitlementActivation?.approved===true && validApprovalRef(p.entitlementActivation?.decisionRef) && p.entitlementActivation?.enabled===true && p.trialCatalog?.approved===true && validApprovalRef(p.trialCatalog?.decisionRef) && p.trialCatalog?.enabled===true && validApprovalRef(p.trialCatalog?.code) && p.trialCatalog?.version>0 && p.trialCatalog?.planCode==="BASIC" && p.trialCatalog?.decoupledFromPaidPricing===true && validApprovalRef(p.trialCatalog?.decouplingDecisionRef);
        if (!ok) process.exit(2);
      } catch { process.exit(2); }
    });' ; then
    echo "ERROR: trial policy must be non-chargeable, complete, and use non-placeholder approval references" >&2
    exit 1
  fi
fi
PLATFORM_MFA_REQUIRED="$(sanitize_one_line "${PLATFORM_MFA_REQUIRED:-}" "true")"
BILLING_MODE="$(sanitize_one_line "${BILLING_MODE:-}" "disabled")"
BACKEND_IMAGE_REF="${BACKEND_IMAGE_REF:-}"
FRONTEND_IMAGE_REF="${FRONTEND_IMAGE_REF:-}"
if [[ ! "$BACKEND_IMAGE_REF" =~ ^ghcr\.io/[a-z0-9][a-z0-9-]*/bidmi-backend@sha256:[a-f0-9]{64}$ ]]; then
  echo "ERROR: BACKEND_IMAGE_REF must identify the release backend image by registry digest" >&2
  exit 1
fi
if [[ ! "$FRONTEND_IMAGE_REF" =~ ^ghcr\.io/[a-z0-9][a-z0-9-]*/bidmi-frontend@sha256:[a-f0-9]{64}$ ]]; then
  echo "ERROR: FRONTEND_IMAGE_REF must identify the release frontend image by registry digest" >&2
  exit 1
fi

# Production deployments may use the Razorpay Test Mode provider only when
# explicitly selected. Live and mock modes are never rendered by this workflow.
case "$BILLING_MODE" in
  disabled) ;;
  test)
    if [[ ! "${RAZORPAY_KEY_ID:-}" =~ ^rzp_test_[A-Za-z0-9]+$ ]]; then
      echo "ERROR: Test Mode requires a valid rzp_test_ Key ID" >&2
      exit 1
    fi
    for key in RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET RAZORPAY_ACCOUNT_ID; do
      if [ -z "${!key:-}" ]; then
        echo "ERROR: Test Mode requires ${key}" >&2
        exit 1
      fi
    done
    if [[ ! "${RAZORPAY_ACCOUNT_ID}" =~ ^acc_[A-Za-z0-9]+$ ]]; then
      echo "ERROR: Test Mode requires a valid Razorpay account ID" >&2
      exit 1
    fi
    for key in RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET RAZORPAY_ACCOUNT_ID; do
      if [[ "${!key}" == *$'\n'* || "${!key}" == *$'\r'* ]]; then
        echo "ERROR: Test Mode ${key} must be a single-line value" >&2
        exit 1
      fi
    done
    ;;
  *)
    echo "ERROR: Deployment BILLING_MODE must be disabled or test; live/mock are not permitted" >&2
    exit 1
    ;;
esac

cat > "$OUT" << ENVEOF
NODE_ENV=production
PORT=8000
APP_VERSION="${APP_VERSION:-latest}"
BACKEND_IMAGE_REF="${BACKEND_IMAGE_REF}"
FRONTEND_IMAGE_REF="${FRONTEND_IMAGE_REF}"
BILLING_MODE=${BILLING_MODE}
BILLING_TRIAL_CATALOG_ENABLED=${BILLING_TRIAL_CATALOG_ENABLED}
BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED=${BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED}
PLATFORM_MFA_REQUIRED=${PLATFORM_MFA_REQUIRED}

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
UPLOAD_AV_SCAN_ENABLED=true
UPLOAD_AV_SCAN_HOST=clamav
UPLOAD_AV_SCAN_PORT=3310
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
write_env_var "DATABASE_URL" "postgresql://$(urlencode "${DB_USER:-bidmi_user}"):$(urlencode "${DB_PASSWORD:-}")@database:5432/${DB_NAME:-bidmi_production}"
write_env_var "JWT_SECRET" "${JWT_SECRET:-}"
write_env_var "JWT_REFRESH_SECRET" "${JWT_REFRESH_SECRET:-}"
write_env_var "JWT_RESET_SECRET" "${JWT_RESET_SECRET:-}"
write_env_var "JWT_MFA_PENDING_SECRET" "${JWT_MFA_PENDING_SECRET:-}"
write_env_var "MFA_ENCRYPTION_KEY" "${MFA_ENCRYPTION_KEY:-}"
if [ "$BILLING_MODE" = "test" ]; then
  write_env_var "RAZORPAY_KEY_ID" "$RAZORPAY_KEY_ID"
  write_env_var "RAZORPAY_KEY_SECRET" "$RAZORPAY_KEY_SECRET"
  write_env_var "RAZORPAY_WEBHOOK_SECRET" "$RAZORPAY_WEBHOOK_SECRET"
  write_env_var "RAZORPAY_ACCOUNT_ID" "$RAZORPAY_ACCOUNT_ID"
fi
# Provider configuration never authorizes checkout, webhook ingress, or paid
# entitlement activation on deployment. Those controls require separate gates.
write_env_var "BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED" "false"
write_env_var "BILLING_RAZORPAY_TEST_APPROVED" "false"
write_env_var "BILLING_RAZORPAY_WEBHOOK_ENABLED" "false"
write_env_var "BILLING_ENTITLEMENT_BRIDGE_ENABLED" "false"
write_env_var "BILLING_COMMERCIAL_POLICY_JSON" "$BILLING_COMMERCIAL_POLICY_JSON"
write_env_var "RIPL_PROCUREMENT_WEBHOOK_URL" "${RIPL_PROCUREMENT_WEBHOOK_URL:-https://crm.raccainfotech.com/api/v1/iravya-procurement/webhook}"
write_env_var "RIPL_PROCUREMENT_WEBHOOK_SECRET" "${RIPL_PROCUREMENT_WEBHOOK_SECRET:-}"
write_env_var "BIDMI_PUBLIC_API_URL" "${BIDMI_PUBLIC_API_URL:-https://bidmi.raccainfotech.com}"
write_env_var "CUSTOMER_REGISTRATION_ENABLED" "$CUSTOMER_REGISTRATION_ENABLED"
write_env_var "EMAIL_OUTBOX_ENABLED" "$EMAIL_OUTBOX_ENABLED"
write_env_var "EMAIL_OUTBOX_SMTP_ROTATED_APPROVED" "$EMAIL_OUTBOX_SMTP_ROTATED_APPROVED"
write_env_var "EMAIL_OUTBOX_SMTP_APPROVAL_REF" "$EMAIL_OUTBOX_SMTP_APPROVAL_REF"
write_env_var "EMAIL_OUTBOX_POLL_INTERVAL_MS" "$EMAIL_OUTBOX_POLL_INTERVAL_MS"
write_env_var "EMAIL_OUTBOX_BATCH_SIZE" "$EMAIL_OUTBOX_BATCH_SIZE"
write_env_var "EMAIL_OUTBOX_HEALTH_PORT" "$EMAIL_OUTBOX_HEALTH_PORT"
write_env_var "BACKUP_ENCRYPTION_KEY" "${BACKUP_ENCRYPTION_KEY:-}"
write_env_var "BACKUP_OFFSITE_REMOTE" "${BACKUP_OFFSITE_REMOTE:-}"
write_env_var "RCLONE_CONFIG_B64" "${RCLONE_CONFIG_B64:-}"
write_env_var "SMTP_PASS" "${SMTP_PASS:-}"
write_env_var "SENTRY_DSN" "${SENTRY_DSN:-}"
write_env_var "SENTRY_TRACES_SAMPLE_RATE" "${SENTRY_TRACES_SAMPLE_RATE:-0}"
write_env_var "BIDDING_TIMER_CRON" "${BIDDING_TIMER_CRON:-*/5 * * * *}"
write_env_var "BACKUP_SCHEDULE" "${BACKUP_SCHEDULE:-0 2 * * *}"

sed -i 's/^[[:space:]]*//' "$OUT"
# Do not chmod 600 here: appleboy/scp-action tars from a Docker container that
# cannot read owner-only files created by the runner user. Restrict on the
# server after copy (deploy.yml chmod 600 .env.production).

echo "Wrote ${OUT} ($(wc -l < "$OUT") lines)"
