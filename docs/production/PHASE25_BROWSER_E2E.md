# Phase 25 — Browser E2E results

## New registration cases

`frontend/e2e/customer-registration.spec.js` adds three mocked browser cases for:

1. Buyer registration form submission, generic email confirmation, mobile overflow and named inputs at 375px.
2. Email verification completion, one POST, token-fragment cleanup and synthetic tenant login link at 768px.
3. Expired verification and accessible resend path at 1440px.

Playwright discovery found all **3 tests**. Two bounded test invocations started the isolated Vite server successfully on high loopback ports, then stalled before any test case or result was reported. They were interrupted within the current task; no unrelated services were stopped. The run is **UNVERIFIED (0 reported pass/fail results)**. The exact stall is after the web server ready message and before the first browser test result; no conclusion about a specific browser binary or assertion is claimed.

These cases mock the API and would not prove database onboarding, SMTP, MFA, trial enrollment or entitlement activation even if the browser execution completed. No public tunnel or provider calls were made.

## Remaining browser work

- Reproduce/fix the Playwright pre-test stall in the supported Windows browser environment and require repeated passing runs.
- Add database-backed isolated registration, tenant, MFA, billing-locked route and cross-tenant cases.
- Implement a test-only approved trial fixture before asserting actual trial enrollment/countdown/expiry.
- Complete team invitation, settings, accessibility, keyboard, and role workflows at 375, 768, 1024, 1440 and 1920px.
- The earlier authenticated suite still requires the guarded fixture/database setup. Do not run it against the preserved Phase 14 database until migrations and target identity are explicitly resolved.
