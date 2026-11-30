# Phase 15.1 test report

## PostgreSQL EACCES diagnosis

The test runner successfully initialized PostgreSQL and `pg_ctl` reported the fresh temporary server started. The runner reserved a random high loopback port and wrote its exact database, role, port, PostgreSQL system ID, and instance marker into a temporary test config. Under the restricted command boundary, the first `pg` client connection to `127.0.0.1:<ephemeral-port>` failed with `connect EACCES` before migration or application tests began.

The same unchanged isolated runner succeeded when executed through the approved local execution boundary: it connected to the fresh cluster, verified identity, applied all 80 migrations, ran the complete test suite, and stopped and removed that temporary cluster. This establishes the restricted execution sandbox's loopback TCP permission as the cause. PostgreSQL startup, high-port selection, and runner configuration were successful. The evidence does not point to a port-owner conflict or Windows Firewall rule. No firewall or security control was disabled or changed.

## Checks and results

| Check | Result |
|---|---:|
| Prisma schema validation | Passed |
| Backend TypeScript check | Passed |
| Backend build | Passed |
| Full backend suite, `npm test` | 190 passed, 0 failed, 0 skipped |
| Focused Phase 15 billing unit tests | 18 passed, 0 failed |
| Release-gate policy tests | 6 passed, 0 failed |
| Isolation-policy tests | 5 passed, 0 failed |
| Frontend lint | Passed |
| Modified Playwright spec lint | Passed |
| Frontend production build | Passed; 4,048 modules |
| Authenticated, pricing, responsive, accessibility Playwright | 9 passed, 0 failed, 0 skipped |

The nine browser cases used synthetic Buyer Admin, Buyer Staff, Vendor, Iravya Vendor, and Platform Admin accounts. They covered Buyer billing/current plan/logout and blocked checkout; vendor portal login and billing denial; Buyer Staff billing and Platform pricing denial; Iravya Vendor sourcing; Platform Admin MFA and billing; Platform price proposal display, draft creation, revised draft and approval submission; monthly/yearly customer price display; missing BASIC definition; Enterprise contact-sales/starting price; and responsive/accessibility structure at 375, 768, 1024, and 1440 pixels. No Razorpay request was observed.

## Database and draft evidence

Authenticated tests used the existing disposable synthetic PostgreSQL database:

- Frontend during the run: `http://127.0.0.1:5174/`.
- Backend during the run: `http://127.0.0.1:51801/api/v1/health`.
- Database: `bidmi_phase14_local`, role `bidmi_phase14`, `127.0.0.1:55435`.
- PostgreSQL system identifier: `7701228541951836008`.
- Instance marker: `phase14-9234dbdffcb944f991396151bb5df8ca`.
- Prisma migration status: up to date (80 migrations); status was read-only.

The Platform Admin workflow persisted two synthetic Business monthly price versions (₹6,001 and ₹6,002) in this disposable database. Read-only SQL confirmed both have `isApproved=false`, no Razorpay plan ID, and no effective start date; the latest version has an approval-submission audit record. `plans` still contains zero BASIC rows. No subscription was created from these test drafts. The synthetic records remain only in the ignored disposable Phase 14 test database.

## Skipped or blocked

- None of the listed backend or Playwright tests were skipped in the final runs.
- The normal local startup helper remains guarded by the existing frontend environment-file check. The tests used the existing safe Vite harness with a temporary empty env directory and an explicit high loopback backend URL; the guard was not removed or bypassed.
- A pre-existing Node process was listening on `127.0.0.1:5000` without a matching local service-state record. It was not reused, inspected for environment variables, or stopped. The E2E backend therefore used isolated port `51801`.
- The Playwright Vite process and backend process started for the run were stopped after the suite. The database was already running before this turn and was left running.

## Safety evidence

- No migration was added, rewritten, or applied to a shared database.
- Only identity-verified synthetic fixtures and draft `PlanPrice` records were written to the disposable test database.
- No organization plan assignment, customer entitlement, Procurement access, or legacy Procurement record was changed.
- No Razorpay API call, payment, production credential use, or outbound email occurred.
- The existing frontend env-file guard remains intact; Vite was explicitly configured to use its isolated empty env directory.
