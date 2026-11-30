# Phase 13 Schema Drift Resolution

## Scope

This records source-level reconciliation against the Phase 12 synthetic migration comparison. It does not establish the schema of `bidmi_dev` or any shared environment. No generated SQL, `db push`, or database migration was run as a repair.

## Safe metadata alignment

The Prisma model now supplies explicit physical names for the `IravyaServiceItemOffer.sourceSourcing` foreign key and index, matching the exact SQL names `iravya_service_item_offers_sourceSourcingId_fkey` and `iravya_service_item_offers_sourceSourcingId_idx` in `20261020120000_iravya_vendor_sourcing`. The Procurement category composite index maps to PostgreSQL's 63-byte-truncated name, `iravya_procurement_categories_catalogId_isActive_sortOrder_name`, derived from the overlength identifier declared in `20261020170000_persistent_iravya_catalogs`.

These are Prisma metadata mappings only. They do not rename, drop, or create database objects. `npx prisma validate` passes after these edits. A fresh populated schema-diff run is still pending and is required before claiming the reported drift is resolved.

## Preserve SQL-owned objects

Keep the partial uniqueness indexes on budgets, root/revision purchase orders, platform email and vendor GST/PAN, and both vendor supply-category GIN indexes. Keep the `organization_subscriptions_one_current_per_org` partial unique constraint with its full lifecycle-state predicate. The redundant-looking `rfq_vendors(rfqId)` index remains until representative query-plan evidence supports removal.

## Release blockers

- The PostgreSQL source schema diff has not been rerun after the name mappings because the isolated populated-cluster rerun is blocked.
- Shared-environment index definitions, constraints, and migration ledger remain unknown.
- No generated drops or historical migration edits are authorized by this report.

Capture `pg_get_indexdef`, `pg_constraint`, and `_prisma_migrations` under separately approved, read-only target identity before deployment review.
