# Phase 11 Schema Drift and Migration History

## Evidence scope

The full 80-migration chain was deployed to fresh Database A inside the Phase 11 disposable cluster. Prisma history contained 80 finished rows, with no failed or rolled-back rows; the rehearsal also compared each local `_prisma_migrations.checksum` to SHA-256 of the corresponding local `migration.sql`. This validates only the synthetic fresh install from this working tree.

`prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` returned **2 (differences found)**. Prisma validation itself passes. The database/schema comparison reported no missing tables, columns, enums, or defaults; it reported index/FK drift only:

| Diff finding | Likely explanation from source review | Action before release |
|---|---|---|
| `billing_provider_operations(providerMode, targetProviderObjectId)` index exists in SQL but is absent from the Prisma model. | Added by `20261027120000_core_billing_lifecycle` as a partial lookup index (`targetProviderObjectId IS NOT NULL`). | Add a matching Prisma partial-index declaration or document a deliberately SQL-owned index and prevent future schema diff from dropping it. Verify Prisma 7 representation and name. |
| Partial unique `budget_transactions(purchaseOrderId)` appears as an extra unique index. | Deliberate partial invariant `type='SPEND' AND purchaseOrderId IS NOT NULL`; the Prisma model explicitly comments that the partial unique is SQL-owned. | Preserve it; do not accept generated diff that drops it. Add a stable migration-drift allowlist/representation decision. |
| Partial unique indexes on `purchase_orders(rfqId)` and `purchase_orders(parentPoId)` appear as extra unique indexes. | SQL enforces one non-canceled LIVE root PO per RFQ and one open revision per parent; Prisma model declares ordinary indexes but not these filtered uniqueness rules. | Treat as business invariants. Model them if supported, or preserve as SQL-owned indexes with regression checks; never apply a diff that drops them. |
| Unique index on `users(email)` appears extra. | Tenant SQL uses org/email uniqueness and a partial unique platform-email rule for `organizationId IS NULL`; the current Prisma model represents the composite rule but not the partial global rule. | Verify exact partial predicate and retain platform-account email uniqueness. |
| Unique indexes on `(organizationId,gstNumber)` and `(organizationId,panNumber)` appear extra. | SQL adds partial org-scoped uniqueness for non-null values; Vendor model does not express these filtered indexes. | Confirm policy and model/preserve both constraints. |
| Two `vendors(supplyCategories)` indexes appear extra. | SQL adds a GIN array index and a Procurement-only partial GIN index; the Prisma model has no corresponding `@@index`. | Inspect `pg_indexes`/`pg_get_indexdef` in each authorized environment, then represent/preserve intentionally. |
| An `rfq_vendors(rfqId)` index appears extra. | The table's composite primary key already starts with `rfqId`; a separate old index may be redundant. | Verify actual index definition and query usage before deciding to drop; this is not an automatic cleanup. |
| Procurement category index reported renamed from `..._name` to `..._name__idx`. | The SQL identifier is 63-byte-truncated by PostgreSQL; Prisma computes a distinct truncated default name. The indexed columns appear to match. | Set a stable explicit map name and check the physical definition. Avoid churn-only migration. |
| Item-offer source-sourcing FK and index reported renamed from camelCase identifiers to snake_case identifiers. | Migration SQL created camelCase object names while `@map` fields lead Prisma to derive snake_case names. | Add explicit constraint/index `map` names or a reviewed rename-only migration after shared-history inspection. Preserve `ON DELETE SET NULL` and index columns. |
| Current organization subscription partial unique is reported as a removal plus addition on the same `organizationId` columns. | The current schema and migration both intend the active-status partial uniqueness rule, but the diff output does not print predicate/name details. | Exact physical predicate/name was not independently retained in this run; treat as unresolved and inspect `pg_get_indexdef` before any generated migration. |

Prisma diff direction was from the migrated database to the Prisma schema. A displayed “removed” object means Prisma's target schema does not currently represent that physical object; it is not evidence that the database lacks a required constraint. A generated SQL script was not executed. Do not run `migrate diff --script`, `db push`, or apply any resulting drop statements as a drift fix.

## Enum and DIAMOND compatibility

The existing `IravyaProcurementTier` enum matches the current historical SQL: `TRIAL`, `SILVER`, `GOLD`, `PLATINUM`. It does **not** contain `DIAMOND`. The fixed plan mapping documentation and pure resolver refer to DIAMOND, but this is not persisted or enabled. This is a product/schema representation gap, not a discrepancy in the fresh database versus current Prisma schema.

## Migration history and environment drift

- Fresh local database: 80/80 applied, checksum comparisons performed against this working tree by the rehearsal harness.
- Shared migration ledger, applied names, checksums, manual DDL and environment-specific drift: **UNKNOWN**; no shared database was accessed.
- Git state: 68 paths under the migration root are tracked (including the migration lock), while 13 of the 80 migration directories are untracked in the dirty tree. This checkout is not a safe source of truth for inferring a shared release history.
- No duplicate constraint was identified by the Prisma diff output, but physical constraint names and delete actions still require authorized environment inspection.

## Safe next step

On each shared environment, use an approved read-only identity to collect `_prisma_migrations` names/checksums and catalog definitions (`pg_indexes`, `pg_constraint`, enum labels, columns/defaults). Compare the exact versioned SQL and record manual changes. Resolve representation gaps in Prisma schema or with explicit forward migrations only after confirming which invariants each production service depends on. Do not reconcile by dropping physical indexes or constraints.
