# Phase 19 Test Results — 2026-10-28

## Automated checks

| Check | Result |
|---|---|
| Backend full fresh-isolated suite | 195 passed, 0 failed, 0 skipped |
| Backend typecheck | Passed |
| Backend build | Passed |
| Frontend configured lint | Passed |
| Additional ESLint for changed E2E/config files | Passed |
| Frontend production build | Passed; existing Vite native-config `__dirname` warning |
| Prisma schema validation | Passed |
| Migration safety audit | 3/3 passed |
| Release-gate policy tests | 6/6 passed |
| Full Playwright invocation in one shared auth window | 26 passed, 6 skipped, 3 failed (35 total) |
| Playwright specs run in fresh guarded runtime windows | 29 passed, 6 skipped, 0 failed (35 total) |
| Procurement on three independent tenants | 3 successful fixture runs; one initial teardown timeout, then fixture retry passed |

The three single-process failures were two MFA verifications and procurement Buyer login returning 429 after shared-IP auth requests accumulated. Spec batching with guarded app restarts reset only the local process limiter and all executable specs completed without failure. This does not make the monolithic invocation green.

Six skips: five `billing-management.spec.js` scenarios require separately supplied authenticated synthetic storage-state files; one Vendor production-only test is intentionally skipped.

## Runtime and database proof

- Frontend health route: HTTP 200 at `127.0.0.1:5174`.
- Backend health route: HTTP 200 at `127.0.0.1:5000/api/v1/health`.
- PostgreSQL: `bidmi_phase14_local`, role `bidmi_phase14`, loopback port `55435`, system identifier `7701228541951836008`, marked Phase 14 disposable instance; **80 applied migrations**.
- Process executable/command lines matched the guarded service record. Backend runs `node --import=tsx src/index.mts` with the current project source. Provider mode and paid entitlement bridge are disabled.
- Read-only queries verified per-tenant RFQ, issued PO, audit, and notification rows for the three Phase 19 fixtures; see [repeatability report](PHASE19_PROCUREMENT_REPEATABILITY.md).

## Remaining and blocked

- `npm run release:check` still requires an operator-approved environment evidence JSON. No such evidence was created or assumed; policy unit tests pass, operator release evidence is unverified.
- Automated Axe checks, full keyboard/modal/error/table accessibility, exhaustive interactive-control matrix, duplicate quote contract, and direct cross-tenant document-ID access remain unverified.
- The monolithic suite remains failed on shared-IP limiter interactions; billing-management remains partially skipped.
- No external Razorpay request, SMTP send, shared/production database change, migration, charge, paid entitlement activation, or production deployment occurred.
