#!/usr/bin/env bash
# Sync /opt/bidmi/nginx → /etc/nginx and reload. Run: cd /opt/bidmi && sudo ./scripts/configure-nginx.sh
set -euo pipefail

BIDMI_ROOT="${BIDMI_ROOT:-/opt/bidmi}"
DOMAIN="${APP_DOMAIN:-bidmi.iravya.ai}"
CERT_EMAIL="${CERTBOT_EMAIL:-admin@iravya.ai}"
CERT_DIR="/etc/letsencrypt/live/${DOMAIN}"

cd "${BIDMI_ROOT}"

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
elif sudo -n true 2>/dev/null; then
  SUDO="sudo -n"
else
  echo "ERROR: passwordless sudo required (or run as root)"
  exit 1
fi

run() { ${SUDO} "$@"; }

run cp nginx/upstreams-bidmi.conf /etc/nginx/conf.d/upstreams-bidmi.conf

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
