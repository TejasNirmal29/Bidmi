# Phase 21 — Subscription Lifecycle and External E2E

## Local workflow status

Backend code supports provider subscription creation with idempotency and ambiguous-timeout reconciliation, signature verification using the Razorpay subscription checkout contract (`payment_id|subscription_id`), signed durable webhooks, authoritative provider fetches, subscription/payment mapping, deduplication, renewal period updates, and cancellation/expiry state transitions. It does not use the one-time Orders API signature formula.

Backend isolated suite: 196 passed, 0 failed, 0 skipped. The suite includes plan/mapping/configuration, duplicate and ambiguity handling, checkout/webhook signatures, invalid signatures, webhook inbox deduplication, event ordering safeguards, payment state merge, tenant checks, provider failures, and lifecycle synchronization. TypeScript typecheck passed. These tests use mocks/local isolated PostgreSQL and are not a provider payment.

Browser billing E2E uses authenticated synthetic Buyer admin, Buyer staff, and MFA Platform admin states created through UI login against the guarded local app. It verified billing pages, unconfigured-plan checkout denial, role permissions, and cross-tenant checkout-operation denial (404). It did not open Razorpay Checkout because no approved plan mapping exists and the provider is disabled.

## Not exercised externally

No Razorpay API request, checkout, authorization, signed external webhook, provider ID reconciliation, payment-history provider record, renewal/cancel event delivery, or entitlement activation was performed. The supplied tunnel target/reachability is not verified. External test remains blocked pending approved prices/cycle counts, Test Mode Plan IDs, verified test credentials, webhook secret and tunnel, synthetic organization isolation, and explicit operator approval.

## Remaining lifecycle gaps

- Pause/resume states are unsupported.
- Invoice download/issuer path is not present; do not display fabricated invoices.
- Enterprise custom contract/manual-invoice approval lifecycle remains incomplete.
- Plan change execution is disabled; only supported previews may be shown.
- Retry/grace/refund/cancellation timing and paid entitlement policy require business approval.
