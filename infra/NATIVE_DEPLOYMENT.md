# Native BID MI deployment (Node.js, PostgreSQL, Nginx; no Docker)

This is a deployment recipe, not a deployment record. Do not run it until the
target host, database, backup/restore evidence, TLS, firewall, and release are
approved. It deliberately starts with `BILLING_MODE=disabled` and contains no
Razorpay credentials.

## Runtime and paths

- Node.js 24, PostgreSQL, Nginx, ClamAV (`clamd` on loopback port 3310), and
  systemd are host prerequisites.
- Release root: `/opt/bidmi/releases/<release-id>`; `/opt/bidmi/current` points
  to the active release.
- Uploads: `/mnt/racca-data/bidmi/uploads`; encrypted backups:
  `/mnt/racca-data/bidmi/backups/{database,uploads}`.
- Backend listens on `127.0.0.1:8000`; Nginx serves the frontend build and
  proxies `/api/`, `/uploads/`, and `/socket.io/` to that loopback listener.
- `infra/nginx/sites-available/bidmi-native.conf` uses the existing project
  hostname/certificate convention. Confirm it matches the authorized target
  before installing it. It expects the existing `auth`, `api`, and `general`
  request-limit zones and security-header snippet.

One-time host preparation (review existing users/paths before running):

```sh
sudo useradd --system --home-dir /opt/bidmi --shell /usr/sbin/nologin bidmi
sudo install -d -o bidmi -g bidmi -m 0750 /opt/bidmi/releases
sudo install -d -o bidmi -g bidmi -m 0750 /mnt/racca-data/bidmi/uploads
sudo install -d -o root -g root -m 0750 /mnt/racca-data/bidmi/backups/database /mnt/racca-data/bidmi/backups/uploads
sudo install -d -o root -g root -m 0700 /etc/bidmi
```

If the `bidmi` account already exists, verify its ownership and shell instead
of creating it again. After packaging, allow Nginx read/traverse access to the
release and `frontend/dist`; keep writes owned by the `bidmi` service account.

## Build and migration procedure

1. In a clean source checkout, install locked dependencies with `npm ci` in
   `backend/` and `frontend/`. Set
   `NODE_ENV=production` and `DOTENV_CONFIG_PATH=/etc/bidmi/bidmi.env` for
   Prisma commands.
2. Generate the Prisma client and build the backend with
   `npm run build:production`. Build the frontend with
   `VITE_BASE_URL=/api/v1 npm run build:prod`; the relative API base keeps the
   browser on the HTTPS origin.
3. Create a new versioned release with a unique ID:
   `sh infra/scripts/package-native-release.sh "/opt/bidmi/releases/$RELEASE_ID"`.
   This allowlist packages only built runtime files, Prisma schema/migrations,
   and dependencies; it omits test fixtures, local launchers, environment files,
   and the seed executable. Never copy `.phase14-local` or `.env.development`.
4. Before migration, take and verify encrypted DB and upload backups. Rehearse
   `infra/scripts/restore-backup-isolated.sh` into a uniquely named empty
   loopback restore database. Never point it at production.
5. Run the migration command below with the protected environment file loaded.
   Review the migration inventory and release gate first; never use
   `migrate reset` or `migrate dev` on deployment data.
6. Atomically update `/opt/bidmi/current` to the tested release, install the
   systemd units from the source checkout, validate Nginx with `nginx -t`,
   reload Nginx, then enable/restart `bidmi-api.service`.
7. Verify the public `/health` proxy, `/api/v1/health`, login, and role-guarded
   routes. API health includes PostgreSQL readiness.

Example backend build/migration commands (set `RELEASE_ID` to the chosen
release identifier; run under the deployment account; environment values are
loaded from the protected file and never echoed):

```sh
: "${RELEASE_ID:?set a unique release identifier}"
cd "/opt/bidmi/releases/$RELEASE_ID/backend"
export NODE_ENV=production DOTENV_CONFIG_PATH=/etc/bidmi/bidmi.env
node --import dotenv/config ./node_modules/prisma/build/index.js generate
npm run build:production
node --import dotenv/config ./node_modules/prisma/build/index.js migrate deploy
```

Frontend build:

```sh
cd /opt/bidmi/current/frontend
npm ci
VITE_BASE_URL=/api/v1 npm run build:prod
```

Install host units and the Nginx site from the trusted source checkout (only
after checking that the target hostname and certificate match):

```sh
sudo install -m 0644 infra/systemd/bidmi-api.service infra/systemd/bidmi-email-outbox.service infra/systemd/bidmi-backup.service infra/systemd/bidmi-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo install -m 0644 infra/nginx/sites-available/bidmi-native.conf /etc/nginx/sites-available/bidmi-native.conf
sudo ln -s /etc/nginx/sites-available/bidmi-native.conf /etc/nginx/sites-enabled/bidmi-native.conf
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl enable --now bidmi-api.service
```

For the first release, atomically create the active link after the release and
migrations are verified:

```sh
: "${RELEASE_ID:?set the tested release identifier}"
ln -s "/opt/bidmi/releases/$RELEASE_ID" /opt/bidmi/current.next
mv -T /opt/bidmi/current.next /opt/bidmi/current
```

## Environment and secrets

Copy `infra/.env.native.production.template` to `/etc/bidmi/bidmi.env`, set
ownership to root and mode `0600`, then populate required DB and distinct
high-entropy JWT/MFA secrets through the approved secret manager. Keep
`BILLING_MODE=disabled`; do not copy `.env.development` or Test Mode values.
Set the actual public HTTPS origin in `FRONTEND_URL`, `CORS_ORIGIN`, and
`VENDOR_PORTAL_URL`. Keep SMTP delivery off until its separate credential
rotation and approval gate passes. Do not place secrets in the frontend build.

For backups, create `/etc/bidmi/bidmi-backup.env` with `DB_NAME`, `DB_USER`,
`DB_PASSWORD`, `BACKUP_ENCRYPTION_KEY`, and `BACKUP_RETENTION_DAYS`; set root-only
mode `0600`. Install `bidmi-backup.service` and `bidmi-backup.timer`. The backup
unit uses the native DB host/port and the existing encrypted dump, checksum,
uploads archive, and retention behavior. Run
`infra/scripts/verify-backup-artifacts.sh` before an isolated restore rehearsal.

## Restart, logs, and rollback

- API: `systemctl restart bidmi-api`; logs: `journalctl -u bidmi-api`.
- Optional mail worker: only after approved SMTP setup, set the required
  `EMAIL_OUTBOX_*` values and start `bidmi-email-outbox.service`.
- Backup schedule: `systemctl enable --now bidmi-backup.timer`; inspect with
  `systemctl list-timers bidmi-backup.timer` and
  `journalctl -u bidmi-backup.service`.
- To roll application code back, set `PREVIOUS_RELEASE` to the prior known-good
  directory name, create a replacement symlink and atomically rename it over
  `current`, restart API/worker services, and verify health:
  `ln -s "/opt/bidmi/releases/$PREVIOUS_RELEASE" /opt/bidmi/current.next && mv -Tf /opt/bidmi/current.next /opt/bidmi/current && sudo systemctl restart bidmi-api.service`.
  Database migrations are forward-recovery only unless a separately approved
  restore plan is required; never automatically downgrade/reset production.

Repository artifacts cannot confirm target-specific domain, TLS, firewall,
systemd, PostgreSQL, backup artifact, monitoring, or rollback readiness. Verify
each on the authorized host before deployment.
