# Phase 20 — Subscription Lifecycle Test Matrix

Run date: 2026-10-28. The fresh isolated backend suite passed 195/195 with 0 failures and 0 skips. Lifecycle cases below are covered by deterministic domain/service/provider/integration fixtures; they are not real Razorpay transactions. Source tests are under `backend/src/modules/billing/`.

| Scenario | Local evidence | Real-provider evidence |
|---|---|---|
| BASIC monthly selection and approved plan mapping | Core checkout/domain tests; checkout gated without approved commercial policy | NOT RUN |
| Correct Razorpay plan, cycle count, tenant and idempotency | Provider + checkout service tests | NOT RUN |
| Hosted Checkout initialization and callback verification | Checkout verification tests; backend re-fetch and signature checks | NOT RUN |
| Valid and invalid webhook signature | Signature/router/runtime tests | NOT RUN |
| Duplicate event delivery | Durable inbox and worker tests | NOT RUN |
| Out-of-order events | Synchronizer/state rules, stale period protection and quarantine paths | NOT RUN |
| Pending payment | State and checkout tests; entitlement remains gated | NOT RUN |
| Successful payment | Verification and entitlement bridge tests with fixtures | NOT RUN |
| Failed payment / PAST_DUE | State and billing UI/service tests | NOT RUN |
| Renewal | Synchronizer/payment matching and current period checks | NOT RUN |
| Cancellation | Cancellation preview/service/provider operation tests | NOT RUN |
| Expiry | State transition tests | NOT RUN |
| Provider timeout / ambiguous 5xx | Provider operation and retry/reconciliation tests; ambiguous create is not blindly repeated | NOT RUN |
| Reconciliation | Reconciliation scope/service and platform repository tests | NOT RUN |
| Cross-tenant access | Tenant repository, checkout and portal integration tests | NOT RUN |
| Unauthorized admin action | Platform billing authorization tests | NOT RUN |
| No activation before verified payment | Checkout verification and entitlement bridge tests; local runtime bridge disabled | NOT RUN |

The suite is reproducible with `cd backend; npm test`; it creates a fresh marked temporary PostgreSQL cluster/database and removes only that run's temporary data. The 195 passing results establish deterministic software behavior only. Razorpay network validation, actual payment authorization, webhook delivery and provider/local reconciliation remain unverified.
