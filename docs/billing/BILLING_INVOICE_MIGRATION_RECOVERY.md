# Billing Invoice Migration and Recovery Runbook

This runbook is for a future, separately approved production change. No production migration, restore, credential change, billing activation, or provider operation is authorized by this document.

## Release gate

Do not deploy the `BillingInvoice` timestamp migration until the historical storage convention is established from representative source records and the production database session/write paths. The current migration assumes legacy `timestamp without time zone` values represent UTC. Its comment is not evidence that production records were written that way. If any historical cohort used a different convention, stop and prepare a reviewed, cohort-aware conversion; never guess a timezone.

Before approval, rehearse the migration against an isolated restore containing representative invoice and issuance-lease rows. Capture each source timestamp and converted UTC instant, including UTC/Asia-Kolkata midnight boundaries. Verify invoice dates do not shift, lease comparisons retain their intended instant, row counts remain stable, and representative-volume lock duration is acceptable. Inspect the generated SQL and confirm the migration does not rewrite unrelated data.

## Pre-deployment safeguards

1. Record the exact application build, schema revision, migration checksum, database identity, billing mode, and approval references. Confirm production billing remains disabled unless a separate activation approval says otherwise.
2. Take a transactionally consistent, encrypted, access-controlled database backup using the approved backup process. Record its timestamp and provider payment/webhook reconciliation watermark.
3. Verify the backup artifact checksum and perform a restore rehearsal into an isolated database. Confirm required tables, constraints, extensions, invoice history, payment ledger, webhook inbox, provider-operation ledger, and audit records are present and queryable.
4. Verify the application version before and after the migration can operate with the migration's schema. Prefer an additive or expand/contract change when old and new application versions may overlap.
5. Confirm worker readiness, durable webhook ingestion, invoice backlog, storage availability, and provider reconciliation are healthy before proceeding. Do not stop durable webhook intake merely to simplify deployment.

## Deployment and rollback

Use the reviewed migration runner with the exact approved database identity. Observe lock acquisition, duration, errors, row counts, and application/worker health. Do not apply this migration to production until the historical timestamp evidence and rehearsal are approved.

If application rollback is needed, first prefer rolling back to a schema-compatible application build while retaining the migrated data. Do not restore an old full-database snapshot over a live database as an automatic rollback: that would erase payments, webhook events, procurement changes, users, and audit records written after the snapshot.

If a timestamp column must be converted back from `timestamptz(3)` to `timestamp(3) without time zone`, preserve the instant explicitly with `USING column AT TIME ZONE 'UTC'` only after the UTC storage convention has been re-established and reviewed. Do not cast implicitly or use the database session timezone.

## Recovery and reconciliation

If database recovery is unavoidable, restore the backup into an isolated environment first. Compare post-backup Razorpay webhook/event IDs, provider payment IDs, subscription IDs, local provider-operation references, invoices, email-outbox items, and audit events against provider records and independently retained logs. Reconcile each post-backup financial event idempotently before any recovered database is promoted. Preserve originals and record operator decisions; never recreate subscriptions or payments merely because a local record is absent.

Reconcile writes from every affected subsystem, including procurement and user changes, before deciding whether any selective recovery is needed. A full snapshot restore is acceptable only under a separately reviewed disaster-recovery procedure that accounts for all post-backup writes and has explicit incident authority.

## Abort conditions

Abort and keep billing disabled if historical timestamp interpretation is uncertain, backup integrity or restore rehearsal fails, migration locks exceed the approved window, schema compatibility is unproven, webhook/invoice workers are unhealthy, provider reconciliation is incomplete, or any financial row count/content changes unexpectedly. Record the observed state and escalate; do not attempt an improvised reverse migration or snapshot overwrite.
