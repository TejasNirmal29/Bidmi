# Phase 10 Release Readiness

## Status: NO-GO for production release, Procurement entitlement cutover, or Razorpay test-mode execution

### Gates

| Gate | Status | Evidence / blocker |
|---|---|---|
| Test process separation from ambient secrets | PASS for the new backend test path | `npm test` provisions fresh PostgreSQL, passes only an allowlisted child environment and verifies cluster system identity and a run-specific marker. |
| SMTP/Razorpay and external HTTP isolation | PASS for automated backend tests | SMTP/provider disabled; Node HTTP/fetch/TCP external destinations blocked unless explicitly allowlisted. No provider calls were made. |
| Incident response | BLOCKED | SMTP verification reached `smtps.netcore.co.in`; effective initial DB URL and possible scheduled-job writes cannot be reconstructed. Rotate the SMTP credential and review provider/development DB activity through authorized controls. |
| Backend regression | PASS | 178/178 tests; typecheck/build/Prisma validation passed. |
| Vite/browser lifecycle | PASS for the browser suite | Playwright starts Vite on strict loopback port 5174 in a sanitized process and stops its own process. Platform 25-route redirect test passes with measured duration-aware timeout. |
| Responsive pricing/auth checks | PASS for the tested screens | 18 browser tests pass; 1 production-mode-only case skipped. Four widths checked. |
| Authenticated multi-role E2E | BLOCKED | Synthetic Browser API state setup for Buyer, Vendor, Iravya Vendor and Platform MFA is not repeatable in the repo. |
| Full visual/accessibility conformance | BLOCKED | Authenticated screens, full tables/forms/modals, keyboard-only, contrast, screen readers and axe are not covered. |
| Procurement migration safety | BLOCKED | Destructive migration was only applied to empty test databases. Populated fixture, dependency scan, backup and restore rehearsal are still required. |
| Commercial readiness | NO-GO | Plan prices/intervals, features/limits, trial, Procurement tiers, legacy precedence, tax/invoice, payment-failure and cancellation rules are pending. |
| Razorpay | NO-GO | No provider test-mode approval or use; no live calls. |
| Legacy Procurement access | PRESERVED | No legacy data or entitlement transition was performed. |

## Required before release

1. Rotate the SMTP credential through authorized secret management and record provider authentication review; inspect `bidmi_dev` activity using an authorized read-only process.
2. Build and run synthetic authenticated multi-role setup and Buyer/Vendor/Iravya Vendor/Platform browser flows against the verified fresh database. Include login/logout, MFA, billing permissions, tenant isolation, legacy isolation and invalid/expired sessions.
3. Complete the populated-data migration and backup/restore rehearsal described in [PHASE10_MIGRATION_SAFETY.md](./PHASE10_MIGRATION_SAFETY.md); do not edit a deployed historical migration.
4. Complete authenticated responsive, keyboard, contrast, screen-reader and modal/table accessibility review.
5. Record commercial approvals and obtain explicit Razorpay test-mode authorization before provider activity.

The test isolation foundation and unauthenticated browser route coverage are improved, but these open gates prevent release approval.
