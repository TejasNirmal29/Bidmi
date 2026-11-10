# Deployment Readiness — 2026-10-27

## Local code gates

Backend TypeScript check/build, Prisma validation, frontend configured ESLint and production build passed. The backend isolated suite passed 190/190. The frontend build retains the Vite `__dirname` config-loader warning.

## Local runtime gate

**Not ready.** `scripts/start-local.ps1` was updated to select a bindable local frontend/PostgreSQL port and store PostgreSQL startup logs in the writable runtime log folder. The helper still could not keep the existing persisted cluster online: the server log showed recovery/ready, then `pg_ctl` timed out without a persistent `postmaster.pid`; psql connection verification returned EACCES. No server/API/UI process remained running. ACL changes and cluster replacement were not attempted.

## Production infrastructure

Configuration/source includes Docker and deployment assets, Nginx-related scripts and environment templates. None of that proves the current host, DNS/TLS, firewall/security groups, container isolation, backup retention, monitoring, webhook ingress or rollback. Those require an authorized target-specific inspection. Existing local-only reports are not live evidence.

## Gates before deployment

1. Complete procurement and authenticated control E2E.
2. Approve plan definitions, prices, GST/invoice terms, trial and subscription duration; keep draft prices non-chargeable.
3. Resolve Razorpay contract gap: API requires `total_count`; verify test-only keys and provider plan mapping only after explicit approval.
4. Resolve destructive migration impact with target-specific backup/restore evidence and approved forward plan.
5. Rotate/audit SMTP credentials and verify email delivery safely.
6. Verify production identity, TLS, secrets, storage, workers, rate limits, monitoring, backups, restore and rollback.

No deployment, shared infrastructure change or production database action was performed.
