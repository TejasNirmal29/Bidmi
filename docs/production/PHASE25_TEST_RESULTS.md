# Phase 25 — Test results

## Passed

| Check | Result |
|---|---:|
| Backend isolated suite | **220 passed, 0 failed, 0 skipped** |
| Fresh disposable PostgreSQL migrations | **85 applied**, including `20261028160000_customer_registration`; disposable cluster stopped/cleaned by the runner |
| Backend TypeScript typecheck | Passed |
| Frontend lint | Passed; new registration views/routes and browser spec included |
| Frontend production build | Passed (Vite emitted its existing `__dirname` config warning) |
| Prisma schema validation | Passed |
| Migration safety audit | **3/3 passed** |
| Populated Procurement migration rehearsal | **Passed**; 85 migrations/checksums verified and synthetic backup/restore integrity passed |
| Release-gate policy | **6/6 passed** |
| Isolation policy | **5/5 passed** |
| Playwright discovery | **3 registration cases discovered** |

## Unverified / not run successfully

- Registration browser execution: two runs reached Vite ready but stalled before any test reported; **0 passed / 0 failed / 0 skipped results**. See `PHASE25_BROWSER_E2E.md`.
- Full grouped authenticated Playwright, complete customer registration against a disposable database, trial lifecycle and settings browser tests: not run.
- SMTP delivery, live local registration and the runtime database behind the user's PID 19568 log: not tested.
- Preserved `bidmi_phase14_local` database: no migrations or data writes were performed. Read-only access to port 55435 was unavailable during this turn; `.env.development` pointed to a different database and was not used as a fallback.
- Razorpay APIs, Dashboard, checkout, webhooks, public tunnel, production: not contacted or changed.

The mocked service tests verify transactional call shape and idempotence using test doubles; they are not database integration proof. The isolated runner proved that all 85 migrations apply to a fresh disposable PostgreSQL database. The populated rehearsal found no migration checksum mismatches and restored its synthetic backup successfully; its expected Prisma schema diff continues to report known legacy index drift (exit code 2), which that rehearsal permits.
