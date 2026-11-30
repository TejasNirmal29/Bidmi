# Phase 12 Backup and Recovery Plan

## Before an authorized migration

- Name the environment owner, DBA, application owner, data owners and decision authority. Obtain change approval and stop criteria.
- Take a PostgreSQL-consistent backup covering all required databases, roles/ownership, extensions, large objects, sequences and relevant configuration. Capture exact source identity, timestamp, tool/version, archive size, encryption/key reference and SHA-256.
- Preserve targeted exports for every at-risk table/column and key mapping, with row counts and hashes. Keep secrets and raw customer data out of ordinary logs.
- Verify archive integrity and restore to a separate isolated PostgreSQL target with matching extensions/roles. Validate counts, constraints, application reads, and backup completeness before any source mutation.
- Confirm encrypted retention, access controls, off-host copy, WAL/PITR continuity, target RPO/RTO, storage capacity and retention owner. These require environment-specific approval.

## Recovery decision

If migration validation fails before commit, stop and use the migration team's approved transaction/recovery procedure. If a committed transformation loses data, prefer a reviewed forward repair/archive restoration for affected records when safe. Whole-database restore is a coordinated recovery: it can discard legitimate writes after the backup. Establish write freeze, recovery point, replay/capture of later writes, and customer-impact plan before choosing it.

Do not restore over the source as a test. A separate-target restore is mandatory before release. Record exact commands, identities, checksums and post-restore validation in the environment's controlled change record, not in public docs.

## Phase 12 evidence and limits

Phase 12 synthetic fixtures produced successful `pg_dump -Fc` and `pg_restore` to separate disposable databases for all eight cases. Archive sizes ranged from 75,820 to 135,513 bytes; observed restore times ranged from 362 to 842 ms. These values only describe tiny test fixtures and are not production RPO/RTO, retention, encryption, or backup-integrity evidence. Shared-environment backup state is unknown.
