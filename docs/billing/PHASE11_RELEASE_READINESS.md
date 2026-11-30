# Phase 11 Release Readiness

## Status: NO-GO for shared-environment migration or production release

The local evidence proves that the current 80-migration chain can create a fresh PostgreSQL database and reproduces the Procurement migration's data loss on synthetic records. It does not authorize deployment to development, staging, or production.

| Gate | Status | Evidence / blocker |
|---|---|---|
| Full chronological migration inventory | PASS for current dirty checkout | 80 migration directories captured in [PHASE11_MIGRATION_INVENTORY.md](./PHASE11_MIGRATION_INVENTORY.md). |
| Static destructive SQL checks | PASS | 3 migration safety tests pass; reviewed-lossy allowlist protects against unreviewed SQL classes. |
| Fresh migration chain | PASS locally | Prisma applied 80 migrations on new isolated PostgreSQL 18 Database A. |
| Populated Procurement cutover rehearsal | PASS as synthetic reproduction | Data loss and status transforms verified in Database B; actual shared counts remain unknown. |
| Backup and separate restore | PASS for synthetic fixture | Custom-format backup restored to Database C; row/state comparison passed. Not a production RTO/RPO proof. |
| Prisma schema drift | BLOCKED | Diff found extra partial/SQL-owned indexes, naming differences, and unresolved partial unique representation. Do not apply generated drops. |
| Shared migration history/checksums | UNKNOWN / BLOCKED | No authorized read-only shared database inspection. Current tree is dirty; 13 migration directories are untracked. |
| Destructive Procurement history | BLOCKED | Legacy outbox, webhook dedupe and callback/retry metadata are irrecoverably removed by the historical migration without archive. Shared cohort counts and retention approval are unknown. |
| Other populated destructive migrations | BLOCKED | No production-shaped fixture rehearsal for bid-round consolidation, tenancy/config, orphan cleanup, identifier rewrite, financial dedupe, or actor nulling. |
| DIAMOND and entitlement activation | NO-GO | Enum/API/legacy consumer compatibility is incomplete; no capability policy or migration was approved. |
| Shared DB/customer/Razorpay changes | NONE | No shared migration, customer data change, entitlement cutover, or Razorpay call occurred. |

## Required before any shared rollout

1. Reconcile the 80 local migration folders against the actual committed release source and each authorized environment's `_prisma_migrations` ledger/checksums; resolve 13 untracked migration directories before packaging.
2. Obtain authorized read-only catalog evidence for each target, including exact index predicates/names and constraint actions. Resolve the Prisma diff without dropping SQL-owned invariants.
3. Quantify real per-environment Procurement event/outbox/callback/retry data and obtain retention, support, and customer-impact decisions. Use a reviewed archive/expand-contract sequence for future environments if the historical migration is unapplied.
4. Run populated rehearsals for the other P0/P1 historical destructive transformations with backups, checksums, row maps, FK checks and a separate restore target.
5. Obtain approval for DIAMOND capability values and legacy precedence before adding schema/API persistence or authorization.
6. Have the environment DBA and application/data owners approve deployment ordering, lock window, backup, recovery point, and rollback/forward plan.

See [PHASE11_MIGRATION_REMEDIATION_PLAN.md](./PHASE11_MIGRATION_REMEDIATION_PLAN.md) for safe preflight and recovery sequencing. A successful empty-database deploy or this synthetic rehearsal is not evidence that a real populated database is safe to migrate.
