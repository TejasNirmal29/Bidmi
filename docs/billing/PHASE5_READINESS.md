# Phase 5 Readiness

> **Superseded by corrected Phase 5.** Procurement does not get a separate paid billing lifecycle. The target is one BID MI subscription using Basic, Business, and Enterprise; Iravya Procurement becomes plan-entitled only after an approved feature/limit mapping. Keep the historical readiness items below as Core billing and migration-safety context, not as an add-on commercialization roadmap. See `PHASE5_RELEASE_READINESS.md`.

## Phase 4B status

Phase 4B provides the customer-facing Core subscription management views and Platform Super Admin billing operations interface. Financial and entitlement mutations remain controlled by existing server-side approval gates. The Phase 4B database contract has no new schema migration.

## Before a Phase 5 release or production enablement

1. Approve and version Core prices, billing intervals, provider plan mappings, tax and invoice ownership, renewal/grace/retry behavior, cancellation/reactivation, plan changes/proration, and entitlement activation policy.
2. Approve legacy customer mapping and customer communications; no automatic subscription conversion is implemented.
3. Establish distinct Platform Finance/Operations permissions and dual-approval requirements if the organization needs more than the existing super-admin role.
4. Review billing audit retention and access, reconciliation reason/approval policy, operator response procedures, and alerting for failed/quarantined webhooks and unresolved operations.
5. Verify Razorpay test credentials, webhook secret rotation, endpoint configuration, supported event delivery, duplicate/delayed event handling, cancellation, renewal, payment recovery, and reconciliation using synthetic tenant fixtures.
6. Complete authenticated Buyer and Platform browser tests against isolated synthetic organizations and a disposable migrated database.
7. Complete the separately required populated-disposable-database safety review for the Procurement migration that drops prior integration tables/columns. Do not rewrite a deployed migration; use a reviewed forward-safe migration if required.
8. Verify current deployment migration state, backup/restore evidence, tenant isolation, production authorization and monitoring independently. Local build/test evidence is not production verification.
9. Obtain a separate explicit live-mode release approval before configuring live provider credentials; Phase 4B does not authorize or implement live charging.

## Safe next implementation scope

After the approvals and isolated test setup exist, proceed with authenticated test-mode lifecycle rehearsals and narrowly scoped audit/operations improvements. Keep price edits, refunds, credits, trials, forced plan changes, and automatic entitlement changes unavailable until their specific policies and role controls are approved.
