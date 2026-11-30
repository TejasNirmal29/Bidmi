# Phase 4B Platform Billing Administration

## Access boundary

The new `/platform/billing` page uses the existing Platform Super Admin portal. Backend endpoints are mounted beneath `/api/v1/platform/billing` after platform authentication and `requirePlatform`; the billing router also verifies `PLATFORM_SUPER_ADMIN` with no organization context. Buyer, vendor, and tenant-scoped actors cannot access these endpoints.

The page is an operational view, not a second plan editor. Existing platform plan management remains the source of plan definitions. There are no price overrides, forced plan assignments, refund/credit controls, trial grants, or manual payment-success controls.

## Read-only views

The dashboard includes counts and paginated, searchable/status-filterable views for:

- Core billing organizations, provider-customer mapping presence, and legacy plan assignments.
- Core subscriptions, period/status/payment facts, and subscription detail.
- Core provider operations, including safe review detail for ambiguous/reconciliation-required operations.
- Core payments and failures.
- Webhook processing metadata without the event payload, provider event identifier, or body hash.
- Reconciliation runs and mismatch/failure summaries.
- Core billing audit actions without arbitrary audit detail JSON.
- Commercial readiness and non-sensitive provider/configuration states.

List pagination is capped at 100 rows. Detail histories are bounded. Provider customer IDs, subscription IDs, payment IDs, secrets, and webhook payloads are not returned in the platform operational views.

## Readiness view

The page groups missing approved current prices/provider-plan mapping, missing customer mappings, test-mode credentials/approval, webhook configuration, commercial approval references, renewal/grace policy, cancellation policy, plan-change policy, and disabled entitlement activation. It reports booleans and blocker descriptions only. Configuration values and secrets are not exposed to the browser.

## Manual reconciliation

The platform action requires a platform super-admin, validated reason, active approved Razorpay test-mode configuration, and configured test-mode approval metadata. A durable application audit entry is written before the run; a completion entry records bounded counts. The service scans a maximum of 100 requested Core test-mode records and is explicitly scoped to `BIDMI_CORE`; it cannot reconcile or alter Procurement provider operations. The action performs provider reads and ledger reconciliation, never a charge, refund, or manual payment success.

## Procurement separation

The operations list, reconciliation candidate query, and manual action are Core-scoped. The page does not expose Procurement add-on subscription configuration. Existing Procurement trial/access lifecycle, configuration GET behavior, and product ownership remain under the existing separate module.
