# Phase 7 Release Readiness

## Status: NO-GO for Procurement entitlement cutover and production billing activation

Fixed plan identity creation is enforced. The approved plan-to-tier resolver requires trusted verified subscription/payment evidence. Legacy access remains unchanged. However, the resolver is not wired into Procurement authorization and the DIAMOND database/API/UI representation is not deployed. This avoids silently granting or removing access while the operational capability matrix is incomplete.

## Open release gates

1. Approve website/backend differences: Basic definition and trial, Business super-admin count, PO entitlement and support SLA, Enterprise support/quote behavior, and prices/intervals.
2. Additive DIAMOND enum migration reviewed and tested on a designated disposable PostgreSQL instance; generate Prisma client and verify all legacy values unchanged.
3. Approve tier-specific request quotas, catalogs, visibility, offer tiers, storage/user/vendor limits and downgrade behavior.
4. Approve legacy-vs-Core precedence and customer impact; inventory actual data read-only under authorized access.
5. Implement and test a central Procurement authorization source resolver behind explicit flag plus durable approval reference and complete policy configuration.
6. Execute all eight billing DB integration tests in an isolated migrated DB; run authenticated Buyer, Platform, Vendor and Procurement E2Es with synthetic identities.
7. Review `20261019130000_bidmi_owned_procurement` deployment ledger, data/dependencies, retention and backup/restore in every target; status is currently unknown.
8. Obtain explicit test-mode provider approval before any Razorpay calls. Live mode remains separately gated.
9. Complete full responsive/accessibility audit and external CMS CTA/copy correction.

## Safety evidence

No shared migration, database write, Basic seed, plan value, legacy record, or entitlement changed in this phase. No Razorpay request was made. Existing extensive dirty working tree was preserved. Phase 7-specific test status is in `PHASE7_TEST_REPORT.md`.
