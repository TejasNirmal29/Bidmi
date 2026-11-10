# BID MI Phase 27 Razorpay Integration Matrix

Date: 2026-10-28

| Capability | Local implementation | Automated evidence | External readiness |
|---|---|---|---|
| Test/Live mode separation | Provider defaults disabled; Test Mode additionally requires explicit approval gates; Live requires separate explicit authorization | Provider gate tests passed in backend suite | Test credentials not verified with Razorpay |
| Test Plan mapping | Internal `plan_prices` record carries provider Plan ID, amount, currency, interval, approval and effective dates; policy and DB mapping must match | Catalog and checkout mismatch/blocker tests passed | No approved prices or actual Plan IDs supplied; no provider Plan was fetched |
| Subscription creation | Backend creates only a pending subscription using the Subscriptions contract, approved Plan ID/cycle count and idempotency controls; no Orders API flow | Checkout service and provider contract tests passed | Not exercised against Razorpay |
| Checkout response | Subscription-specific HMAC contract is verified before local persistence; provider ownership and payment/subscription association checked | Valid/altered signature and mismatch tests passed | No actual checkout |
| Webhook ingress | Raw request bytes, required event/signature headers, HMAC-SHA256 current/previous secret validation, bounded payload, durable inbox and retry-safe acknowledgement | Raw-byte, invalid signature, disabled ingress, persistence failure and dedupe tests passed | Disabled; no public tunnel delivery tested |
| Event processing | Durable event ID uniqueness, leasing, retry/quarantine, provider-state fetch, tenant mapping and monotonic/idempotent persistence | Worker, duplicate, state, amount and tenant tests passed | No provider event received |
| Renewal/payment recovery | Payment history persistence, captured-payment checks, period progression, failed-payment state and policy-gated recovery | Lifecycle/webhook tests passed | No real renewal or failure event |
| Cancellation | Preview and cancellation require approval and provider confirmation before state change | Cancellation policy tests passed | No provider cancellation |
| Reconciliation | Bounded operation/payment scans, provider reads and scoped repair operations | Reconciliation tests passed | Not run against provider |
| Paid entitlement | Entitlement bridge requires both enabled code gate and approved policy/evidence; existing legacy org flags are preserved | Bridge activation and blocking tests passed | Disabled; no entitlement activated |

## Required business/operator inputs

For each of BASIC monthly, BASIC annual, BUSINESS monthly, and BUSINESS annual, supply approved INR amount, interval, total billing cycle count, tax treatment, trial terms, cancellation/refund policy, plan version/effective dates, and actual Razorpay Test Mode Plan ID. Keep values in the approved server-side commercial policy and database mapping; do not place Plan IDs or prices in frontend code. Enterprise remains a sales/contract workflow unless a custom recurring offer is explicitly approved.

## Not verified

Razorpay credentials, Plan IDs, webhook endpoint reachability, Dashboard settings, provider subscription creation, checkout, signed delivery, provider reconciliation, and a Test Mode payment were not externally verified.
