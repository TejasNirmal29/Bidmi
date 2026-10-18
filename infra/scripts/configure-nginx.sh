#!/usr/bin/env bash
# Sync /opt/bidmi/nginx → /etc/nginx and reload.
# Run as admin (root or interactive sudo) — never from CI with passwordless ALL:
#   cd /opt/bidmi && sudo ./scripts/configure-nginx.sh
set -euo pipefail

BIDMI_ROOT="${BIDMI_ROOT:-/opt/bidmi}"
DOMAIN="${APP_DOMAIN:-bidmi.raccainfotech.com}"
CERT_EMAIL="${CERTBOT_EMAIL:-admin@raccainfotech.com}"
CERT_DIR="/etc/letsencrypt/live/${DOMAIN}"

cd "${BIDMI_ROOT}"

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
elif [ -t 0 ] || [ -t 1 ]; then
  # Interactive admin session only. Refuse passwordless broad sudo.
  if sudo -n true 2>/dev/null; then
    echo "ERROR: refusing passwordless broad sudo."
    echo "Run: sudo $0   (interactive) — do not grant deploy NOPASSWD: ALL."
    echo "See infra/FIRST_DEPLOY.md"
    exit 1
  fi
  SUDO="sudo"
else
  echo "ERROR: host nginx setup is admin-only (interactive sudo or root)."
  echo "CI must not run this script. See infra/FIRST_DEPLOY.md"
  exit 1
fi

run() { ${SUDO} "$@"; }

run cp nginx/upstreams-bidmi.conf /etc/nginx/conf.d/upstreams-bidmi.conf

# Shared zones (general/assets/auth/api) already live in /etc/nginx/nginx.conf.
# A previous Bidmi conf.d file redeclared them and broke `nginx -t` — remove it.
if [ -f /etc/nginx/conf.d/bidmi-rate-limits.conf ]; then
  run rm -f /etc/nginx/conf.d/bidmi-rate-limits.conf
fi

if [ -f nginx/snippets/security-headers.conf ]; then
  run cp nginx/snippets/security-headers.conf /etc/nginx/snippets/security-headers.conf
fi

if [ -f "${CERT_DIR}/fullchain.pem" ]; then
  run cp nginx/sites-available/bidmi.conf /etc/nginx/sites-available/bidmi.conf
else
  run cp nginx/sites-available/bidmi-http.bootstrap.conf /etc/nginx/sites-available/bidmi.conf
fi

run ln -sfn /etc/nginx/sites-available/bidmi.conf /etc/nginx/sites-enabled/bidmi.conf
run nginx -t
run systemctl reload nginx

if [ ! -f "${CERT_DIR}/fullchain.pem" ] && command -v certbot >/dev/null 2>&1; then
  if run certbot certonly --webroot -w /var/www/certbot \
    -d "${DOMAIN}" --non-interactive --agree-tos \
    --email "${CERT_EMAIL}" --keep-until-expiring; then
    run cp nginx/sites-available/bidmi.conf /etc/nginx/sites-available/bidmi.conf
    run nginx -t
    run systemctl reload nginx
  fi
fi
