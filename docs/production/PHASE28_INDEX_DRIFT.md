# BID MI Phase 28 Index Drift Review

Date: 2026-10-28

The Prisma diff was read-only against `bidmi_dev/public`; no generated SQL was applied. It reported ten database-index drops and one create:

| Diff operation | Index | Review |
|---|---|---|
| DROP | `budget_transactions_po_spend_unique` | Legacy/database-owned; retained |
| DROP | `organization_subscriptions_one_current_per_org` | Textual predicate representation differs; catalog predicate is semantically correct; retained |
| DROP | `purchase_orders_one_active_live_root_per_rfq` | Legacy/database-owned; retained |
| DROP | `purchase_orders_one_open_revision_per_parent` | Legacy/database-owned; retained |
| DROP | `rfq_vendors_closing_reminder_pending_idx` | Legacy/database-owned; retained |
| DROP | `users_platform_email_key` | Legacy/database-owned; retained |
| DROP | `vendors_iravya_directory_categories_gin_idx` | Legacy/database-owned; retained |
| DROP | `vendors_organizationId_gstNumber_key` | Legacy/database-owned; retained |
| DROP | `vendors_organizationId_panNumber_key` | Legacy/database-owned; retained |
| DROP | `vendors_supplyCategories_gin_idx` | Legacy/database-owned; retained |
| CREATE | `organization_subscriptions_one_current_per_org` | Prisma renders an expected partial unique index; catalog predicate is `TRIALING`, `PENDING_AUTHORIZATION`, `ACTIVE`, `PAST_DUE`, `SCHEDULED_CANCELLATION`; actual subscriptions/current duplicates were zero |

No reconciliation is recommended without a separately reviewed migration and an approved backup. The drift is documented, not fixed. Prisma migration status was clean: 85 applied, no pending migrations.
