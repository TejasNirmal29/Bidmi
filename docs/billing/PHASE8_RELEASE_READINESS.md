# Phase 8 Release Readiness

## Status: NO-GO for release, Procurement entitlement cutover, and Razorpay execution

Fixed plan identities and the requested mapping remain documented, but plan commercial definitions and Procurement capabilities are incomplete. One safe billing catalog SQL defect was corrected; no schema/API entitlement activation was made. All database writes and test identities were limited to fresh isolated PostgreSQL databases with synthetic data. No existing/shared database or production data was modified, no live/test Razorpay provider request was made, and no actual legacy subscription was changed.

## Evidence and blockers

| Gate | Result |
|---|---|
| Isolated PostgreSQL target | PASS: standalone PostgreSQL 18.1 cluster on loopback 55452; two test-only databases verified empty before migrations. Cluster stopped after checks. |
| Migrations / eight database integration tests | PASS: all 80 migrations applied to clean disposable DBs; final backend run 178 passed, 0 failed, 0 skipped. This is not populated-data safety evidence for destructive migration. |
| Database suite reuse | LIMITATION: a second run on the same populated disposable database hit a fixed provider-plan ID collision and reconciliation counted old unresolved operations. Use a fresh migrated database per full run until fixtures are made repeatable. |
| Authenticated Buyer/Platform E2E | PASS: 5 browser scenarios passed using synthetic identities and existing Buyer/Platform login/MFA flows. No payment/provider calls. |
| Billing catalog API | FIXED: `/billing/plans` had a malformed one-argument `COALESCE` in its price aggregation, causing HTTP 500. It now returns an empty JSON list when no approved price exists; authenticated E2E verified the blocked plan catalog. |
| Backend/frontend checks | PASS: Prisma validate, backend TypeScript/build, frontend lint/production build, and full backend test suite. Frontend build retains the existing Vite `__dirname` deprecation warning. |
| Plan catalog | NO-GO: no numerical prices/interval approvals; Basic seed absent; Business mismatches; Enterprise sales/limit semantics unresolved. |
| Procurement tier capabilities | NO-GO: quotas/catalogs/visibility/offer tiers for Core-derived tiers are not approved. DIAMOND absent from enum and downstream contracts. |
| Legacy precedence | Current legacy access preserved; cutover decision not approved. No automatic conversion/fallback. |
| Destructive Procurement migration | NO-GO for shared deployment: historical data-loss finding exists and migration-ledger/deployment status is unknown. Do not rewrite deployed history or apply blindly. |
| UI/UX | Source route inventory/backlog delivered; authenticated visual, responsive, keyboard and assistive-tech audit remains incomplete. |
| Razorpay | No provider calls. Test-mode integration requires explicit test-mode approval plus approved current prices/configuration. Live payments remain disabled. |

## Required before the next release gate

1. Record approvals for prices/intervals, limits/features/support, trial/renewal/tax/cancellation, Enterprise sales path, and Procurement tier capabilities/legacy precedence.
2. Review migration history and dependencies for `20261019130000_bidmi_owned_procurement`; agree forward-safe remediation, backup/restore, customer-impact policy, and deployment-ledger evidence. The clean migration run does not close the prior populated-data-loss finding.
3. Add DIAMOND representation only after reviewing schema/client/API compatibility; do not enable authorization until its policy is complete.
4. Complete Vendor authenticated E2E and responsive/keyboard/assistive-technology verification across the route inventory.
5. Approve Razorpay test-mode execution explicitly and configure approved current prices/policies before provider integration is exercised. Live payments remain separately gated.

## Worktree safety

The repository had 162 pre-existing changed/untracked entries at inspection. Phase 8 only adds the seven reports named in the deliverables; no existing file, migration, or generated client was overwritten or reset.
