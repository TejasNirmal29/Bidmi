# Phase 2 Release Gate

## Status: not ready for Phase 3

Live payments, checkout, invoice issuance, automatic entitlement changes, and legacy subscription conversion remain disabled. Provider mode defaults to `disabled`. The adapter's live mode requires both `BILLING_LIVE_MODE_AUTHORIZED=true` and a non-empty `BILLING_LIVE_MODE_APPROVAL_REF`, in addition to credentials. Credentials alone do not enable it.

## Required before Phase 3

- Verify Phase 1 migration on an isolated disposable PostgreSQL instance; inspect all tables, indexes, constraints, client generation and transaction/CAS behavior.
- Implement and test durable webhook inbox persistence, event uniqueness, worker/outbox processing, and transactional state/payment synchronization.
- Implement a durable provider-operation record and recovery for ambiguous customer/subscription writes; prove no duplicate external subscriptions.
- Confirm current Razorpay API request/response shapes, supported events, event-ID header, cancellation semantics, and subscription checkout signature against current official merchant docs/test account.
- Complete test-mode isolated account approval, safe test price approval, environment ownership, security review, rate limits, monitoring, and operator runbook.
- Run and record backend typecheck, lint, unit/regression tests, production bundle, and database/webhook integration suite.
- Preserve entitlement separation and Iravya Procurement lifecycle; add no live credentials until separate go-live approval.

Current Phase 2 implementation provides independently testable cryptography, typed HTTP methods, a raw webhook router factory, and explicit state mapping. It is not safe to mount or call from customer-facing billing flows yet. Phase 3 may begin only after the blockers above are resolved; only mock/test-mode design work is currently safe.
