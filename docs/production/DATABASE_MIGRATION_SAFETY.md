# Database and Migration Safety — 2026-10-27

## Current source and local verification

- Current checkout has **80** Prisma migration directories; no historical migration file was rewritten in this session.
- `npm test` created a fresh disposable PostgreSQL cluster, applied all 80 migrations and completed **190/190** backend tests. The cluster was stopped and its temporary directory removed by the harness.
- Prisma schema validation passed. Migration safety policy passed **3/3**; release-gate policy passed **6/6**.
- Existing artifact `docs/billing/PHASE13_MIGRATION_REHEARSAL_EVIDENCE_phase13-c52bf060-6419-450a-867d-7520ee365cbf.json` records `completed=true`, 24/24 synthetic scenarios and backup/restore assertions. It is historical evidence from its recorded system identifier/temporary cluster, not production evidence.
- Two current Phase 13 attempts failed before the first scenario with `connect EACCES 127.0.0.1:<port>` (including an OS-selected and a caller-selected port). Their generated evidence files record `caseCount=0`; they do not supersede the older successful artifact.

## Destructive migration finding

`20261019130000_bidmi_owned_procurement` changes/removes legacy Procurement integration objects/data. The migration safety test confirms this is in the explicitly reviewed historical set and separately checks that Core billing tables/legacy subscription rows are not targeted. The prior synthetic preservation scenario passed. Customer impact and acceptable loss are not established by synthetic evidence.

## Required before shared deployment

- Identify each target’s migration ledger/checksums and schema drift without applying migrations.
- Review a forward-compatible remediation/preservation plan for the historical destructive migration; never rewrite an applied migration.
- Verify environment-matched backups and restore them into a separate target; obtain impact approval and define rollback.
- Validate SQL-owned partial indexes and referential integrity on a protected staging copy.

No shared database was connected to or changed. `prisma db push`, reset, and shared migration commands were not run. Production backup/restore is UNVERIFIED.
