#!/bin/bash
# Bidmi — Ubuntu production server bootstrap (one-time)
# Usage: sudo DOMAIN=bidmi.raccainfotech.com bash setup.sh

set -euo pipefail

DEPLOY_USER="deploy"
APP_DIR="/opt/bidmi"
DATA_ROOT="${DATA_ROOT:-/mnt/racca-data/bidmi}"
DOMAIN="${DOMAIN:-bidmi.raccainfotech.com}"

step()  { echo "[$1/10] $2..."; }
ok()    { echo "  OK: $1"; }
warn()  { echo "  WARN: $1"; }

step 1 "Updating system packages"
apt-get update -qq && apt-get upgrade -y -qq
ok "System updated"

step 2 "Installing essential packages"
apt-get install -y -qq \
  curl wget git unzip htop jq \
  ufw fail2ban \
  certbot python3-certbot-nginx \
  nginx
ok "Packages installed"

step 3 "Creating deploy user"
if ! id "$DEPLOY_USER" &>/dev/null; then
  useradd -m -s /bin/bash "$DEPLOY_USER"
  # Prefer docker group for compose; do not grant NOPASSWD: ALL.
  # Host nginx/certbot stay interactive admin (see infra/FIRST_DEPLOY.md).
fi
mkdir -p /home/$DEPLOY_USER/.ssh
chmod 700 /home/$DEPLOY_USER/.ssh
chown -R $DEPLOY_USER:$DEPLOY_USER /home/$DEPLOY_USER/.ssh
ok "User '$DEPLOY_USER' ready"

step 4 "Hardening SSH"
if ! grep -q "PermitRootLogin no" /etc/ssh/sshd_config; then
  cat >> /etc/ssh/sshd_config << 'EOF'

# Bidmi hardening
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
EOF
fi
systemctl restart sshd
ok "SSH hardened"

step 5 "Configuring UFW"
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ok "Firewall configured"

step 6 "Installing Docker"
if ! command -v docker &>/dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi
usermod -aG docker $DEPLOY_USER
apt-get install -y docker-compose-plugin
ok "Docker installed"

step 7 "Creating app and data directories"
mkdir -p "$APP_DIR" "$APP_DIR/nginx" "$APP_DIR/scripts"
mkdir -p "$DATA_ROOT"/{database,uploads,backups}
mkdir -p "$DATA_ROOT/backups"/{database,uploads}
mkdir -p "$DATA_ROOT/uploads"/{rfq,quotation,vendor,po,negotiation,_tmp}

# Postgres 16 Alpine runs as uid 70; backend appuser is uid 1001; backups root:root 750
chown -R 70:70 "$DATA_ROOT/database"
chown -R 1001:1001 "$DATA_ROOT/uploads"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR"
chown root:root "$DATA_ROOT/backups" "$DATA_ROOT/backups/database" "$DATA_ROOT/backups/uploads"
chmod -R 775 "$DATA_ROOT/uploads" || true
# Parent 755 (traverse for deploy/CI); children 750 (root-only contents)
chmod 755 "$DATA_ROOT/backups" || true
chmod 750 "$DATA_ROOT/backups/database" "$DATA_ROOT/backups/uploads" || true
ok "Directories ready: $APP_DIR, $DATA_ROOT (database→70:70, uploads→1001:1001, backups→root:root)"

step 8 "Installing Bidmi nginx upstreams (if present)"
if [ -f "$APP_DIR/nginx/upstreams-bidmi.conf" ]; then
  mkdir -p /etc/nginx/conf.d
  cp "$APP_DIR/nginx/upstreams-bidmi.conf" /etc/nginx/conf.d/upstreams-bidmi.conf
  if ! grep -qF 'include /etc/nginx/conf.d/*.conf;' /etc/nginx/nginx.conf; then
    sed -i '/include \/etc\/nginx\/sites-enabled/i \    include /etc/nginx/conf.d/*.conf;' /etc/nginx/nginx.conf
    ok "Added conf.d include to nginx.conf"
  fi
  ok "Upstreams installed"
else
  warn "Copy upstreams-bidmi.conf to $APP_DIR/nginx/ after first deploy"
fi

if [ -f "$APP_DIR/nginx/sites-available/bidmi.conf" ]; then
  cp "$APP_DIR/nginx/sites-available/bidmi.conf" /etc/nginx/sites-available/bidmi.conf
  ln -sfn /etc/nginx/sites-available/bidmi.conf /etc/nginx/sites-enabled/bidmi.conf
  nginx -t && systemctl reload nginx
  ok "Site config installed"
fi

step 9 "Requesting TLS certificate"
if [ -n "$DOMAIN" ]; then
  certbot --nginx \
    -d "$DOMAIN" \
    --non-interactive --agree-tos \
    --email "admin@raccainfotech.com" \
    --redirect || warn "Certbot failed — run manually once DNS points to this server"
  (crontab -l 2>/dev/null; echo "0 3 * * * certbot renew --quiet && nginx -s reload") | crontab -
fi

step 10 "Docker log rotation"
cat > /etc/docker/daemon.json << 'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "50m",
    "max-file": "3"
  },
  "live-restore": true
}
EOF
systemctl reload docker
ok "Docker logging configured"

echo ""
echo "Bidmi server bootstrap complete."
echo "  App dir:  $APP_DIR"
echo "  Data:     $DATA_ROOT"
echo "  Domain:   https://$DOMAIN"
echo "  Ports:    frontend 3004, backend 8004"
echo ""
echo "Host nginx: after first CI deploy copies scripts,"
echo "  cd $APP_DIR && sudo ./scripts/configure-nginx.sh"
echo "Do NOT grant deploy NOPASSWD: ALL. See infra/FIRST_DEPLOY.md"
echo ""
echo "Next: configure GitHub Actions secrets and push to main."
