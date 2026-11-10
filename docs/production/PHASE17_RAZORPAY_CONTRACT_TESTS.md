# Phase 17 Razorpay Contract Tests — 2026-10-28

## Subscription request

Razorpay's [Create Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) marks `total_count` required and defines it as billing-cycle count. The adapter now sends `plan_id`, `total_count`, boolean `customer_notify`, and internal idempotency/correlation notes. It does not send `customer_id`; the request parameter list omits it, and the response description says `customer_id` is populated once authorization completes.

The validated commercial policy now includes:

```json
{
  "subscriptionTerm": {
    "approved": true,
    "decisionRef": "approved-commercial-decision",
    "cycleCounts": { "MONTH": 12, "YEAR": 1 }
  }
}
```

The numbers above illustrate shape only; the code tests use a synthetic fixture and these are **not** approved BID MI terms. Monthly counts validate from 1 through 1200, annual counts from 1 through 100 (the API's 100-year maximum). No default count is used. Missing policy, missing approval reference, missing count for a priced interval, or an out-of-range count keeps checkout blocked.

The provider tests serialize synthetic monthly and annual counts, reject missing/invalid counts before HTTP, assert no `customer_id`, check `customer_notify` is a boolean, and verify subscription POST is sent only once after an ambiguous provider response. A definite provider rejection is recorded as failed; a later replay of the same internal request reserves a separate retry operation, bounded to three retries. Ambiguous outcomes never use this retry path. The operation ledger stores the request fingerprint (including count) and reserves per organization. Razorpay subscription POST idempotency is not assumed.

## Customer mapping

The supported flow uses the provider customer generated and linked after subscription authorization. Checkout first creates/reuses the unique local `billing_customers` row for the authenticated organization, then the signed webhook handler fetches authoritative subscription state and maps the returned provider customer ID using both local customer ID and organization ID. Existing same-tenant mapping is idempotent; conflicting mappings and IDs owned by another tenant are quarantined. The database's unique provider-customer index closes races.

No separate customer POST is invoked. That avoids a second provider object that the documented create-subscription request cannot reference. It also means reuse of an existing Razorpay customer across later subscriptions is not established by this contract; provider-side deduplication across distinct subscription lifetimes remains a limitation. The local map is not returned in buyer-facing plan/checkout responses.

## Verification

- Backend full fresh-isolated suite (verified 2026-10-28): **195 passed, 0 failed, 0 skipped**; includes contract serialization, missing-term gate, definite-failure retry, ambiguous no-repeat, webhook mapping, and cross-tenant collision assertions.
- Backend typecheck/build: passed.
- No live Razorpay request or external test-mode request was made. Synthetic approved fixtures do not constitute commercial approval.

## Remaining approvals

Product/finance approval is required for monthly and annual cycle counts and the rest of the commercial policy (prices, intervals, tax/invoice handling, trial, renewal, cancellation and entitlement activation). External test mode remains disabled until its separate approval gates are explicitly completed.
