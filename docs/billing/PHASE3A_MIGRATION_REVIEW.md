# Phase 3A — Procurement Migration Review

## Review target

Reviewed `backend/prisma/migrations/20261019130000_bidmi_owned_procurement/migration.sql` without editing it. Git status shows this migration as untracked in the current checkout. That does not establish whether it has been applied in any shared environment; no development, staging, or production database was queried.

The migration:

1. Rewrites `SENT_TO_RIPL` to `RESPONSE_RECEIVED` when an offer exists and otherwise to `APPROVED`.
2. Rewrites every `DELIVERY_FAILED` request to `APPROVED`.
3. Drops `iravya_procurement_webhook_events` and `iravya_procurement_sync_outbox`.
4. Drops subscription `sync_version`.
5. Drops request fields `riplRequestId`, `deliveryAttempts`, `lastDeliveryError`, and `sentToRiplAt`.

## Populated disposable rehearsal

Created an isolated PostgreSQL 18.1 instance on loopback port 55441. The rehearsal applied the 68 migrations through `20261019120000_platform_procurement_offer_controls`, then inserted synthetic, explicitly named fixtures: one active TRIAL subscription (quota 5, `sync_version=7`), three requests (two `SENT_TO_RIPL`, one `DELIVERY_FAILED`), one offer for one sent request, one pending outbox payload, and one webhook replay key. No business/customer data was copied.

A custom-format `pg_dump` was taken before the destructive migration. Prisma then applied the migration and all later migrations in order through `20261026120000_billing_product_ownership`. The migration chain succeeded on that fixture database.

Observed results:

| Data | Before | After |
|---|---:|---:|
| Fixture requests | 3 | 3 retained |
| `SENT_TO_RIPL` with an offer | 1 | `RESPONSE_RECEIVED` |
| `SENT_TO_RIPL` without an offer | 1 | `APPROVED` |
| `DELIVERY_FAILED` | 1 | `APPROVED` |
| Related service offer | 1 | 1 retained |
| Active Procurement trial row / quota | 1 / 5 | 1 / 5 retained |
| Pending outbox record | 1 | dropped with table |
| Webhook replay key | 1 | dropped with table |
| `sync_version` value | 7 | column dropped |
| RIPL request ID / attempts / error / sent time | populated on all 3 fixtures | columns dropped |

Catalog inspection found the outbox’s own foreign key to `organizations`; there were no inbound foreign keys referencing either dropped table and no dependent SQL views in the rehearsal schema. The outbox foreign key disappeared with its table. This only describes the synthetic schema, not custom objects or operational jobs in a real environment.

Restoration was rehearsed by restoring the pre-migration custom-format dump into a second empty disposable database. It recovered all three fixture requests, the outbox row, webhook key, and `sync_version=7`. This verifies the local backup/restore procedure, not backup validity or recoverability for any shared environment.

## Decision and blocker

The migration is data-lossy for pending integration state, replay protection, diagnostic delivery history, callback correlation, and retry/version metadata. Since its deployment state in every target environment is unknown and it is untracked here, do not apply it to a populated database or silently rewrite it.

Before any deployment, inspect `_prisma_migrations` in every environment and inventory affected statuses/columns/tables, dependent database objects, active outbox jobs, webhook replay-retention needs, and backups. If it has never been applied anywhere, obtain review before replacing it with a forward-safe migration that retains old rows/tables/columns or copies them into an approved archive before any status normalization. If already applied, do not edit migration history; recover deleted data only from a verified pre-migration backup and use a new reviewed forward migration for any schema repair. Do not drop retained state until product/data owners approve retention and operators prove no consumers remain.
