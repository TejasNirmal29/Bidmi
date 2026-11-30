# Phase 7 DIAMOND Representation and Migration Plan

## Current state

PostgreSQL type `"IravyaProcurementTier"` currently contains `TRIAL`, `SILVER`, `GOLD`, and `PLATINUM` (created in migration `20261013120000_iravya_procurement`). Prisma schema, generated client, Zod admin DTO, `subscriptionSyncPolicy`, Platform organization editor, and offer-level comparisons all encode the same four values. Existing records must remain byte-for-byte unchanged.

## Proposed additive representation

Use the existing PostgreSQL enum and append `DIAMOND` with a reviewed forward-only migration:

```sql
ALTER TYPE "IravyaProcurementTier" ADD VALUE IF NOT EXISTS 'DIAMOND';
```

The matching Prisma enum addition and generated client update must ship with code that tolerates the value. No column/table/row rewrite or PLATINUM conversion is required. Do not populate any row with DIAMOND until a later authorization release has approved tier capabilities and the old application version is no longer serving writes/reads that cannot handle the new enum.

## Preconditions and verification

Before merge/deploy, verify exact PostgreSQL major version and enum type name in an isolated database; validate Prisma schema; generate client from current schema; apply migration in-order on a disposable DB; test old-row counts/values and enum ordering; run all billing and Procurement integration tests; verify API DTOs, generated OpenAPI/type consumers, frontend tier display, reports, sorting/comparisons, and admin validation. PostgreSQL enum values cannot be safely removed as a routine rollback, so rollback is an application rollback that leaves the additive value unused, not `DROP VALUE`.

The active checkout has extensive unrelated schema/generated-client changes and the PostgreSQL services visible on this machine are not identified as an approved BID MI disposable target. Docker is installed but its daemon did not respond. No database was connected, created, or modified in Phase 7. Therefore no migration was added or applied. The SQL above is a reviewed design proposal, not an executable release artifact.

## Rollback and safety

Keep existing `PLATINUM` data and behavior. If application deployment must roll back before any DIAMOND row is written, retain the extra enum member and restore the old application. If a DIAMOND row is ever persisted, rollback must first keep a compatible reader or perform a separately approved, audited, cohort-aware forward correction; never blindly rewrite DIAMOND to PLATINUM. Preserve backups and test restoration before any shared rollout.

The historical destructive Procurement migration remains a separate blocker. See `PHASE3A_MIGRATION_REVIEW.md`; its deployment ledger is unknown, and it must not be edited/applied as part of this enum plan.
