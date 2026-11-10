# Phase 18 Razorpay Subscription Verification — 2026-10-28

## Decision

The existing subscription architecture remains in place: BASIC, BUSINESS, ENTERPRISE, temporary TRIAL, one BID MI Core subscription, Buyer checkout, Procurement bundled without separate billing, and legacy Procurement subscription data preserved pending approved cutover. No Orders API was introduced. No live or external Razorpay test-mode call was made; provider, SMTP, and paid-entitlement activation remain disabled locally.

## Local verification

The isolated backend suite passed **195/195** and includes deterministic provider-contract, authorization, raw-body webhook signature, deduplication, tenant mapping/collision, payment verification, bounded definite-failure retry, and ambiguous-outcome no-repeat cases. These are mocked/local database proofs, not a provider lifecycle round trip. Typecheck and build passed.

The current application uses `total_count` when approved interval policy supplies it and fails closed when policy is absent. Razorpay's current API documentation requires either `total_count` or `end_at`; the application does not invent cycle counts. Official Checkout integration verifies the signature from payment ID and the server-side subscription ID. Webhook verification uses the raw request body and event-ID deduplication. See [Create a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/), [Subscriptions integration guide](https://razorpay.com/docs/payments/subscriptions/integration-guide/), and [Webhook validation](https://razorpay.com/docs/webhooks/validate-test/).

The customer mapping is tenant-scoped and populated from authoritative subscription state after authorization. Reuse of a Razorpay customer across separate subscription lifetimes is not proven by the create-subscription request contract. Refund processing is unsupported. Renewal, failed renewal, cancellation timing, event ordering, and reconciliation have local/mock coverage only.

## Commercial approval matrix

| Decision | Required approval | Current state |
|---|---|---|
| BASIC capability set and quotas | Product | Not approved/evidenced |
| BUSINESS capability set and quotas | Product | Not approved/evidenced |
| ENTERPRISE operational limits | Product / Sales | Not approved/evidenced |
| Monthly and annual prices/currency | Finance / Product | Not approved/evidenced |
| Cycle counts for each interval | Finance / Product | Not approved/evidenced; checkout remains gated |
| GST, invoice and tax treatment | Finance / Tax | Not approved/evidenced |
| Trial duration and eligibility | Product / Finance | Not approved/evidenced |
| Renewals and failed-payment handling | Product / Finance / Support | Not approved/evidenced |
| Cancellation and refund policy | Product / Finance / Support | Not approved/evidenced; refund flow unsupported |
| Grace period and paid entitlement activation | Product / Finance / Engineering | Not approved/evidenced; activation stays fail-closed |
| Legacy Procurement precedence/cutover | Product / Finance / Data owner | Not approved; preserve existing legacy rows |
| Razorpay external test environment | Authorized operator | Disabled; not used |

## Not proven

No external subscription creation, hosted Checkout authorization, real webhook delivery, recurring charge, renewal recovery, refund, production reconciliation, or paid entitlement activation was performed. Commercial decisions must be approved before external testing or charging.
