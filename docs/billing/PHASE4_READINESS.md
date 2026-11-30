# Phase 4 Readiness

## Status: conditional engineering readiness; external checkout rehearsal not yet cleared

Phase 3B adds the protected Core customer billing APIs, customer portal, server-side Razorpay Checkout authorization orchestration, and signed/provider-verified payment persistence. The implementation does not alter legacy organization plans or Procurement lifecycle/access.

### Required before Razorpay test checkout rehearsal

- Product-owner approval of one or more current Core prices, currencies, intervals, effective dates, and matching Razorpay test plan IDs.
- Complete approved commercial policy: trial, renewal, grace, cancellation, tax/invoice ownership, and required customer identity mapping.
- Persisted organization-to-provider customer mappings with reviewed ownership.
- Explicit test-mode approval reference and test credentials configured through the deployment secret system.
- A designated isolated test environment with the Phase 3 migration chain reviewed against its actual schema and data; no production/staging migration is implied by local validation.
- Authorized organization administrator and documented test scenarios for success, failure, duplicate/replay, ambiguous write recovery, webhook delivery, and reconciliation.

Until these gates are satisfied, API checkout and verification remain unavailable; no live mode exists in this flow. Do not infer prices from quotas or create paid records for legacy organizations.

### Procurement boundary

Procurement add-on commercial decisions, trial-start approval, data-retention migration review, provider ownership resolution, and independent payment lifecycle remain separate. Phase 3B Core verification cannot activate, cancel, or charge the add-on. The previously documented populated-database review of the destructive Procurement migration remains a separate deployment blocker.
