# Phase 23 — Test Results

Updated 2026-10-28. Local checks only; they do not validate Razorpay credentials, external tunnel delivery or production behavior.

| Check | Result |
|---|---|
| Grouped Playwright command `& "$PSHOME\pwsh.exe" -NoProfile -File frontend\e2e\run-phase21-suite.ps1 -Repeat 1` | 8 groups passed; 35 passed, 2 skipped, 0 failed. |
| Billing browser group | 4 passed, 1 skipped (legacy Core/Procurement separation needs an active legacy subscription fixture). |
| Production-only generic tenant login | 1 passed separately in Phase 22 against controlled local production bundle; not counted as Phase 23 grouped tests. |
| Backend tests | 196 passed, 0 failed, 0 skipped; fresh disposable test DB, 80 migrations applied. Existing Phase14 DB preserved. |
| Backend TypeScript typecheck | Passed. |
| Frontend lint | Passed. |
| Frontend production build | Passed (Vite emitted existing `__dirname` warning). |
| Prisma validation | Passed. |
| Migration safety audit | 3 passed. |
| Release gate policy | 6 passed. |
| Isolation policy | 5 passed. |
| Provider mode | Disabled; no provider API call. |
| Webhook/entitlement | Disabled in guarded runtime; no public tunnel probe or webhook delivery. |

Grouped browser coverage included authenticated buyer billing/history with checkout disabled, staff billing denial, tenant-scoped operation denial, platform MFA billing view, draft plan presentation, public plan selection/Contact Sales mock, procurement workflows and responsive pricing. Two known skips remain. Browser tests did not exercise a successful provider checkout, a provider-backed pending/failed/cancelled/renewed state, or real payment history. Existing backend tests exercise deterministic/mocked billing, signature, webhook and lifecycle paths; those are not a substitute for an external Test Mode payment.

No secrets, payment data, external provider state or shared customer records were changed. Full external payment test remains blocked as recorded in `PHASE23_PAYMENT_APPROVAL_GATE.md`.
