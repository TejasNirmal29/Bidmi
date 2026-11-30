# Phase 12 Schema Drift Resolution

## Scope

The comparison is from the synthetic database produced by all 80 current migration directories to `backend/prisma/schema.prisma`. It does not describe any shared environment. No generated SQL was applied. `npx prisma validate` passes.

## Resolution register

| Object | Finding | Classification and disposition |
|---|---|---|
| `billing_provider_operations(providerMode,targetProviderObjectId)` | SQL owns a partial lookup index where `targetProviderObjectId IS NOT NULL`; the Prisma model previously omitted it. | Resolved in the Prisma model using a partial `@@index` and explicit map name. Fresh rehearsal no longer reports this index as drift. The historical migration is unchanged. |
| `budget_transactions(purchaseOrderId)` | Additional partial unique index for SPEND rows with a non-null PO. | Deliberate SQL-owned financial invariant. Preserve. Do not accept a diff that drops it. |
| `purchase_orders(rfqId)` and `(parentPoId)` | Partial unique indexes for live root POs and open revisions. | Deliberate SQL-owned lifecycle invariants. Preserve pending explicit Prisma support and query-level regression coverage. |
| `users(email)` | Partial unique platform-user email index in addition to tenant email uniqueness. | Security/account invariant. Preserve; inspect exact predicate on each authorized target. |
| `vendors(organizationId,gstNumber)` and `(organizationId,panNumber)` | Partial uniqueness for present identifiers. | Tenant-scoped identity invariants. Preserve; do not create a generated drop. |
| `vendors(supplyCategories)` | GIN array index and Procurement-scoped partial GIN index are not represented in Prisma. | Deliberate SQL-owned query indexes. Preserve. Validate exact definitions and usefulness on each release target. |
| `rfq_vendors(rfqId)` | Extra index where the composite primary key starts with `rfqId`. | Possible redundant index, not proven redundant under workload. Retain pending catalog/query-plan evidence; no cleanup migration. |
| Procurement category name index | Physical name differs from Prisma's computed name; columns appear equivalent and PostgreSQL's identifier-length truncation is involved. | Name/representation drift only based on current evidence. Confirm `pg_get_indexdef` and exact columns before any name-only forward migration. |
| Iravya service-item-offer source-sourcing FK/index | Camel-case SQL object names differ from Prisma-derived snake-case names. | Likely identifier naming drift. Confirm columns, uniqueness, `ON DELETE SET NULL`, and exact definitions before considering a forward rename. No historical rewrite. |
| `organization_subscriptions` active-organization unique index | Diff displays a removal and addition on the same columns, but the physical predicate/name was not captured sufficiently to prove equivalence. | **Unresolved semantic drift.** Inspect `pg_get_indexdef` and compare status predicate, uniqueness, null semantics, and name on a separately authorized environment before release. |

## Guardrails and next steps

- The Phase 12 database rehearsals found no missing tables, columns, enum labels, or defaults in their fresh-install comparison. Remaining diffs are index/constraint representation, names, and the unresolved organization-subscription unique index.
- Never apply `prisma migrate diff --script`, `prisma db push`, or generated drop statements as an automatic repair.
- Shared-environment schema and migration ledgers remain unknown. Capture read-only `_prisma_migrations`, `pg_indexes`, `pg_get_indexdef`, and `pg_constraint` evidence under environment-specific approval.
- Treat SQL-owned partial indexes as required until a reviewed schema representation and tests prove otherwise.
- The existing Procurement tier enum still has no persisted `DIAMOND` value. This Phase does not add or activate it; commercial and authorization approval remains required.
