# Phase 11 Backup and Restore Report

## Rehearsal evidence

Database B contained only synthetic rows and the reconstructed schema immediately before the Procurement migration. Before applying that migration, the runner created a PostgreSQL custom-format archive with `pg_dump -Fc`.

| Field | Result |
|---|---|
| Archive size | 168,335 bytes |
| SHA-256 | `81a931302830bdf6735e1de47404ce0e8949b0039d66cc4292ed5878f633e92c` |
| Restore target | Separate empty Database C in the same identity-verified disposable cluster |
| Restore-over-source | No; Database B was not overwritten |
| `pg_restore` result | Success |
| Restore elapsed time | 640 ms for the small synthetic fixture; not a production RTO estimate |
| Verification | Subscription/request/offer and status snapshots matched the pre-migration baseline; webhook/outbox rows and callback/retry metadata were present after restore |
| Cleanup | Cluster, all three databases, archive, and per-run files removed after test completion |

The latest repeat rehearsal quantified destructive effects on Database B, then verified full pre-migration fixture recovery in Database C. The archive checksum identifies the temporary backup used in this run; the archive was intentionally removed with the isolated cluster and is not a retained operational backup.

## What this proves

- The installed PostgreSQL tools can create and restore a custom-format backup for this schema.
- Restore to a separate empty target recovers the tested Procurement data before the destructive migration.
- Backup restoration is a viable recovery path for the demonstrated loss in this synthetic scenario.

## What it does not prove

- It does not prove any shared environment has a current, valid, restorable backup.
- It does not establish production backup completeness, encryption, retention, permissions, WAL/PITR continuity, RPO/RTO, or role/extension recovery.
- It does not make the historical migration reversible. Recovery after deployment would require a pre-migration restore or a reviewed forward repair; restoring a whole database could discard legitimate writes made after the backup.
- The measured time cannot be extrapolated to customer-scale databases.

Before shared deployment, rehearse backup and restore with the environment's approved operator and retention policy, confirm a clean integrity check, record expected downtime/recovery point, and coordinate post-backup writes. Do not restore over a shared database as a test.
