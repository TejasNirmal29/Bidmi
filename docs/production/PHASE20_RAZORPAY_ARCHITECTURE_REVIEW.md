# Phase 20 — Razorpay Subscription Architecture Review

Review date: 2026-10-28. Scope: current BID MI Core recurring-subscription implementation in this checkout. This is a source and local-test review; no Razorpay network request was made.

| # | Area | Status | Evidence and boundary |
|---|---|---|---|
| 1 | Internal plan and price models | IMPLEMENTED | Prisma `PlanPrice`, `OrganizationSubscription`, `SubscriptionHistory`, `PaymentTransaction`, `BillingInvoice`, `BillingCustomer`; `backend/prisma/schema.prisma`. Commercial policy gates checkout. |
| 2 | Razorpay Plan ID mapping | PARTIAL | `PlanPrice.razorpayPlanId` and provider request mapping exist (`backend/src/modules/billing/providers/razorpay/razorpay-provider.mts`); no operator-approved production/test plan mapping is established in the isolated runtime. |
| 3 | Monthly and annual billing | PARTIAL | MONTH/YEAR intervals are modeled and surfaced by pricing/billing views; approved prices and provider plans are absent, so neither interval is charge-ready. |
| 4 | Approved `total_count` | IMPLEMENTED | `core-checkout.service.mts` resolves approved server-side commercial terms; provider subscription creation sends a bounded `total_count`. External acceptance has not been observed. |
| 5 | Organization ownership | IMPLEMENTED | Tenant-scoped repository methods, composite ownership constraints and authorization checks; checkout/portal integration tests cover tenant scope. |
| 6 | Customer-to-provider mapping | PARTIAL | `BillingCustomer` and unique provider customer mapping exist; customer is mapped after verified provider authorization. Test/live customer linkage is not configured or externally verified. |
| 7 | Subscription creation | IMPLEMENTED (mock/contract) | `CoreCheckoutService` persists pending operation before provider call; provider operation/idempotency and ambiguity handling are present. Tests do not prove Razorpay accepted a request. |
| 8 | Hosted Razorpay Checkout | IMPLEMENTED (mock/contract) | Buyer billing loads Razorpay Checkout with `subscription_id`; browser callback is only a verification input. Test runtime disables checkout. |
| 9 | Payment authorization | IMPLEMENTED (mock/contract) | `checkout-verification.service.mts` verifies signature, fetches authoritative provider state, cross-checks IDs/payment/status/amount/currency and persists result. No real payment was authorized. |
| 10 | Signed webhooks | IMPLEMENTED (mock/contract) | Raw JSON body, HMAC validation and event ID are handled by `webhook-router.mts`/`webhook-runtime.mts`; mounted before JSON parsing. No reachable approved endpoint is configured. |
| 11 | Event idempotency | IMPLEMENTED | Durable webhook inbox, unique provider event ID, duplicate acknowledgement and worker processing; see `durable-webhook-processor.mts` and integration tests. |
| 12 | Out-of-order events | PARTIAL | Synchronizer fetches provider-authoritative state and protects monotonic period/state updates; conflicting or stale evidence can be quarantined. Provider ordering and real retry behavior remain unverified. |
| 13 | Reconciliation | IMPLEMENTED (local contract) | `billing-reconciliation.service.mts` and platform reconciliation endpoints provide scoped reconciliation and durable run records. No provider-side reconciliation was performed. |
| 14 | Failed/delayed payments | PARTIAL | PAST_DUE and pending/failure states are modeled, surfaced to administrators, and gated from entitlement activation. No automatic retry/dunning policy or real provider failure was verified. |
| 15 | Cancellation and expiry | IMPLEMENTED (mock/contract) | Cancellation preview/confirmation, provider operation and terminal status transition are implemented with tests; no live provider cancellation was issued. |
| 16 | Entitlement activation/revocation | PARTIAL | Explicit bridge gates activation on verified payment and approved policy; runtime disables it. Revocation/grace/legacy-plan precedence require commercial policy and integration evidence. |
| 17 | Payment and invoice history | PARTIAL | Payment history is available in buyer billing; `BillingInvoice` is modeled but no customer invoice download/API was found. Invoice issuer/source is pending approval. |
| 18 | Upgrade/downgrade | PARTIAL | Policy-aware plan-change preview exists; execution is intentionally disabled pending commercial approval and provider behavior decision. |
| 19 | Enterprise custom contracts | PARTIAL | Enterprise is marked Contact Sales/customized and checkout remains gated. Contract intake, accepted contract records, custom recurring plans/manual invoices, expiry and renewal workflow are not complete. |
| 20 | Audit and administrator permissions | PARTIAL | Platform billing routes require privileged authorization; operations/pricing changes are auditable and data views redact raw payloads. Full end-to-end permission/control coverage and operator evidence remain incomplete. |

## Local configuration and runtime

The guarded Phase 14 launcher constructs an isolated environment with Razorpay keys and webhook secrets blank, provider mode disabled, checkout/webhook approvals false, and the entitlement bridge disabled (`scripts/start-local.ps1`). Presence-only scanning of backend env files found variable names for Razorpay credentials, but did not inspect or disclose their values; this does not prove usable test credentials. The active guarded runtime must be rechecked before any later browser run.

## Test coverage

The fresh isolated backend run on 2026-10-28 passed 195/195 tests with no skips. Billing-specific coverage is distributed across domain, provider, service and database integration tests under `backend/src/modules/billing/`; this remains deterministic local/mocked evidence. There is no real-provider validation in this report.
