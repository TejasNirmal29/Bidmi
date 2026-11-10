# Phase 19 Authentication Test Isolation — 2026-10-28

## Root cause

`authRateLimit` is shared by Buyer login, Vendor login, MFA verification/setup routes and is keyed by client IP. It allows 10 requests per IP in 15 minutes. Platform login has a separate strict limiter. In a single 35-test Playwright process, preceding billing and Buyer/Vendor auth traffic consumed the shared IP window. Backend logs show `/auth/mfa/verify → 429` for both Platform Admin tests, followed by `/auth/buyer/login → 429` in procurement. The MFA form remained on `/auth/platform-mfa`; TOTP was not the failing point.

The test does not share browser storage between pages. The conflict comes from the common loopback client IP and process-local limiter store. Independent synthetic identities alone cannot avoid an IP-keyed limit.

## Isolation used

- Authentication limits and production code were not changed.
- Each spec and procurement repetition ran after `scripts/stop-local.ps1` verified the recorded process PID, executable, command marker, start time, and disposable DB identity, then PowerShell 7 `scripts/start-local.ps1` restarted that stack.
- MFA remained required. Phase 14 authenticated tests passed 6/6 in a clean spec window.
- Backend negative authentication/authorization tests remain in the 195-test suite.
- No global test-only bypass or forwarded-IP spoofing was introduced.

## Remaining issue

The full Playwright invocation in one backend process is not green: **26 passed, 6 skipped, 3 failed** because requests across specs exhaust the shared IP window. Spec-isolated execution completed with **29 passed, 6 skipped, 0 failed**. This is a test orchestration constraint and release-verification gap; it is not evidence to increase or weaken the limiter. The five billing-management skips require separate authenticated storage-state files; the one vendor production-only case is intentionally skipped.
