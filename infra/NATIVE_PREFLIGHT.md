# BID MI native Ubuntu host preflight

**Preparation checklist only. No host has been connected to or validated. Do not deploy from this checklist without target-specific authorization.** See `NATIVE_DEPLOYMENT.md` for the approved release procedure. Docker is not required.

## Host requirements to confirm

- An owner-approved Ubuntu LTS release.
- Node.js 24 and npm; PostgreSQL at a version validated by the release migration rehearsal.
- Nginx, systemd, ClamAV with its daemon reachable only on loopback, and `curl`, `openssl`, `psql`, and `pg_dump` tools.
- A verified public DNS name and valid HTTPS certificate; inbound firewall access limited to the approved SSH path and ports 80/443. PostgreSQL must not be public.
- Persistent, access-controlled upload and encrypted-backup storage with adequate capacity.
- A root-owned mode-0600 `/etc/bidmi/bidmi.env`; separate root-only backup environment. Never print either file.
- SMTP credentials and the email approval gate only if registration email is to be enabled. Otherwise keep registration and the email worker disabled.
- Monitoring, alert ownership, backup retention, restore rehearsal, and a named prior release for rollback.

## Read-only host checks

Run after connecting to the specifically authorized host. These commands inspect versions, services, listeners, firewall status, TLS, and file metadata; they do not install software or deploy BID MI.

```sh
set -euo pipefail
lsb_release -ds
node --version
npm --version
psql --version
nginx -v
systemctl --version | head -n 1
sudo systemctl is-active postgresql nginx
sudo systemctl is-active clamav-daemon
sudo ss -lntp
sudo ufw status verbose
sudo nginx -t
sudo stat -c '%a %U:%G %n' /etc/bidmi/bidmi.env
sudo systemctl cat bidmi-api.service bidmi-email-outbox.service bidmi-backup.service bidmi-backup.timer
```

Set `BIDMI_HOST` to the approved DNS name without a scheme. Verify the certificate chain and hostname:

```sh
: "${BIDMI_HOST:?set the approved public DNS name}"
timeout 20s openssl s_client -connect "${BIDMI_HOST}:443" -servername "$BIDMI_HOST" -verify_return_error </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

The TLS check must succeed with a current certificate for the approved hostname. Verify firewall rules separately against the approved network change; `ufw status` alone is not proof that cloud firewalls or upstream ACLs are correct.

## Disposable migration rehearsal

Before any shared or production migration, provision a separately named, empty disposable PostgreSQL database and a least-privilege role. Load only that database's connection settings through a protected temporary environment file. Confirm the target identity out of band, then run:

```sh
cd /opt/bidmi/releases/<release-id>/backend
sudo -u bidmi env NODE_ENV=production DOTENV_CONFIG_PATH=/etc/bidmi/bidmi-rehearsal.env \
  node --import dotenv/config ./node_modules/prisma/build/index.js migrate status
sudo -u bidmi env NODE_ENV=production DOTENV_CONFIG_PATH=/etc/bidmi/bidmi-rehearsal.env \
  node --import dotenv/config ./node_modules/prisma/build/index.js migrate deploy
```

Verify the migration result and rehearse restore into another unique empty loopback database. Never point this rehearsal file at production. Remove its temporary credentials using the approved secret-handling process after the rehearsal.

## Post-deployment checks (only after deployment is separately approved)

```sh
sudo systemctl is-active bidmi-api.service
sudo systemctl status --no-pager bidmi-api.service
sudo nginx -t
curl --fail --silent --show-error "https://${BIDMI_HOST}/health"
curl --fail --silent --show-error "https://${BIDMI_HOST}/api/v1/health"
sudo journalctl -u bidmi-api.service -n 100 --no-pager
```

Require healthy API and database readiness, expected HTTPS routing, clean logs, successful role-protected login checks, and `BILLING_MODE=disabled` before accepting the no-payment release. Do not print environment values or enable the email worker before SMTP approval. Confirm that rollback points to a known-good release and that migration recovery is forward-only or uses an approved isolated restore; never reset or automatically downgrade a shared database.
