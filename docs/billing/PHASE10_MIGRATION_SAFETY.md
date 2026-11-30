# Phase 10 Procurement Migration Safety

## Reviewed migration

`backend/prisma/migrations/20261019130000_bidmi_owned_procurement/migration.sql`:

- changes `SENT_TO_RIPL` request status to `RESPONSE_RECEIVED` when an offer exists, otherwise to `APPROVED`; converts `DELIVERY_FAILED` to `APPROVED`;
- drops `iravya_procurement_webhook_events` and `iravya_procurement_sync_outbox`;
- drops `sync_version` from `iravya_procurement_subscriptions`;
- drops `riplRequestId`, `deliveryAttempts`, `lastDeliveryError`, and `sentToRiplAt` from service requests.

These operations remove retained replay/outbox state and callback metadata, and rewrite historical request states. A clean-database migration pass is not data-retention or restore evidence.

## Phase 10 result: NOT REHEARSED against populated pre-migration data

The fresh test run applied all 80 migrations to an empty disposable database. It did not create populated pre-migration rows, inspect database-object dependencies, take a pre-migration backup, apply the target migration to that populated fixture, restore the backup, or compare the restored records. Therefore, the acceptance criterion for populated-data safety remains open; no safe shared deployment claim is made.

No shared-environment migration ledger was inspected. No development, staging, or production DB was connected to, modified, or used for migration status.

## Forward-safe review plan

Before a shared release, build a separate disposable pre-target schema from the migration chain immediately before `20261019130000_bidmi_owned_procurement`. Insert synthetic request rows for each status/offer combination and synthetic webhook/outbox/subscription metadata; enumerate dependent views, triggers, constraints, jobs and application readers; make a native PostgreSQL backup; apply the exact historical migration without editing it; assert expected status changes and dropped data/columns; restore to a distinct fresh instance; compare row counts/content and validate the restored application schema. Capture migration-ledger evidence only through an authorized read-only shared-environment process. If already deployed, retain history and use a reviewed forward migration for any required recovery/compatibility.
