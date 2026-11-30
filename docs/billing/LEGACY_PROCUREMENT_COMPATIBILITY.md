# Legacy Procurement Compatibility

## Data to preserve

`IravyaProcurementSubscription` is unique by `organizationId` and contains status, tier, monthly request limit, enabled catalogs, default industry, vendor-name visibility, and start/end dates. It is referenced by Buyer request/offer/catalog service gates. Existing request, item, offer, sourcing, attachment, and message records are operational history and remain untouched.

These rows are not Core subscriptions and have no Razorpay customer/subscription, payment, invoice, or paid billing history. Do not synthesize Core payments or convert them into `OrganizationSubscription` rows. The final product request approves future tier-name mapping (TRIAL/TRIAL, BASIC/SILVER, BUSINESS/GOLD, ENTERPRISE/DIAMOND), but does not authorize changing these records or their current access.

## Compatibility behavior for this phase

- Keep current `Organization.planId` and Core subscription state unchanged.
- Keep legacy Procurement subscription records and current access behavior unchanged.
- Keep the Phase 3A read-only configuration GET: it does not create/extend a trial or mutate entitlement state.
- Keep existing service-side `activeSubscription` and specific tier/quota/catalog checks until a reviewed replacement is implemented.
- Do not add a paid Procurement checkout, price catalog, webhook lifecycle, invoice ledger, cancellation, or add-on billing portal.
- New Core plan selection/payment does not auto-create, update, suspend, or expire a legacy Procurement record. A pure resolver exists for effective verified Core state, but it is not yet an authorization fallback.

## Proposed non-destructive transition

After the product owner approves the operational limits and per-tier feature matrix, collect a read-only inventory of legacy rows, affected organizations, request activity, catalog assignments, remaining quota, and visibility settings. Classify these as a compatibility snapshot. Additive plan entitlement fields should default disabled; the rollout must preserve current access while new plan entitlements are introduced. Review each legacy cohort and communication/exception policy before any explicit adjustment. Keep the old row available for audit and rollback until the transition is approved, tested, and operationally accepted.

No automated migration/conversion strategy is authorized. The production, staging, and development deployment ledgers were not queried in this task, so the deployed status of the historical destructive migration is **unknown**.

## Historical destructive migration blocker

`20261019130000_bidmi_owned_procurement` rewrites request states and drops `iravya_procurement_webhook_events`, `iravya_procurement_sync_outbox`, `sync_version`, and RIPL callback/retry columns. `PHASE3A_MIGRATION_REVIEW.md` documents a populated disposable rehearsal: request rows and active trial data survived, while pending outbox/webhook replay and callback/retry/version metadata were lost. Its deployed status remains unknown. Do not rewrite it if deployed and do not apply it to a populated shared environment without per-environment ledger/data/dependency/retention/backup/restore review. Use a reviewed forward-safe migration if any schema changes are required.
