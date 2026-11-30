# Phase 12 Environment Preflight

This is a read-only evidence checklist. It is not an authorization to connect to or change any shared database. Do not place connection strings, tokens, customer data, or secret values in this report.

## Authorization and target identity

Record an approved change/reference ID, environment owner, operator, timestamp, and permitted actions. Verify using the approved connection that `inet_server_addr()`, `inet_server_port()`, `current_database()`, `current_user`, `version()`, expected environment marker, and TLS/auth method match the approved target. Stop on any mismatch; never fall back to a different reachable database.

## Read-only evidence to capture

- PostgreSQL server version, database identity, extensions, relevant roles/ownership, collation/encoding.
- `_prisma_migrations`: migration names, checksums, started/finished/applied timestamps, rolled-back and failed rows; compare each checksum to the exact approved source manifest.
- Pending migrations and exact application order, including untracked source review and any manually applied DDL/baselining.
- Catalog definitions for all drift objects: `pg_indexes`/`pg_get_indexdef`, `pg_constraint`, FK actions, columns/defaults/nullability, enum labels, partial predicates.
- Count-only or key-grouped preflight for affected rows: orphans, duplicate groups, nullable ownership, lossy columns, dropped tables, statuses, balances, and dependent objects.
- Backup timestamp, scope, encryption/key custody, retention, integrity verification, separately restored target, RPO/RTO and owner approval.
- Application release compatibility and feature flags; confirm Razorpay live mode and entitlement/Procurement cutover stay disabled.

## Recorded current evidence

- No development, staging or production database was connected to or modified during Phase 12.
- The user-provided prior terminal output reported `bidmi_dev` at `localhost:5432` with four billing migrations pending (`20261025120000`, `20261025130000`, `20261026120000`, `20261027120000`). This is historical user-supplied evidence only; it was not refreshed or independently authenticated in this phase, and does not authorize applying migrations.
- The synthetic isolated migration runner verified its own identity and migration ledger. That evidence does not substitute for any shared environment's ledger.

## Stop conditions

Unknown target identity; incomplete or conflicting migration history; checksum mismatch; failed/rolled-back migrations; unresolved physical schema drift; pending unreviewed destructive migration; absent verified backup/restore; unapproved row transformation; no named owner approval; or live payment/entitlement flag enabled contrary to release scope.
