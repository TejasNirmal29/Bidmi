# Phase 11 Migration Test Report

## Tests executed

| Check | Result |
|---|---|
| Migration directory inventory | 80 directories, sorted by Prisma lexical order; PostgreSQL migration lock verified. |
| Static migration safety audit | PASS: 3/3 tests: 80-entry order/provider check; lossy SQL restricted to reviewed historical migration IDs; Procurement migration constrained to legacy Procurement objects and subscription row preservation. |
| Fresh Database A migration | PASS: Prisma `migrate deploy` applied all 80 migrations successfully to an identity-verified disposable PostgreSQL 18 cluster/database. |
| Local migration history | PASS: 80 finished migration rows; local file SHA-256 compared to Prisma history checksums; zero failed/rolled-back rows and zero local checksum mismatches. |
| Populated Database B upgrade | PASS: 68 earlier SQL files applied, synthetic Procurement fixture inserted and validated, target plus 11 later files applied. Data changes matched documented outcomes. |
| Database C restore | PASS: custom-format backup restored into separate empty database; fixture row counts and states matched pre-migration snapshot. Latest repeat restore took 640 ms for the small fixture. |
| Schema drift | Prisma diff returned exit code 2 (differences found); see [PHASE11_SCHEMA_DRIFT.md](./PHASE11_SCHEMA_DRIFT.md). This is an audit finding, not a migration-run failure. |
| Prisma schema validation | PASS; `prisma validate` reported schema valid. |
| Backend regression and integration suite | PASS: `npm test` ran all 178 tests on a newly initialized, identity-verified disposable PostgreSQL cluster; 178 passed, 0 failed, 0 skipped. |
| Backend TypeScript | PASS: `npm run typecheck`. |
| Prisma schema validation | PASS: `npx prisma validate`. |
| Shared DB, live payment, or customer data | NONE. No shared DB queried or modified; no Razorpay call; no live customer data. |

## Rehearsal evidence

The static SQL safety test is available as `npm run test:migrations:safety-audit`; it fails when a new destructive/data-changing migration appears outside the explicit reviewed allowlist. The identity-checked populated rehearsal is available as `npm run test:migrations:procurement-rehearsal`; it owns only a fresh local PostgreSQL cluster and removes its temporary files.

The first sandboxed populated-rehearsal attempt was blocked by local loopback `EACCES` after the disposable server started. The same runner then completed successfully with the required local loopback permission. Both runs used only per-run disposable clusters; no existing database was contacted.

The synthetic Procurement loss profile was: 1 webhook row, 1 outbox row, 3 callback references, 3 attempt values, 3 delivery errors, 3 sent timestamps, and sync version 7 removed. One active Procurement subscription, three requests, and one offer remained; status mapping was verified. The latest backup was 168,335 bytes (SHA-256 `81a931302830bdf6735e1de47404ce0e8949b0039d66cc4292ed5878f633e92c`); restore to the separate Database C took 640 ms and preserved the complete pre-migration fixture.

## Known limits

- This rehearsal does not populate every historical table or exercise every destructive migration against business-shaped records.
- It does not establish shared migration application state, checksum parity, manual schema changes, or production-volume behavior.
- The Prisma diff reports several extra SQL-owned/partial indexes and identifier mismatches. No generated SQL was executed to normalize them.
- DIAMOND is still absent from the stored Procurement enum; no entitlement activation was tested or performed.
