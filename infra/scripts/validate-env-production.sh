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

# Validate these switches without sourcing or printing any environment values.
read_env_value() {
  local key="$1"
  sed -n \
    -e "s/^${key}=\"\(.*\)\"$/\1/p" \
    -e "s/^${key}=\\([^\"]*\\)$/\\1/p" \
    "$ENV_SRC" | tail -n 1
}
BILLING_MODE="$(read_env_value BILLING_MODE)"
REGISTRATION_ENABLED="$(read_env_value CUSTOMER_REGISTRATION_ENABLED)"
OUTBOX_ENABLED="$(read_env_value EMAIL_OUTBOX_ENABLED)"
ROTATION_APPROVED="$(read_env_value EMAIL_OUTBOX_SMTP_ROTATED_APPROVED)"
APPROVAL_REF="$(read_env_value EMAIL_OUTBOX_SMTP_APPROVAL_REF)"
case "$BILLING_MODE" in
  disabled)
    ;;
  test)
    KEY_ID="$(read_env_value RAZORPAY_KEY_ID)"
    ACCOUNT_ID="$(read_env_value RAZORPAY_ACCOUNT_ID)"
    if [[ ! "$KEY_ID" =~ ^rzp_test_[A-Za-z0-9]+$ ]] || [[ ! "$ACCOUNT_ID" =~ ^acc_[A-Za-z0-9]+$ ]]; then
      echo "ERROR: Test Mode requires valid Razorpay Test Mode key and account identifiers" >&2
      exit 1
    fi
    for key in RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET; do
      if [ -z "$(read_env_value "$key")" ]; then
        echo "ERROR: Test Mode requires ${key}" >&2
        exit 1
      fi
    done
    ;;
  *)
    echo "ERROR: BILLING_MODE must be disabled or test; live/mock are not permitted" >&2
    exit 1
    ;;
esac
for setting in BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED BILLING_RAZORPAY_TEST_APPROVED BILLING_RAZORPAY_WEBHOOK_ENABLED BILLING_ENTITLEMENT_BRIDGE_ENABLED; do
  if [ "$(read_env_value "$setting")" != "false" ]; then
    echo "ERROR: ${setting} must remain false in deployment configuration" >&2
    exit 1
  fi
done
for setting in "$REGISTRATION_ENABLED" "$OUTBOX_ENABLED" "$ROTATION_APPROVED"; do
  if [ "$setting" != "true" ] && [ "$setting" != "false" ]; then
    echo "ERROR: registration/outbox switches must be explicitly rendered as true or false" >&2
    exit 1
  fi
done
if [ "$REGISTRATION_ENABLED" = "true" ] && [ "$OUTBOX_ENABLED" != "true" ]; then
  echo "ERROR: CUSTOMER_REGISTRATION_ENABLED requires EMAIL_OUTBOX_ENABLED" >&2
  exit 1
fi
if [ "$OUTBOX_ENABLED" = "true" ]; then
  if [ "$ROTATION_APPROVED" != "true" ] || [ -z "$APPROVAL_REF" ]; then
    echo "ERROR: enabled email outbox requires approved SMTP rotation and an approval reference" >&2
    exit 1
  fi
  for key in SMTP_HOST SMTP_USER SMTP_PASS MAIL_FROM_ADDRESS; do
    if [ -z "$(read_env_value "$key")" ]; then
      echo "ERROR: enabled email outbox requires ${key}" >&2
      exit 1
    fi
  done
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
(
  cd "${COMPOSE_DIR}"
  docker compose --env-file "${ENV_NAME}" config >/dev/null
)
echo "docker compose env parse OK"
