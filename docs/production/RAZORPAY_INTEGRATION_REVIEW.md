# Razorpay Integration Review — 2026-10-28

## Phase 17 update — contract and mapping (verified 2026-10-28)

The Create Subscription request now serializes `plan_id`, required `total_count`, boolean `customer_notify`, and internal correlation notes. `total_count` comes from the validated `subscriptionTerm` commercial policy; it is not defaulted. Missing approval/count blocks checkout. The policy validates 1–1200 cycles for monthly and 1–100 for annual terms. Synthetic contract tests serialize monthly and annual values and reject missing or invalid counts.

Razorpay's current API reference does not list `customer_id` as a create-subscription request field. Its response documentation says `customer_id` is populated once authorization completes. The application now reserves a tenant-scoped local billing row before checkout and maps that provider-generated ID only after authoritative provider fetch on a verified webhook. The mapping is idempotent for the same tenant, rejects conflicting/foreign-tenant ownership, and relies on the existing unique provider-customer index. It does not make a separate customer POST. Razorpay does not document a create-subscription field for reusing an existing customer, so reuse/deduplication across separate subscription lifetimes remains unsupported by this contract; no provider-side idempotency is assumed.

Checkout creation remains gated by approved interval price, term, test-mode approval, cancellation/renewal/tax/invoice/trial policy, and entitlement activation. The repository has no approved commercial cycle counts, so checkout remains disabled in practice. A definite non-ambiguous provider rejection may be retried on a later idempotent request using a separate persisted operation key, bounded to three retry reservations. Ambiguous timeout/network/5xx results remain blocked for reconciliation. A mocked regression covers both recovery and no-repeat behavior. No external Razorpay call was made. Full details and exact test scopes are in [Phase 17 contract tests](PHASE17_RAZORPAY_CONTRACT_TESTS.md) and [lifecycle matrix](PHASE17_PAYMENT_LIFECYCLE_MATRIX.md).

## Current state

The integration is fail-closed by default: `BILLING_PROVIDER_MODE=disabled`, webhook ingress is opt-in, test mode requires approval gates, and live mode requires explicit authorization. No Razorpay API request or real credential was used in this review. Checkout remains commercially and operationally gated.

## Flow found in source

Plan/price catalog and policy → organization-scoped billing target → pending Core subscription + durable provider-operation reservation → `POST /subscriptions` → buyer-hosted Razorpay Checkout using `subscription_id` → signed checkout response/server fetch verification → raw-body webhook inbox → lease/retry worker fetches provider subscription/payment → state/history/payment/audit updates → separately gated entitlement activation. The Core subscription is the only billing product; no separate Procurement checkout was added.

## API contract gap found and corrected in Phase 17

Razorpay’s current [Create a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) marks `total_count` as required. The earlier implementation omitted it; Phase 17 now serializes the approved interval count, rejects missing counts before provider I/O, omits undocumented `customer_id`, and sends boolean `customer_notify`. It still cannot send a valid production request until the business approves actual cycle counts and the remaining commercial policy.

The [webhook validation documentation](https://razorpay.com/docs/webhooks/validate-test/) requires signing the raw request body, supports `x-razorpay-event-id` for deduplication, and warns that event order can vary. Source uses raw bytes, HMAC-SHA256, durable unique-event storage and provider fetches for authoritative current state. Mocked tests cover signature, deduplication and retry paths; actual provider delivery remains untested.

## Customer and hosted checkout gaps

- A local tenant billing row is created/reused before checkout; a verified webhook maps the provider-generated `customer_id` after authorization with tenant and uniqueness checks. No separate customer POST is invoked.
- Reuse of an existing Razorpay customer across separate subscription lifetimes remains unsupported/unproven because the documented subscription create request has no customer ID input.
- Subscription response `short_url` is not returned by the adapter; frontend uses Checkout.js with the subscription ID. This is plausible but has not been validated against a Razorpay test account.
- Refund event types are absent from the supported webhook set. Refund processing/reconciliation is not implemented as an end-to-end workflow.

## Lifecycle/reconciliation observations

Raw webhook ingress, durable enqueue, replay dedupe, lease-based worker, provider fetch, payment identity/amount/currency checks, status mapping, optimistic versioning and subscription history are present. Customer mapping, renewal periods, payment retries/recovery and provider/local reconciliation have mock/unit coverage in the wider suite but no real provider round trip. Exact recurring duration, GST/invoicing, trial, plan definitions and entitlement activation remain unapproved.

## Verification and decision

Current full backend suite: 195/195 passed (includes provider contract, retry/no-repeat, webhook and tenant-mapping regressions). Backend typecheck and build, Prisma validation, migration safety and release-gate checks passed. External test-mode checkout/webhook/renewal/cancel/refund calls: **not run**. Production Razorpay readiness: **NO-GO**.
