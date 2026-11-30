# Entitlement Bridge Design

## Authority and default

`Organization.planId` remains the existing authority used by BID MI plan feature and quota checks. The bridge service is not invoked automatically and is disabled unless a separate explicit feature flag and complete entitlement-activation policy are approved. Legacy organizations are not backfilled or changed.

## Required evidence and checks

An activation request requires a non-empty approval reference, reason, idempotency key, authenticated billing administrator, and expected prior plan. Within one transaction the repository locks the active organization and subscription, checks same-tenant ownership, verifies an eligible active/unexpired subscription and its approved immutable `PlanPrice`, verifies captured payment amount/currency, checks expected prior plan, performs an idempotent conditional `Organization.planId` update, and appends an audit record containing previous and new plan identifiers. A replay returns the recorded result; a stale plan expectation conflicts.

The bridge does not create subscriptions, prices, payments, invoices, or a second entitlement/quota engine. It never changes Procurement add-on access. Until a product/customer-impact policy is approved, do not enable the feature flag or call the bridge.

## Rollback and history

The plan update and audit record are atomic. No automated rollback is provided because entitlement rollback could remove customer access or invalidate current work. An operator correction must use an separately authorized, audited action once such policy and workflow exist. The existing organization plan and subscription history remain distinct records.
