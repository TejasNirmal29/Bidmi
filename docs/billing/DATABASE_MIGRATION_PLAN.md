# Billing database migration plan

## Phase 1 migration

Migration: `backend/prisma/migrations/20261025120000_bidmi_core_billing/migration.sql`.

The SQL is additive: it creates billing enums, nine billing tables, unique/index/check constraints, and foreign keys to existing `plans` and `organizations`. It does not alter or delete existing tables, update existing organization rows, assign plans, seed commercial data, or touch the Iravya Procurement add-on.

### Constraints reviewed

- One `BillingCustomer` per organization; provider customer ID unique.
- Versioned `PlanPrice` uniqueness by plan/interval/version; approved prices require an amount, effective start, provider plan ID and three-letter currency.
- One current subscription per organization via a PostgreSQL partial unique index. Terminal historical rows remain.
- Organization-scoped idempotency for subscriptions and payments; one status-history idempotency key per subscription.
- Composite tenant foreign keys ensure a subscription's billing customer and payment/invoice subscription belong to the same organization.
- Provider subscription/payment IDs, webhook event IDs, invoice payment links and per-organization invoice numbers are unique.
- Amounts/counters are nonnegative; invoice issue states require an invoice number; period bounds are ordered.

### Before applying in any environment

1. Confirm the exact checkout/commit and inspect all current worktree changes; do not regenerate or reset generated Prisma files without comparing their current state.
2. Use a disposable isolated PostgreSQL database with no production data. Validate the Prisma schema and apply the migration there.
3. Compare Prisma's generated migration expectations to the checked-in SQL; review enum/table names, PostgreSQL partial index predicate, and composite FK ordering.
4. Verify rollback by restoring the isolated database backup or dropping only that disposable database. Do not run a destructive reset command against any shared database.
5. For production, take and verify a backup, use the existing migration deployment workflow, monitor lock/latency, and have an operator-approved forward-recovery plan. No production migration was run for Phase 1.

There is no backfill and no down migration. A rollback after deployment should be a reviewed forward migration; dropping billing tables would destroy financial records and is not an automatic rollback.

## Prisma client generation

The Prisma schema has been extended, but the checked-in generated client already has extensive pre-existing user changes (including existing Iravya model removals/additions). Phase 1 validation must record those files before generation and review any generated diff; generated client files were not rewritten by this implementation. Runtime repository SQL uses explicit typed raw queries and does not depend on generated billing delegates.

The one-current-subscription partial unique index is represented in the Prisma schema through its existing Prisma 7 `partialIndexes` preview feature and uses the same mapped database index name as the migration.

## Outstanding database verification

An isolated database URL was not available/used. Prisma schema validation and SQL static review are recorded in `PHASE1_TEST_REPORT.md`; migration application/rehearsal and production database state remain unverified.
