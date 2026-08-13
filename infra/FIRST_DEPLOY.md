# Bidmi — first deploy bootstrap

CI never uses passwordless broad sudo. The `deploy` user writes under `/opt/bidmi`
and runs Docker only. Host nginx/certbot are admin-only. **Do not** add `NOPASSWD: ALL`.

## One-time production (as admin)

```bash
sudo mkdir -p /opt/bidmi/{nginx/sites-available,nginx/snippets,scripts}
sudo chown -R deploy:deploy /opt/bidmi

sudo mkdir -p /mnt/racca-data/bidmi/{database,uploads/{rfq,quotation,vendor,po,negotiation,_tmp},backups/{database,uploads}}
sudo chown -R 70:70 /mnt/racca-data/bidmi/database
sudo chown -R 1001:1001 /mnt/racca-data/bidmi/uploads
sudo find /mnt/racca-data/bidmi/uploads -type d -exec chmod 775 {} +
sudo chown root:root \
  /mnt/racca-data/bidmi/backups \
  /mnt/racca-data/bidmi/backups/database \
  /mnt/racca-data/bidmi/backups/uploads
# Parent 755 so deploy/CI can resolve nested paths; children 750 stay root-only.
sudo chmod 755 /mnt/racca-data/bidmi/backups
sudo chmod 750 \
  /mnt/racca-data/bidmi/backups/database \
  /mnt/racca-data/bidmi/backups/uploads
```

After the first CI deploy copies nginx scripts:

```bash
cd /opt/bidmi && sudo ./scripts/configure-nginx.sh
```

Do not expand sudoers for `deploy` to `ALL`. Bidmi is single-slot (fixed ports 3004/8004); no flip sudoers file.

## Nginx rate limits

`configure-nginx.sh` installs `nginx/conf.d/bidmi-rate-limits.conf` (zones: `general`, `assets`, `auth`, `api`) required by `sites-available/bidmi.conf`.

## Secrets hygiene

- Keep every `.env*` at mode `600`.
- Scope the server `GHCR_PAT` to package **read**.
- Keep `SSH_PRIVATE_KEY` only in GitHub Actions.
- Enable GitHub Environment protection (required reviewers) on `production`.
