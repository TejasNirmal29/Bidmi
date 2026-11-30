# Phase 11 Destructive Migration Audit

## Executive finding

The current local chain applies on an empty database, but it is **not safe to approve as a whole for an unknown populated deployment**. Multiple historical migrations delete business rows or fields without preserving an archive, transform identifiers and permissions, or change cascade behavior. The exact target populations and whether these migration files were deployed anywhere are unknown. Do not edit historical SQL and do not deploy from this dirty checkout.

See the full 80-entry [migration inventory](./PHASE11_MIGRATION_INVENTORY.md) and the populated Procurement rehearsal in [PHASE11_POPULATED_DATA_REHEARSAL.md](./PHASE11_POPULATED_DATA_REHEARSAL.md).

## Main data-loss and access-risk migrations

| Migration | Operations and data at risk | Assessment |
|---|---|---|
| `20260613120000_entity_counter_notification_fk` | Deletes notifications whose `userId` has no matching user before adding a cascading user FK. | Orphan notification rows are permanently removed; quantify before any deployment. |
| `20260615120000_quotation_line_warranty` | Drops `quotation_lines.deliveryDays`. | Any populated values are irrecoverable from the post-migration schema unless separately archived. |
| `20260616130000_deactivate_viewer_buyers` | Changes every `VIEWER` permission to staff and deactivates two hard-coded email identities. | Authorization and account status change. Confirm the intended accounts/cohort; do not treat this as a harmless cleanup. |
| `20260815030000_po_document_vendor_pack` | Backfills `sendToVendor=true` for named document types including Delivery Challan and Invoice. | Can broaden buyer-to-vendor document visibility; validate route authorization and document classification before release. |
| `20260815140000_po_line_description_active_unique` | Copies RFQ item descriptions into PO-line snapshots and adds two partial uniqueness constraints. | Backfill is additive; uniqueness may reject an existing conflicting dataset. Verify index predicates and duplicate preflight on representative data. |
| `20260817120000_drop_weighted_evaluation_scores` | Drops RFQ weighting and bid-ranking score columns. | Historical score inputs/results are destroyed. Preserve/export if audit or award review requires them. |
| `20260817140000_drop_clarifications_open_negotiations` | Drops the full `clarifications` table/type and `rfqs.allowClarifications`. | Clarification history is permanently removed. No archive or reversible path is present. |
| `20260819120000_remove_bid_rounds` | Keeps one quotation per RFQ/vendor using submitted status, comparable amount, round, and timestamps; deletes other quotations and cascaded detail; retains one ranking by rank position/round/time; drops round fields, `bid_rounds`, and enum. | High business-history risk. The deterministic selection algorithm is not a substitute for procurement approval of which historical quotes/rankings may be discarded. No archive is created. |
| `20260826120000_saas_tenancy_plans` | Backfills tenant ownership, replaces global unique indexes with tenant-scoped rules, changes organization status type, and drops `platform_config` after copying selected settings. | Validate every legacy row, collisions, nulls, and every setting not represented in the destination. Any uncopied config data is lost. Tenant reassignment affects isolation and must be reviewed per cohort. |
| `20260827120000_isolation_hardening` | Assigns budget transactions to an inferred organization with a default-org fallback; deletes duplicate quotation lines and RFQ line items before adding unique constraints. | The deletes have no archive. The fallback may silently misattribute an orphan transaction; preflight all unresolved rows and reconcile ownership explicitly. |
| `20260827140000_cuid_to_uuid` | Rewrites seeded and non-UUID primary keys across many tables, relying on FK `ON UPDATE CASCADE`, with explicit audit entity-ID updates. | Broad irreversible key transformation. Validate all referencing and denormalized IDs, collision behavior, external references, and transaction/lock impact. |
| `20260827141000_audit_entity_uuid_sync` | Rewrites audit entity identifiers/types for rankings and removed PlatformConfig entities. | Audit provenance changes; compare row-by-row and retain source/export evidence. |
| `20260902120000_bidding_timer_expires_at` | Backfills active timer expiration based on duration and RFQ deadline. | Derived data changes runtime behavior; compare boundary cases, timezone assumptions, and expired timers before rollout. |
| `20260903120000_po_submitter_fks_spend_unique` | Sets missing PO submitter/approver user references to NULL before adding `SET NULL` FKs. | Actor provenance is lost for orphan references. Count and archive IDs first. |
| `20260903140000_spend_unique_dedupe` | Deletes older duplicate `SPEND` ledger rows per PO, retaining the latest `occurredAt`/ID, then creates a partial unique index. | Financial audit rows are removed without archival or balancing evidence. Reconcile and archive duplicates before deployment. |
| `20260907120000_vendor_supply_categories` / `20260907123000_drop_vendor_supply_category` | Backfills a new array from a scalar category, then drops the scalar column. | Validate the array includes the former primary category for every row, including null/empty/duplicate values. |
| `20260907140000_actor_user_fks` | Nulls orphan actor IDs on attachments, documents, budgets, and price revisions before adding `SET NULL` FKs. | Historical actor attribution is erased. Preflight and preserve unresolved IDs outside the live FK column. |
| `20261016190000_iravya_offer_tier_snapshot` | Writes `availableOfferTiers` snapshots for workflow requests based on each organization's stored tier. | Existing workflow authorization snapshots change; validate unmatched subscriptions and every legacy tier. This does not add DIAMOND. |
| `20261018120000_iravya_offer_attachment_publish_state` | Marks all pre-existing offer attachments published at migration time. | Changes buyer visibility; verify intended publication and attachment ACL before deploying. |
| `20261019130000_bidmi_owned_procurement` | Transforms `SENT_TO_RIPL`/`DELIVERY_FAILED` request statuses, drops webhook-dedupe and outbox tables, drops subscription sync version, and drops request callback/retry metadata. | Data loss reproduced with synthetic data; exact counts in any shared DB are unknown. See below. |

Other migrations change FK delete behavior, drop/recreate indexes and constraints, or add non-null defaults. Those are catalog/behavior changes rather than direct row deletion, but require query-lock, cascade, uniqueness, and workload checks. The inventory records their exact extracted objects. In particular, changing RFQ line-item behavior to cascade on quotation lines and changing PO references to `SET NULL` can affect data on future deletes.

## Procurement migration impact

The exact destructive migration is `backend/prisma/migrations/20261019130000_bidmi_owned_procurement/migration.sql`. It has no replacement archive table for the dropped webhook event ledger or callback/outbox evidence. The subsequent billing provider-operation records were introduced in later migrations and are not a historical substitute for these Procurement records.

The populated synthetic rehearsal observed:

- Webhook replay keys: **1 row deleted** from the dropped table.
- Sync outbox: **1 row deleted**; a PENDING/retry item is not preserved in the current schema.
- Request callback reference: **3 values removed**.
- Delivery-attempt counts: **3 values removed**.
- Last delivery errors: **3 values removed**.
- Sent timestamps: **3 values removed**.
- Subscription sync version: synthetic value **7** removed with its column.
- Procurement subscriptions: **1 retained**, with `ACTIVE` status and `TRIAL` tier unchanged.
- Service requests: **3 retained**, and the synthetic offer remained. Statuses became `SENT_TO_RIPL` with an offer → `RESPONSE_RECEIVED`, `SENT_TO_RIPL` without an offer → `APPROVED`, and `DELIVERY_FAILED` → `APPROVED`.

These counts describe the synthetic fixture only. Shared-environment record counts are **UNKNOWN**. The migration does not touch the Core billing tables, payments, Razorpay IDs, or organization plan assignments. It does remove Procurement integration evidence that can matter for replay/delivery audit and cross-system support. It does not directly perform Razorpay payment reconciliation. Existing Procurement access rows survive; status normalization and removal of delivery metadata may still alter operational state and recovery capability.

## Shared-environment status

No development, staging, or production database was inspected or changed. The current repository has a dirty working tree and 13 of the 80 migration directories are untracked; the local migration set cannot establish shared deployment order or checksums. Use an authorized, read-only migration ledger and schema inspection for each environment before proposing a rollout. A successful local fresh deploy is not deployment-history evidence.
