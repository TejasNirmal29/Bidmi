# Phase 2B test report

## Environment

Tests ran on 25 October 2026 against the isolated local PostgreSQL 18.1 database documented in `PHASE2B_DATABASE_VERIFICATION.md`. A temporary Node preload worked around the Windows sandbox's `os.userInfo()` failure when Node initialized; the preload was removed after each command.

## Results

- Focused billing domain/provider/unit suite: 23 passed, 5 database-dependent cases skipped in the no-DB invocation, 0 failed.
- Focused billing integration suite against disposable PostgreSQL: 6 passed, 0 failed. Coverage includes schema constraints, tenant isolation, concurrent unique subscription creation, provider operation idempotency/ambiguous timeout, webhook deduplication/leases/retry/quarantine/rollback, worker recovery, payment deduplication and no activation without commercial approval, and reconciliation.
- Full backend regression suite: 117 passed, 5 database-dependent cases skipped because the standard no-database run does not set `BILLING_TEST_DATABASE_URL`, 0 failed.
- Backend TypeScript check: passed.
- Prisma schema validation: passed. Prisma migration status against the isolated test database: 78 migrations found, database up to date.
- Backend production bundle: passed.
- Frontend ESLint: passed.
- Frontend production build: passed; Vite emitted its existing config-loader `__dirname` warning.
- `git diff --check` is not clean across the whole repository because the pre-existing dirty tree contains CRLF/trailing-whitespace differences in generated Prisma files. Billing-specific source/docs whitespace was checked separately.

No live Razorpay account, test credentials, checkout, charge, invoice, production database or production deployment was used.
