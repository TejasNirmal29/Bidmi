# Phase 14 Local Readiness

**Status: PARTIALLY READY** (2026-10-27)

The source tree passes current builds and the authenticated billing browser suite has passed against a disposable database. The one-command startup helper currently refuses to run because the repository contains `frontend/.env`; that file is intentionally not inspected or loaded. The safety reviewer rejected removing this environment-file guard. No local services are currently listening on ports 5000, 5174, or 55435. Do not describe this as Production GO.

## Isolated local resources

The disposable PostgreSQL cluster is preserved under `.phase14-local/persistent-9234dbdffcb944f991396151bb5df8ca/` and is marked with its Phase 14 identity file. It uses PostgreSQL 18, loopback port 55435, role `bidmi_phase14`, database `bidmi_phase14_local`, and a separate shadow database. Its recorded system identifier is `7701228541951836008`. The cluster is stopped at the time of this report. The existing development database `bidmi_dev` was not contacted or migrated. The cluster contains synthetic fixtures only; secrets and generated credentials are ignored by the root `.gitignore`.

The backend was previously started against the verified isolated database with randomized local JWT/MFA keys, SMTP disabled, all billing provider settings disabled, and background cron jobs disabled. Backend health returned success and frontend routes returned HTTP 200. Both processes were stopped after the authenticated browser run; no unrelated process was terminated. A later restart attempt stopped at the helper's existing frontend `.env` guard before starting any service.

## Start/test entry points

The intended command is:

```powershell
cd J:\Iravya\Bidmi
pwsh -NoProfile -File scripts/start-local.ps1
```

It is currently blocked with the exact message:

```text
[BID MI local] frontend/.env exists; Vite local mode refuses unreviewed env files.
```

The helper does not migrate an existing isolated database; it runs migration status only. It refuses occupied API/UI ports and checks the PostgreSQL instance marker, role, loopback address, port, and system ID before Prisma use. The verified prior local URLs were `http://127.0.0.1:5174` and `http://127.0.0.1:5000/api/v1/health`. Do not use `npm run dev` with the repository's ordinary environment files as a substitute for this isolated setup. Once the environment-file question is resolved without weakening database/provider isolation, start via the script and stop only recorded processes with:

```powershell
pwsh -NoProfile -File scripts/stop-local.ps1
```

The repeatable synthetic-fixture command is `node backend/test/phase14-create-synthetic-fixtures.mjs`, with the explicit Phase 14 database URL and identity variables supplied by the isolated test runner. Synthetic account passwords are generated and saved locally in `.phase14-local/phase14-test-accounts.json`; they are not printed or checked in.

## Billing/local behavior

- Existing organization plan and entitlement systems remain authoritative. No catalog values, plan prices, quotas, or commercial policies were invented.
- Basic is absent from the migrated fixture catalog; BASIC/BUSINESS/ENTERPRISE commercial values are not all approved. Checkout remains blocked and no paid subscription or entitlement is fabricated.
- Razorpay credentials are blank and provider mode, checkout approval, webhook, and entitlement bridge flags are disabled. No external provider call or live payment was made.
- Existing legacy Procurement records are preserved; there is no separate Procurement checkout. The authenticated tests verify read-only repeated Procurement configuration reads and legacy/core separation behavior.
- Existing migration rehearsal confirms the Procurement migration can drop legacy webhook/outbox tables/columns and change request states in the synthetic target. This is a detected destructive effect, not approval to deploy it to shared databases.

## Readiness decision

Code/build and key authenticated billing journeys are locally verified. A user cannot currently launch the full local app with the supplied one-command helper due to the environment-file safety gate, and the requested broad route, expired-session, and accessibility audits are not all represented by the focused 4-test browser suite. Keep status at **PARTIALLY READY** until startup can be safely authorized/configured and the remaining browser coverage is run.
