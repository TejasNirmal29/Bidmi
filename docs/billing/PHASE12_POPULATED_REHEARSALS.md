# Phase 12 Populated Migration Rehearsals

## Isolation

The runner `backend/test/run-phase12-populated-rehearsals.mjs` creates a new, uniquely named local PostgreSQL cluster and synthetic databases. It does not load application `.env` files or connect to development, staging, or production. It verifies its run identity and removes only the cluster directory it created. Command: `npm run test:migrations:phase12` from `backend/`.

## Results

All eight database cases completed with exit code 0 and `restoreVerified: true`. Each case created a custom-format backup before the target migration and restored it into a separate empty database. These are tiny fixtures; measured times are tool/test evidence, not recovery objectives.

| Case | Synthetic before/after evidence | Archive / separate restore |
|---|---|---|
| Notification orphan FK | 2 notifications before, including 1 orphan; 1 valid notification remained. | 75,820 bytes; restore verified, 362 ms. |
| Weighted evaluation removal | Five score/weight columns dropped; ranking row ID and amount remained. | 110,951 bytes; 674 ms. |
| Clarifications removal | One clarification row/table and RFQ flag removed; RFQ remained. | 110,635 bytes; 541 ms. |
| Bid rounds removal | 3 quotations, 3 lines, 2 rankings; selected `p12-q-low` Revised and its line plus `p12-rank-low` remained. | 108,009 bytes; 619 ms. Awards/PO and every quote child were not represented. |
| SaaS tenancy | One config, user, vendor, RFQ, notification and entity counter; selected settings copied, tenant IDs assigned, `platform_config` removed. | 110,849 bytes; 484 ms. Duplicate/collision populations were not represented. |
| Isolation hardening | Duplicate RFQ/quotation lines and a valid budget transaction; one line of each duplicate set retained and transaction tenant assigned. | 126,585 bytes; 589 ms. |
| SPEND exact chain | Exact predecessor had already enforced unique SPEND-per-PO; one valid spend row remained. | 135,513 bytes; 842 ms. |
| SPEND drift fault injection | Disposable-only removal of predecessor index allowed duplicate fixture; target deleted older row and kept newer. This is controlled drift injection, not exact-chain state. | 135,050 bytes; 769 ms. |

The same overall validation sequence also reran the Phase 11 populated Procurement cutover rehearsal. It retained one synthetic ACTIVE/TRIAL subscription, three requests and one offer while measuring removed webhook/outbox records and delivery metadata; the pre-change backup restored to a separate database. See [Phase 11 populated rehearsal](./PHASE11_POPULATED_DATA_REHEARSAL.md) and [backup report](./PHASE11_BACKUP_RESTORE_REPORT.md).

## Limits

- Fixtures are synthetic and minimal, not customer exports or production-volume copies.
- These rehearsals establish transformation behavior for represented rows only. Review the [destructive migration matrix](./PHASE12_DESTRUCTIVE_MIGRATION_MATRIX.md) for gaps.
- Shared environment identity, history, row counts, schema, backups, and approvals were not inspected.
