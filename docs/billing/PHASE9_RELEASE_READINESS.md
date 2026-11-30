# Phase 9 Release Readiness

## Status: NO-GO for paid launch, entitlement cutover, or Razorpay test-mode execution

Phase 9 made a limited UI improvement for fixed-plan Procurement visibility and documented the broader UI, commercial, and verification state. It did not change plan configuration, prices, entitlements, subscription lifecycle, or provider mode. No live Razorpay call occurred.

| Gate | Status | Evidence / blocker |
|---|---|---|
| Fixed three-plan UX | PARTIAL | Basic/Business/Enterprise remain the cards; catalog values are not fabricated. Phase 8 website/seed discrepancies require approval. |
| Procurement mapping labels | PASS for display only | TRIAL→TRIAL, BASIC→SILVER, BUSINESS→GOLD, ENTERPRISE→DIAMOND labeled planned; current legacy summary separate. No authorization cutover. |
| UI route audit | PARTIAL | All 79 route declarations inventoried; Buyer/Vendor and all 25 Platform routes have protected redirect checks. Full authenticated visual/a11y review remains open. |
| Responsive browser checks | PARTIAL | Pricing at 1440, 768, 390 and 320 widths; three login portals at desktop/laptop/tablet/mobile. Platform expanded route rerun failed to start because Vite did not become ready. |
| Backend/DB checks | PASS with limits | Fresh isolated PG, 80 migrations per DB; 178 tests including eight billing integration tests; typecheck/build/lint pass. No populated-data proof for destructive migration. |
| Authenticated Phase 9 E2E | BLOCKED | Direct auth service check worked with synthetic Buyer, but browser/API session test not verified this phase. Phase 8 pass is not current evidence. |
| Procurement legacy safety | NO-GO for transition | Preserve existing records/access. Migration ledger and customer-impact transition are unresolved. Do not rewrite a deployed migration or apply it to shared environments. |
| Commercial approvals | NO-GO | Prices, intervals, limits/features, trials, taxes/invoices, renewal/cancellation and tier capabilities remain unapproved. |
| Razorpay | NO-GO | No test-mode execution approval or approved price/policy evidence; provider not called. |

## Incident follow-up

During test setup, a temporary backend process inherited development environment settings and verified the configured SMTP host. No application message or Razorpay request was sent. The database target for that first startup was not verified, so development DB contact/initialization side effects cannot be excluded. Stop relying on the affected SMTP credential until rotated, and review development database activity. This test-side effect is recorded in [PHASE9_TEST_REPORT.md](./PHASE9_TEST_REPORT.md).

## Required before release

1. Approve and record commercial plan definitions, feature/limit matrix, trial and lifecycle policies, invoice/tax policy, Procurement tiers and legacy precedence.
2. Complete authenticated synthetic Buyer, Vendor, Iravya Vendor and Platform browser flows against a verified disposable backend; include permissions and cross-tenant checks.
3. Resolve destructive Procurement migration safety using a populated disposable fixture and tested restoration; establish shared-environment migration-ledger status before deployment.
4. Complete keyboard, screen-reader, contrast and route-family responsive review.
5. Obtain explicit Razorpay test-mode authorization and verify provider configuration is isolated before any test-mode request.
6. Follow up SMTP credential rotation and development database activity review due to the test setup incident.

Phase 2 Razorpay test-mode integration cannot safely begin based on Phase 9 evidence. The blocker is commercial/test-mode approval and reliable environment isolation, alongside the security follow-up above.
