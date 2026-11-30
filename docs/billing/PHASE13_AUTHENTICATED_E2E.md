# Phase 13 Authenticated E2E

## Status: BLOCKED — journeys not executed

The existing `frontend/e2e/billing-management.spec.js` uses injected storage-state files and a configurable API base. It does not create those identities or sessions. Buyer, staff, platform, legacy Procurement, and foreign-operation fixtures are all required; absent states cause tests to skip. The Phase 10 record confirms no reusable bootstrap that authenticates synthetic users through the application's existing login/MFA routes.

Required journeys remain: Buyer billing overview and plan selection; checkout-blocked UI; subscription history; Platform billing overview; permission denial; cross-tenant operation denial; and legacy Procurement isolation. No live Razorpay calls are required or permitted for these journeys.

## Safe execution prerequisites

1. Complete a verified isolated PostgreSQL/API fixture environment with test-only configuration and no ambient development secrets.
2. Create synthetic Buyer administrator, Buyer staff, second-tenant Buyer, and Platform identities in that disposable database.
3. Authenticate through the existing login and MFA protocol; do not fabricate JWTs or bypass role/MFA checks.
4. Write ephemeral Playwright storage states outside tracked source and remove them in the harness `finally` block.
5. Set the isolated API base explicitly, run the browser suite with provider network blocked, then stop only processes owned by the harness.

The database-backed fixture/API run remains blocked alongside the isolated-cluster authorization limit. No real account, customer data, or payment credential was used. Public/unauthenticated browser evidence from earlier phases is not counted as authenticated billing coverage.
